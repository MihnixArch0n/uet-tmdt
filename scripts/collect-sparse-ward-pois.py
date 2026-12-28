#!/usr/bin/env python3
"""
Collect and strictly filter real, verifiable official POIs from WeMap Geocoder
APIs (v2 geocode-2 and v1 geocode-1 venue discovery) for the 17 sparse/empty
wards and communes of Thành phố Huế (code "46") that currently have < 10 POIs.

Outputs:
  - /home/hplab/nocow/proj_clones/web/data/layer4/wemap_discovery_cache.json
  - /home/hplab/nocow/proj_clones/web/data/layer4/web_sparse_wards_enrichment.json

Usage:
  python3 scripts/collect-sparse-ward-pois.py
  python3 scripts/collect-sparse-ward-pois.py --offline
"""

from __future__ import annotations

import argparse
import concurrent.futures
import importlib.util
import json
import logging
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

# ── Paths & Constants ────────────────────────────────────────────────────────
REPO_ROOT = Path(__file__).resolve().parent.parent
BUILD_L4_SCRIPT = REPO_ROOT / "scripts" / "build-layer4-pois.py"
DEFAULT_WARDS_PATH = REPO_ROOT / "public" / "data" / "wards.geojson"
DEFAULT_POIS_PATH = REPO_ROOT / "public" / "data" / "pois.geojson"
DEFAULT_XLSX_PATH = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer3-4/"
    "bang_dvhc_https___sapnhap.bando.com.vn_bangbieu=diaphanhanhchinhcaptinh_sn.134&kieu=0.xlsx"
)
DEFAULT_LAYER4_DIR = Path("/home/hplab/nocow/proj_clones/web/data/layer4")
DEFAULT_CACHE_PATH = DEFAULT_LAYER4_DIR / "wemap_discovery_cache.json"
DEFAULT_OUT_PATH = DEFAULT_LAYER4_DIR / "web_sparse_wards_enrichment.json"

WEMAP_V2_URL = "https://apis.wemap.asia/v2/geocode-2/search"
WEMAP_V1_URL = "https://apis.wemap.asia/geocode-1/search"
HUE_VIEWBOX = "107.01,16.77,108.23,15.97"
PROVINCE_NAME = "Thành phố Huế"
USER_AGENT = "AtlasIQ-Hue-ETL/1.0"

SPARSE_THRESHOLD = 10
DEDUP_RADIUS_M = 60.0
HTTP_TIMEOUT_S = 6
CACHE_FLUSH_EVERY = 25
MAX_WORKERS_V1 = 6
MAX_WORKERS_V2 = 5
MAX_NEW_PER_WARD_TIER_A = 20
MAX_NEW_PER_WARD_TIER_B = 30
TARGET_ENOUGH_TIER_A = 15
TARGET_ENOUGH_TIER_B = 25
MAX_FNB_SHARE_CAP_TIER_A = 4
MAX_FNB_SHARE_CAP_TIER_B = 7

# Tier A remote/mountainous communes (floor >= 8, target 10–15)
TIER_A_CODES = {"20056", "20179", "20182", "20071", "20035", "20050", "20101"}
# Tier B populous suburban/urban wards (target 15–30)
TIER_B_CODES = {
    "20017",
    "19918",
    "19909",
    "20014",
    "19873",
    "20131",
    "19804",
    "19858",
    "19885",
    "19831",
}

V2_TEMPLATES: list[tuple[str, str]] = [
    ("education", "Trường Tiểu học"),
    ("education", "Trường THCS"),
    ("education", "Trường Mầm non"),
    ("healthcare", "Trạm Y tế"),
    ("retail", "Chợ"),
    ("logistics", "Bưu điện"),
    ("logistics", "Viettel Post"),
    ("retail", "Bách Hóa Xanh"),
]

V1_KEYWORDS: list[tuple[str, str]] = [
    ("education", "Trường Tiểu học"),
    ("education", "Trường THCS"),
    ("education", "Trường THPT"),
    ("education", "Trường Mầm non"),
    ("healthcare", "Trạm Y tế"),
    ("healthcare", "Nhà thuốc"),
    ("healthcare", "Phòng khám"),
    ("healthcare", "Bệnh viện"),
    ("retail", "Chợ"),
    ("retail", "Bách Hóa Xanh"),
    ("retail", "Điện Máy Xanh"),
    ("retail", "Siêu thị"),
    ("retail", "Tạp hóa"),
    ("logistics", "Bưu điện"),
    ("logistics", "Bưu cục"),
    ("logistics", "Viettel Post"),
    ("logistics", "Bến xe"),
    ("fnb", "Cafe"),
    ("fnb", "Nhà hàng"),
    ("fnb", "Quán ăn"),
    ("tourism_service", "Homestay"),
    ("tourism_service", "Nhà nghỉ"),
    ("tourism_service", "Khách sạn"),
    ("tourism_service", "Du lịch"),
    ("tourism_service", "Thác"),
]

# ── Load shared helpers from build-layer4-pois.py ────────────────────────────
_spec = importlib.util.spec_from_file_location("build_layer4_pois", BUILD_L4_SCRIPT)
if _spec is None or _spec.loader is None:
    raise RuntimeError(f"Unable to load {BUILD_L4_SCRIPT}")
l4 = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(l4)

nfc = l4.nfc
strip_accents = l4.strip_accents
normalize_key = l4.normalize_key
haversine_meters = l4.haversine_meters
round5 = l4.round5
extract_brand = l4.extract_brand
WardIndex = l4.WardIndex

# ── Strict Diacritics-Aware Category & Noise Filters ─────────────────────────
CATEGORY_INCLUDE_RE: dict[str, re.Pattern[str]] = {
    "education": re.compile(
        r"(^trường\s+(?:tiểu học|thcs|thpt|th\s*&\s*thcs|th\s+và\s+thcs|mầm non|mẫu giáo|trung học|cao đẳng|đại học|ptdtnt|dtnt|quốc tế|chuyên|liên cấp|bán trú|nội trú|số\s*\d)|\b(?:tiểu học|thcs|thpt|mầm non|mẫu giáo|cao đẳng|đại học|thư viện|trung tâm ngoại ngữ)\b)",
        re.I,
    ),
    "healthcare": re.compile(
        r"(trạm y tế|trung tâm y tế|bệnh viện|phòng khám|nhà thuốc|quầy thuốc|hiệu thuốc|nha khoa|pharmacy|clinic|hospital)",
        re.I,
    ),
    "retail": re.compile(
        r"(^chợ\s+\S|^siêu thị\s+\S|bách hóa xanh|bách hoá xanh|điện máy xanh|thế giới di động|winmart|vinmart|co\.?op\s*(?:mart|food|smile|xtra)|fpt\s*shop|viettel\s*store|minimart|mini\s*mart|^tạp hóa\s+\S|^tạp hoá\s+\S|^quầy tạp hóa\s+\S|^quầy tạp hoá\s+\S|^quán tạp hóa\s+\S|^quán tạp hoá\s+\S|^cửa hàng tạp hóa\s+\S|^cửa hàng tạp hoá\s+\S|^cửa hàng bách hóa\s+\S|^cửa hàng bách hoá\s+\S)",
        re.I,
    ),
    "logistics": re.compile(
        r"(bưu điện|bưu cục|viettel\s*post|vnpost|vietnam\s*post|\bghn\b|giao hàng nhanh|\bghtk\b|giao hàng tiết kiệm|\bspx\b|shopee\s*express|j\s*&\s*t|ninja\s*van|best\s*express|bến xe|\bga\s+\S|\bcảng\s+\S|logistics|chành xe|vận tải|kho hàng)",
        re.I,
    ),
    "fnb": re.compile(
        r"(\bcafe\b|\bcafé\b|cà phê|càfê|\bcoffee\b|nhà hàng|quán ăn|\bquán\s+\S|\bphở\s+\S|\bbún\s+\S|\bcơm\s+\S|bánh mì|trà sữa|\blẩu\b|nướng|hải sản|ẩm thực|\bbistro\b|\bpub\b|quán nhậu|bánh ép|chè\s+\S)",
        re.I,
    ),
    "tourism_service": re.compile(
        r"(homestay|nhà nghỉ|khách sạn|\bhotel\b|\bresort\b|\bmotel\b|\bhostel\b|\bvilla\b|glamping|khu du lịch|du lịch sinh thái|\bthác\s+\S|\bsuối\s+\S|làng nghề|làng cổ|di tích|bảo tàng|cầu ngói|phá tam giang|\bđầm\s+\S|bãi biển|\bcồn\s+\S|rú chá|\bđồi\s+\S)",
        re.I,
    ),
}

CATEGORY_EXCLUDE_RE: dict[str, re.Pattern[str]] = {
    "education": re.compile(
        r"(hội trường|sân trường|nhà xe|cổng trường|ngã ba|ngã tư|cửa hàng|shop\s|tạp hóa|tạp hoá|cafe|cà phê|quán\s|nhà thuốc|phòng khám|tiệm\s|photocopy|đường\s|cầu\s|trạm y tế|chợ\s|bưu điện|thị trường|quản lý thị trường|hupngw)",
        re.I,
    ),
    "healthcare": re.compile(
        r"(thú y|vật tư y tế|hội trường|tạp hóa|tạp hoá|cafe|cà phê|quán\s|ngã ba|ngã tư|cầu\s|đường\s|thôn\s+\d|trường\s|chợ\s|bưu điện|mỹ phẩm|bảo hiểm|baby shark|chính hãng|\bcũ\b)",
        re.I,
    ),
    "retail": re.compile(
        r"(đường\s|cầu\s|\bbridge\b|ngã ba|ngã tư|bến\s|quán ăn|cafe|cà phê|coffee|coffe\b|trạm y tế|nhà thuốc|quầy thuốc|trường\s|bưu điện|xăng dầu|petrolimex|pvoil|sửa xe|rửa xe|vật liệu xây dựng|vlxd|sắt thép|tôn thép|nhôm kính|phụ tùng|gara|garage|nội thất|chùa\s|đình\s|nhà thờ|miếu\s|cầm đồ|tiệm vàng|hoa quả sơn|cửa hàng hoa|cửa hàng xăng|cửa hàng thuốc|cửa hàng thú y|chợ cá tự phát|chợ hoa xuân|bãi đỗ|đồ cũ|phế liệu|xe máy|ô tô|bê tông|gạch men|in ấn|thiết kế|nhà xe|bánh ép|lẩu\s)",
        re.I,
    ),
    "logistics": re.compile(
        r"(công an|ubnd|ủy ban|trạm y tế|trường\s|nhà thuốc|quán\s|cafe|cà phê|cầu\s|ngã ba|ngã tư|xăng dầu|petrolimex|pvoil|du lịch|xe khách\s*du lịch|tạp hóa|tạp hoá|điện máy|thuê xe|sửa xe|rửa xe|thú y)",
        re.I,
    ),
    "fnb": re.compile(
        r"(tạp hóa|tạp hoá|nhà thuốc|quầy thuốc|trạm y tế|trường\s|bưu điện|sửa xe|rửa xe|cắt tóc|hớt tóc|barber|salon|spa|nail|karaoke|bida|internet|net\s|cầm đồ|vật liệu|sắt thép|nhà nghỉ|khách sạn|homestay|thôn\s+\d|khu vực|hội trường|đường\s|cầu\s|ubnd|chùa\s|đình\s|nhà thờ|máy xay|xưởng|chợ\s|cây xăng|gà giống|bò giống|heo giống|phân bón|thuốc bvtv|thú y|gạo\s+tẻ|cho thuê|dàn rạp|nhà dân_)",
        re.I,
    ),
    "tourism_service": re.compile(
        r"(chùa|đình|nhà thờ|miếu|đền|nghĩa trang|mồ mả|lăng mộ dòng họ|nhà thờ họ|hội trường|nhà rông|nhà văn hóa|nhà văn hoá|ubnd|ủy ban|công an|quân sự|trạm y tế|trường\s|bưu điện|chợ\s|tạp hóa|tạp hoá|cafe\s|cà phê|quán\s|sửa xe|xăng dầu|cầu\s+suối|ngầm\s+suối|đường\s|hẻm\s|kiệt\s|dốc\s|thôn\s+\d|tổ\s+dân\s+phố|khu tái định cư|khai thác|khoáng sản|công ty tnhh|công ty cp|cổ phần)",
        re.I,
    ),
}

# Bare generic names with no distinguishing proper noun / location
GENERIC_NAMES: set[str] = {
    "truong",
    "truong hoc",
    "truong tieu hoc",
    "truong thcs",
    "truong thpt",
    "truong mam non",
    "truong mau giao",
    "truong noi tru",
    "truong trung hoc",
    "truong trung hoc co so",
    "truong trung hoc pho thong",
    "tram y te",
    "tram y te xa",
    "tram y te phuong",
    "tram y te thi tran",
    "trung tam y te",
    "benh vien",
    "phong kham",
    "phong kham da khoa",
    "nha thuoc",
    "nha thuoc tay",
    "quay thuoc",
    "quay thuoc tay",
    "hieu thuoc",
    "cho",
    "tap hoa",
    "tiem tap hoa",
    "cua hang",
    "cua hang tap hoa",
    "sieu thi",
    "sieu thi mini",
    "minimart",
    "mini mart",
    "buu dien",
    "buu dien vhx",
    "buu dien van hoa",
    "buu dien van hoa xa",
    "buu dien xa",
    "buu cuc",
    "viettel post",
    "buu cuc viettel post",
    "vnpost",
    "ghn",
    "ghtk",
    "giao hang nhanh",
    "giao hang tiet kiem",
    "ben xe",
    "cafe",
    "ca phe",
    "coffee",
    "quan",
    "quan an",
    "quan tap hoa",
    "quan cafe",
    "quan ca phe",
    "nha hang",
    "nha hang tiec cuoi",
    "buu dien viet nam",
    "phu dien may xanh",
    "pho",
    "bun",
    "com",
    "quan com",
    "quan pho",
    "quan bun",
    "homestay",
    "nha nghi",
    "khach san",
    "hotel",
    "resort",
    "motel",
    "khu du lich",
    "thac",
    "suoi",
    "lang nghe",
    "di tich",
    "bao tang",
    "hoi truong",
    "nha rong",
    "nha van hoa",
    "nha",
    "cho",
}

PERSONAL_SURNAMES_RE = re.compile(
    r"^(nguyễn|trần|lê|phạm|hoàng|huỳnh|phan|vũ|võ|đặng|bùi|đỗ|hồ|ngô|dương|lý|quỳnh|tạ|đoàn|đinh|trương|trịnh|mai|hà|tô|châu|lâm|lương|đào|phùng|nghiêm|kăn|a viết|pơloong|blup|alăng|hơ|y\s)\s+",
    re.I,
)

EXPLICIT_POI_PREFIX_RE = re.compile(
    r"^(trường|trạm y tế|trung tâm y tế|bệnh viện|phòng khám|nhà thuốc|quầy thuốc|hiệu thuốc|nha khoa|chợ|siêu thị|bách hóa|bách hoá|điện máy|thế giới di động|winmart|vinmart|co\.?op|fpt shop|viettel|cửa hàng|tạp hóa|tạp hoá|bưu điện|bưu cục|vnpost|ghn|ghtk|spx|j&t|ninja van|best express|giao hàng|bến xe|ga\s|cảng\s|logistics|chành xe|vận tải|kho\s|cafe|café|cà phê|coffee|nhà hàng|quán|phở|bún|cơm|bánh mì|trà sữa|lẩu|ẩm thực|homestay|nhà nghỉ|khách sạn|hotel|resort|motel|hostel|villa|glamping|khu du lịch|du lịch|thác|suối|làng|di tích|bảo tàng|cầu ngói|phá\s|đầm\s|bãi biển|cồn\s|rú\s|đồi\s)",
    re.I,
)

# Common Vietnamese lowercase tokens that keep lowercase mid-title
LOWERCASE_MID_WORDS = {"và", "của", "ở", "tại", "trong", "cho", "với", "về", "xã", "phường", "thị", "trấn", "huyện", "thôn", "tổ"}
UPPERCASE_ACRONYMS = {
    "THPT",
    "THCS",
    "TH",
    "MN",
    "VHX",
    "TNHH",
    "MTV",
    "CP",
    "FPT",
    "VNPOST",
    "GHN",
    "GHTK",
    "SPX",
    "J&T",
    "KCN",
    "KKT",
    "TDP",
    "QL",
    "DT",
    "ĐT",
    "BBQ",
    "II",
    "III",
    "IV",
    "T1",
    "T2",
    "BHX",
    "DMX",
    "TGDD",
    "PTDTNT",
    "DTNT",
    "GDNN",
    "GDTX",
    "TT",
}

BAD_ABBREV_REPLACEMENTS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bbưu điện\s+vxh\b", re.I), "Bưu điện Văn hóa xã"),
    (re.compile(r"\bbưu điện\s+văn\s+hóa\s+phường\b", re.I), "Bưu điện Văn hóa phường"),
    (re.compile(r"\bbưu điện\s+vhx\b", re.I), "Bưu điện Văn hóa xã"),
    (re.compile(r"\bbưu điện\s+văn\s+hoá\s+xã\b", re.I), "Bưu điện Văn hóa xã"),
    (re.compile(r"\bbưu điện\s+văn\s+hóa\s+xã\b", re.I), "Bưu điện Văn hóa xã"),
    (re.compile(r"\bbuu dien\s+(?:van|va)\s+hoa\s+xa\b", re.I), "Bưu điện Văn hóa xã"),
    (re.compile(r"\bcàfê\b|\bcafé\b", re.I), "Cà phê"),
    (re.compile(r"\btrạm y tế\s+p\s+", re.I), "Trạm Y tế phường "),
    (re.compile(r"\btrạm y tế\s+xã\b", re.I), "Trạm Y tế xã"),
    (re.compile(r"\btrạm y tế\s+phường\b", re.I), "Trạm Y tế phường"),
    (re.compile(r"\btrạm y tế\s+thị trấn\b", re.I), "Trạm Y tế thị trấn"),
    (re.compile(r"\btrưởng\s+(thcs|thpt|tiểu học|mầm non)\b", re.I), r"Trường \1"),
    (re.compile(r"\btiểu hoc\b", re.I), "Tiểu học"),
    (re.compile(r"\bcở sở\b", re.I), "Cơ sở"),
    (re.compile(r"\bquãng ngạn\b", re.I), "Quảng Ngạn"),
    (re.compile(r"\bquãng xuyên\b", re.I), "Quảng Xuyên"),
    (re.compile(r"\bhương xuan\b", re.I), "Hương Xuân"),
    (re.compile(r"\bviêt lào\b", re.I), "Việt Lào"),
    (re.compile(r",\s*thừa thiên huế\s*$", re.I), ""),
    (re.compile(r",\s*(?:xã|phường|huyện|tỉnh)\s+[^,]+", re.I), ""),
    (re.compile(r"\s*\(phú lộc\)\s*", re.I), " "),
    (re.compile(r"\bth\s*&\s*thcs\b", re.I), "TH&THCS"),
    (re.compile(r"\bth\s+và\s+thcs\b", re.I), "TH&THCS"),
    (re.compile(r"\bthpt\b", re.I), "THPT"),
    (re.compile(r"\bthcs\b", re.I), "THCS"),
]

# Reject broken/truncated names like "trạm y tế q. phu"
TRUNCATED_GARBAGE_RE = re.compile(
    r"(\bq\.\s*phu$|\b\d{1,2}\s*m$|^shop\s+trường$|\btổ dân phố\s*\d+$|\bcổng\s|\bhồ\s+văn\s|\bnguyễn\s+văn\s|\btrần\s+văn\s|\blê\s+văn\s|\bphạm\s+văn\s|\bhồ\s+thị\s|\bnguyễn\s+thị\s|\btrần\s+thị\s|\btrịnh\s+thị\s|\bphạm\s+thị\s)",
    re.I,
)

# Extra garbage substrings anywhere
BAD_GLOBAL_RE = re.compile(
    r"(\bchờ\b|\bchớ\b|\bchô\b|\bthước\b|nghĩa trang|mồ mả|hội trường|nhà rông|nhà văn hóa|nhà văn hoá|ubnd|ủy ban|công an|đồn biên phòng|quân sự|chi cục|hạt kiểm lâm|ban quản lý rừng|trạm bảo vệ rừng|trạm kiểm soát|bãi rác|cột điện|trạm biến áp|đài phát thanh|trạm phát sóng|bts\b|vnpt\b|mobifone\b|vinaphone\b|ngân hàng|agribank|vietcombank|bidv|vietinbank|atm\b|hđnd|đảng ủy|mặt trận|hội nông dân|hội phụ nữ|đoàn thanh niên)",
    re.I,
)

# Category priority score for balancing & deduplication
CATEGORY_PRIORITY: dict[str, int] = {
    "education": 6,
    "healthcare": 6,
    "logistics": 5,
    "retail": 5,
    "tourism_service": 4,
    "fnb": 3,
}


def load_wemap_token() -> str:
    """Read NEXT_PUBLIC_WEMAP_ACCESS_TOKEN from env or .env without logging it."""
    tok = os.environ.get("NEXT_PUBLIC_WEMAP_ACCESS_TOKEN", "").strip()
    if tok:
        return tok
    env_path = REPO_ROOT / ".env"
    if env_path.exists():
        for line in env_path.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            k, v = stripped.split("=", 1)
            if k.strip() == "NEXT_PUBLIC_WEMAP_ACCESS_TOKEN":
                return v.strip().strip('"').strip("'")
    return ""


def parse_merged_from_xlsx(xlsx_path: Path) -> dict[str, list[str]]:
    """Return mapping ward_code -> list of pre-merger commune/ward names."""
    with zipfile.ZipFile(xlsx_path, "r") as zf:
        ss_xml = zf.read("xl/sharedStrings.xml").decode("utf-8")
        s1_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")

    ns = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    ss_root = ET.fromstring(ss_xml)
    shared_strings: list[str] = []
    for si in ss_root.findall("x:si", ns):
        parts = [t.text or "" for t in si.findall(".//x:t", ns)]
        shared_strings.append(nfc("".join(parts)))

    s1_root = ET.fromstring(s1_xml)
    result: dict[str, list[str]] = {}
    for row in s1_root.findall(".//x:sheetData/x:row", ns):
        cells: dict[str, str] = {}
        for c in row.findall("x:c", ns):
            ref = c.attrib.get("r", "")
            col = re.sub(r"\d+", "", ref)
            t = c.attrib.get("t", "n")
            v_el = c.find("x:v", ns)
            if v_el is None or v_el.text is None:
                continue
            val = shared_strings[int(v_el.text)] if t == "s" else v_el.text
            cells[col] = nfc(val)
        code = cells.get("G", "").strip()
        if not re.fullmatch(r"\d{5}", code):
            continue
        merged_raw = cells.get("C", "").strip()
        ward_name = cells.get("B", "").strip()
        names: list[str] = []
        if merged_raw and "giữ nguyên" not in merged_raw.lower():
            for part in merged_raw.split(","):
                cleaned = re.sub(
                    r"^(Phường|Xã|Thị trấn|Đặc khu)\s+",
                    "",
                    nfc(part).strip(),
                    flags=re.I,
                )
                if cleaned and cleaned not in names:
                    names.append(cleaned)
        # Always include the current ward base name
        base_ward = re.sub(
            r"^(Phường|Xã|Thị trấn|Đặc khu)\s+",
            "",
            ward_name,
            flags=re.I,
        ).strip()
        if base_ward and base_ward not in names:
            names.append(base_ward)
        result[code] = names
    return result


def normalize_display_name(raw: str) -> str:
    """Normalize Vietnamese POI display names: NFC, collapse whitespace, fix casing."""
    s = nfc(raw)
    s = re.sub(r"\s+", " ", s).strip(" ,;-–—.")
    s = s.replace("“", "").replace("”", "").replace('"', "")
    if not s:
        return ""

    # Fix known common typos / abbreviations first
    for pat, repl in BAD_ABBREV_REPLACEMENTS:
        s = pat.sub(repl, s)

    # Decide if casing needs normalization (all lower or all upper)
    alpha = [ch for ch in s if ch.isalpha()]
    needs_title = bool(alpha) and (
        all(ch.islower() for ch in alpha) or all(ch.isupper() for ch in alpha)
    )

    tokens = s.split(" ")
    out: list[str] = []
    for idx, tok in enumerate(tokens):
        bare_upper = tok.strip(".,;:()").upper()
        if bare_upper in UPPERCASE_ACRONYMS:
            # Keep punctuation
            prefix = tok[: len(tok) - len(tok.lstrip("("))]
            suffix = tok[len(tok.rstrip(".,;:()")) :]
            out.append(f"{prefix}{bare_upper}{suffix}")
            continue
        if not needs_title:
            # Preserve deliberate mixed casing, just fix leading char of token 0
            if idx == 0 and tok and tok[0].islower():
                out.append(tok[0].upper() + tok[1:])
            else:
                out.append(tok)
            continue
        low = tok.lower()
        if idx > 0 and low in LOWERCASE_MID_WORDS:
            out.append(low)
        elif low == "y" and idx > 0 and out[-1].lower() == "trạm":
            out.append("Y")
        elif low == "cà" and idx + 1 < len(tokens) and tokens[idx + 1].lower() == "phê":
            out.append("Cà" if idx == 0 else "cà")
        elif low == "phê" and idx > 0 and out[-1].lower() == "cà":
            out.append("phê")
        else:
            out.append(tok[0].upper() + tok[1:].lower() if tok else tok)

    res = " ".join(out)
    res = re.sub(r"\s+", " ", res).strip()
    res = re.sub(r"\s+,", ",", res).strip(" ,;-–—")
    # Final polish for common Vietnamese phrases
    res = re.sub(r"\bTrạm y tế\b", "Trạm Y tế", res)
    res = re.sub(r"\bBưu điện vhx\b", "Bưu điện Văn hóa xã", res, flags=re.I)
    res = re.sub(r"\bVăn Hoá Xã\b", "Văn hóa xã", res)
    res = re.sub(r"\bVăn Hóa Xã\b", "Văn hóa xã", res)
    res = re.sub(r"\bTiểu Học\b", "Tiểu học", res)
    res = re.sub(r"\bMầm Non\b", "Mầm non", res)
    res = re.sub(r"\bMẫu Giáo\b", "Mẫu giáo", res)
    res = re.sub(r"\bCà Phê\b", "Cà phê", res)
    res = re.sub(r"\bBưu Cục\b", "Bưu cục", res)
    res = re.sub(r"\bBưu Điện\b", "Bưu điện", res)
    res = re.sub(r"\bNhà Thuốc\b", "Nhà thuốc", res)
    res = re.sub(r"\bQuầy Thuốc\b", "Quầy thuốc", res)
    res = re.sub(r"\bHiệu Thuốc\b", "Hiệu thuốc", res)
    res = re.sub(r"\bPhòng Khám\b", "Phòng khám", res)
    res = re.sub(r"\bBệnh Viện\b", "Bệnh viện", res)
    res = re.sub(r"\bTạp Hoá\b", "Tạp hóa", res)
    res = re.sub(r"\bNhà Nghỉ\b", "Nhà nghỉ", res)
    res = re.sub(r"\bKhách Sạn\b", "Khách sạn", res)
    res = re.sub(r"\bNhà Hàng\b", "Nhà hàng", res)
    res = re.sub(r"\bQuán Ăn\b", "Quán ăn", res)
    return res


def infer_subcategory(category: str, name: str) -> str:
    low = name.lower()
    if category == "education":
        if "mầm non" in low or "mẫu giáo" in low:
            return "kindergarten"
        if "đại học" in low:
            return "university"
        if "cao đẳng" in low:
            return "college"
        if "thư viện" in low:
            return "library"
        if "ngoại ngữ" in low or "anh ngữ" in low:
            return "language_school"
        return "school"
    if category == "healthcare":
        if "bệnh viện" in low:
            return "hospital"
        if "nhà thuốc" in low or "quầy thuốc" in low or "hiệu thuốc" in low or "pharmacy" in low:
            return "pharmacy"
        if "nha khoa" in low:
            return "dentist"
        return "clinic"
    if category == "retail":
        if re.search(r"\bchợ\b", low):
            return "marketplace"
        if "điện máy xanh" in low or "thế giới di động" in low or "fpt shop" in low or "viettel store" in low:
            return "electronics"
        if "bách hóa xanh" in low or "bách hoá xanh" in low or "winmart+" in low or "vinmart+" in low or "tạp hóa" in low or "tạp hoá" in low or "minimart" in low or "mini mart" in low:
            return "convenience_store"
        if "siêu thị" in low or "co.op" in low or "winmart" in low or "vinmart" in low:
            return "supermarket"
        return "convenience_store"
    if category == "logistics":
        if "bến xe" in low or re.search(r"^ga\s+\S", low):
            return "station"
        if "cảng" in low:
            return "port"
        if "viettel post" in low or "bưu điện" in low or "vnpost" in low:
            return "post_office"
        if "kho" in low:
            return "warehouse"
        return "logistics_hub"
    if category == "fnb":
        if any(k in low for k in ("cafe", "café", "cà phê", "coffee", "trà sữa")):
            return "cafe"
        if any(k in low for k in ("bánh mì", "bánh ép", "chè")):
            return "fast_food"
        return "restaurant"
    if category == "tourism_service":
        if "resort" in low:
            return "resort"
        if "khách sạn" in low or "hotel" in low:
            return "hotel"
        if "homestay" in low or "villa" in low or "glamping" in low:
            return "guest_house"
        if "nhà nghỉ" in low or "motel" in low:
            return "motel"
        if "hostel" in low:
            return "hostel"
        if "bảo tàng" in low:
            return "museum"
        return "attraction"
    return "general"


def is_valid_candidate_name(name: str, category: str) -> bool:
    """Strictly validate a candidate POI name for the given AtlasIQ category."""
    if not name or len(name) < 4 or len(name) > 96:
        return False
    if "\ufffd" in name:
        return False
    # Reject URLs / phone-only / mostly digits
    if re.search(r"(https?://|www\.|@|\b0\d{8,10}\b)", name, re.I):
        return False
    if re.fullmatch(r"[\d\s\-_/.,()]+", name):
        return False
    # Reject obvious personal-name / garbage noise
    if BAD_GLOBAL_RE.search(name):
        return False
    if TRUNCATED_GARBAGE_RE.search(name):
        return False

    norm = normalize_key(name)
    if len(norm) < 4 or norm in GENERIC_NAMES:
        return False

    # Reject short bare generic names with trailing numbers only for ambiguous tags
    if re.fullmatch(r"(truong|tram y te|nha thuoc|quay thuoc|cho|buu dien|cafe|quan|nha nghi)\s*\d*", norm):
        return False

    # Reject Vietnamese personal names if they don't start with an explicit POI prefix
    if PERSONAL_SURNAMES_RE.match(name) and not EXPLICIT_POI_PREFIX_RE.match(name):
        # Allow if the name clearly contains a business keyword
        if not re.search(
            r"(cafe|café|cà phê|coffee|nhà hàng|quán|nhà thuốc|quầy thuốc|khách sạn|nhà nghỉ|homestay|trường|trạm y tế|chợ|bưu điện|siêu thị|tạp hóa|tạp hoá|cửa hàng|phòng khám)",
            name,
            re.I,
        ):
            return False

    # Must match accented include pattern and NOT match exclude pattern
    if not CATEGORY_INCLUDE_RE[category].search(name):
        return False
    if CATEGORY_EXCLUDE_RE[category].search(name):
        return False

    # Extra check: reject generic "Chợ <single-char>" or "Quán <single-char>"
    if category == "retail" and re.fullmatch(r"chợ\s+\w", name, re.I):
        return False
    if category == "education" and re.fullmatch(
        r"trường\s+(?:học|tiểu học|thcs|thpt|mầm non|mẫu giáo|nội trú|bán trú)(?:\s+(?:số\s*)?\d+)?",
        name,
        re.I,
    ):
        return False
    if category == "logistics" and re.fullmatch(
        r"(?:bưu điện|bưu cục|bến xe)(?:\s+(?:văn hóa xã|văn hoá xã|vhx|xã|phường|huyện))?",
        name,
        re.I,
    ):
        return False
    return True


def detect_old_commune_hint(text: str, old_names: list[str]) -> str | None:
    norm_text = normalize_key(text)
    for nm in old_names:
        norm_nm = normalize_key(nm)
        if norm_nm and len(norm_nm) >= 4 and re.search(rf"\b{re.escape(norm_nm)}\b", norm_text):
            return nm
    return None


class WeMapDiscoveryClient:
    """Thread-safe, cached WeMap v1/v2 API client (never stores API key)."""

    def __init__(self, cache_path: Path, token: str, offline: bool) -> None:
        self.cache_path = cache_path
        self.token = token
        self.offline = offline
        self.lock = threading.Lock()
        self.cache: dict[str, Any] = {}
        self.http_calls = 0
        self.cache_hits = 0
        self.http_errors = 0
        self.dirty_writes = 0
        self.rate_limited = False

        if cache_path.exists():
            self.cache = json.loads(cache_path.read_text(encoding="utf-8"))

    def save(self) -> None:
        with self.lock:
            self._save_locked()

    def _save_locked(self) -> None:
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        ordered = {k: self.cache[k] for k in sorted(self.cache)}
        tmp_path = self.cache_path.with_suffix(".json.tmp")
        tmp_path.write_text(
            json.dumps(ordered, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        tmp_path.replace(self.cache_path)
        self.dirty_writes = 0

    def _fetch_json(self, url: str) -> tuple[Any | None, str | None]:
        with self.lock:
            if self.rate_limited:
                return None, "rate_limited"
            self.http_calls += 1

        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept-Language": "vi,en;q=0.5",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_S) as resp:
                return json.loads(resp.read().decode("utf-8")), None
        except urllib.error.HTTPError as exc:
            with self.lock:
                self.http_errors += 1
                if exc.code in (401, 403, 429):
                    logging.warning("WeMap HTTP %s encountered — stopping live calls.", exc.code)
                    self.rate_limited = True
            return None, f"http_{exc.code}"
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            with self.lock:
                self.http_errors += 1
            return None, type(exc).__name__

    def search_v2(self, query: str) -> list[dict[str, Any]]:
        key = f"v2:{normalize_key(query)}"
        with self.lock:
            if key in self.cache:
                self.cache_hits += 1
                return self.cache[key].get("items", [])
            if self.offline or not self.token or self.rate_limited:
                return []

        params = urllib.parse.urlencode(
            {
                "q": query,
                "format": "json",
                "limit": "5",
                "countrycodes": "vn",
                "accept-language": "vi",
                "key": self.token,
                "addressdetails": "1",
                "viewbox": HUE_VIEWBOX,
                "bounded": "1",
            }
        )
        payload, err = self._fetch_json(f"{WEMAP_V2_URL}?{params}")

        items: list[dict[str, Any]] = []
        if isinstance(payload, list):
            for raw in payload:
                try:
                    lat = float(raw["lat"])
                    lon = float(raw["lon"])
                    disp = nfc(str(raw.get("display_name") or ""))
                    name = nfc(str(raw.get("name") or disp.split(",")[0]))
                    items.append(
                        {
                            "name": name,
                            "display_name": disp,
                            "lat": round5(lat),
                            "lng": round5(lon),
                            "type": str(raw.get("type") or ""),
                            "class": str(raw.get("class") or ""),
                        }
                    )
                except (KeyError, TypeError, ValueError):
                    continue

        if err != "rate_limited":
            with self.lock:
                entry: dict[str, Any] = {"query": query, "endpoint": "v2", "items": items}
                if err:
                    entry["error"] = err
                self.cache[key] = entry
                self.dirty_writes += 1
                if self.dirty_writes >= CACHE_FLUSH_EVERY:
                    self._save_locked()
        return items

    def search_v1(
        self, ward_code: str, bbox: tuple[float, float, float, float], keyword: str
    ) -> list[dict[str, Any]]:
        key = f"v1:{ward_code}:{normalize_key(keyword)}"
        with self.lock:
            if key in self.cache:
                self.cache_hits += 1
                return self.cache[key].get("items", [])
            if self.offline or not self.token or self.rate_limited:
                return []

        minx, miny, maxx, maxy = bbox
        params = urllib.parse.urlencode(
            {
                "text": keyword,
                "key": self.token,
                "size": "15",
                "layers": "venue",
                "boundary.rect.min_lon": f"{minx:.5f}",
                "boundary.rect.min_lat": f"{miny:.5f}",
                "boundary.rect.max_lon": f"{maxx:.5f}",
                "boundary.rect.max_lat": f"{maxy:.5f}",
            }
        )
        payload, err = self._fetch_json(f"{WEMAP_V1_URL}?{params}")

        items: list[dict[str, Any]] = []
        feats = payload.get("features") if isinstance(payload, dict) else []
        for feat in feats or []:
            try:
                coords = feat["geometry"]["coordinates"]
                lon = float(coords[0])
                lat = float(coords[1])
                props = feat.get("properties") or {}
                name = nfc(str(props.get("name") or ""))
                label = nfc(str(props.get("label") or ""))
                locality = nfc(str(props.get("locality") or ""))
                county = nfc(str(props.get("county") or ""))
                items.append(
                    {
                        "name": name,
                        "display_name": label,
                        "locality": locality,
                        "county": county,
                        "lat": round5(lat),
                        "lng": round5(lon),
                    }
                )
            except (KeyError, IndexError, TypeError, ValueError):
                continue

        if err != "rate_limited":
            with self.lock:
                entry: dict[str, Any] = {
                    "wardCode": ward_code,
                    "keyword": keyword,
                    "endpoint": "v1",
                    "items": items,
                }
                if err:
                    entry["error"] = err
                self.cache[key] = entry
                self.dirty_writes += 1
                if self.dirty_writes >= CACHE_FLUSH_EVERY:
                    self._save_locked()
        return items


def build_address_string(
    raw_display: str, ward_name: str, locality: str = ""
) -> str:
    """Format a clean Vietnamese address ending with canonical post-2025 ward & province."""
    disp = nfc(raw_display)
    # Strip trailing ", UN, Vietnam" / ", Vietnam" / ", Việt Nam" / postal code
    disp = re.sub(r",?\s*(UN,\s*)?(Vietnam|Việt Nam)\s*$", "", disp, flags=re.I).strip()
    disp = re.sub(r",\s*\d{5,6}\s*$", "", disp).strip()
    parts = [p.strip() for p in disp.split(",") if p.strip() and p.strip().upper() != "UN"]
    if len(parts) > 1:
        # Drop leading duplicate venue name if display_name starts with it
        street_parts = parts[1:]
    else:
        street_parts = []

    kept: list[str] = []
    seen_norm: set[str] = set()
    for p in street_parts:
        pn = normalize_key(p)
        if pn in {"thanh pho hue", "tinh thua thien hue", "thua thien hue", "hue"}:
            continue
        if pn == normalize_key(ward_name):
            continue
        if pn and pn not in seen_norm:
            kept.append(p)
            seen_norm.add(pn)

    if not kept and locality:
        ln = normalize_key(locality)
        if ln and ln != normalize_key(ward_name):
            kept.append(locality)

    kept.append(ward_name)
    kept.append(PROVINCE_NAME)
    return ", ".join(kept)


def is_duplicate_of_pool(
    cand: dict[str, Any], pool: list[dict[str, Any]], same_ward_check: bool = True
) -> bool:
    def core_key(name: str) -> str:
        k = normalize_key(name)
        k = re.sub(r"\b(xa|phuong|thi tran|hue|co so 2|cs2)\b", " ", k)
        return re.sub(r"\s+", " ", k).strip()

    c_norm = normalize_key(cand["name"])
    c_core = core_key(cand["name"])
    c_brand = normalize_key(cand["brand"]) if cand.get("brand") else ""
    for ex in pool:
        if ex["category"] != cand["category"]:
            continue
        if same_ward_check and ex["wardCode"] == cand["wardCode"]:
            e_norm = normalize_key(ex["name"])
            e_core = core_key(ex["name"])
            if c_norm == e_norm or (len(c_core) >= 8 and c_core == e_core):
                return True
            if (
                len(c_norm) >= 10
                and len(e_norm) >= 10
                and (c_norm in e_norm or e_norm in c_norm)
            ):
                return True
        dist = haversine_meters(cand["lng"], cand["lat"], ex["lng"], ex["lat"])
        if dist <= DEDUP_RADIUS_M:
            e_norm = normalize_key(ex["name"])
            e_brand = normalize_key(ex["brand"]) if ex.get("brand") else ""
            if c_norm == e_norm or (c_brand and c_brand == e_brand):
                return True
            if (
                len(c_norm) >= 6
                and len(e_norm) >= 6
                and (c_norm in e_norm or e_norm in c_norm)
            ):
                return True
            # Very close same-subCategory school/clinic/post office duplicates (e.g. different spelling)
            if (
                dist <= 35.0
                and ex.get("subCategory") == cand.get("subCategory")
                and cand["category"] in {"education", "healthcare", "logistics"}
            ):
                return True
        # Collapse renamed / slightly offset public facilities within 260m
        if (
            dist <= 260.0
            and cand["category"] in {"education", "healthcare", "logistics"}
            and len(c_core) >= 8
        ):
            e_core = core_key(ex["name"])
            if c_core == e_core or (len(e_core) >= 8 and (c_core in e_core or e_core in c_core)):
                return True
    return False


def select_balanced_records(
    ward_code: str, candidates: list[dict[str, Any]], max_total: int, max_fnb: int
) -> list[dict[str, Any]]:
    """Select balanced, highest-quality records per ward, prioritizing essential categories."""
    # Sort: prefer v2 over v1 (higher precision), higher category priority, has brand, longer descriptive name
    ordered = sorted(
        candidates,
        key=lambda c: (
            -CATEGORY_PRIORITY.get(c["category"], 1),
            -(1 if c["sourceUrl"] == WEMAP_V2_URL else 0),
            -(1 if c.get("brand") else 0),
            -min(40, len(c["name"])),
            c["name"],
        ),
    )

    selected: list[dict[str, Any]] = []
    fnb_count = 0
    cat_counts: Counter[str] = Counter()

    # Pass 1: take up to 3 per category to guarantee multi-category balance
    for cat in ("education", "healthcare", "logistics", "retail", "tourism_service", "fnb"):
        cap = 3 if cat != "fnb" else min(3, max_fnb)
        for c in ordered:
            if c["category"] != cat or c in selected:
                continue
            if cat_counts[cat] >= cap:
                break
            selected.append(c)
            cat_counts[cat] += 1
            if cat == "fnb":
                fnb_count += 1
            if len(selected) >= max_total:
                return selected

    # Pass 2: fill remaining slots respecting max_fnb and soft category caps
    for c in ordered:
        if len(selected) >= max_total:
            break
        if c in selected:
            continue
        if c["category"] == "fnb" and fnb_count >= max_fnb:
            continue
        if c["category"] == "education" and cat_counts["education"] >= 9:
            continue
        if c["category"] == "healthcare" and cat_counts["healthcare"] >= 7:
            continue
        if c["category"] == "logistics" and cat_counts["logistics"] >= 7:
            continue
        if c["category"] == "retail" and cat_counts["retail"] >= 8:
            continue
        selected.append(c)
        cat_counts[c["category"]] += 1
        if c["category"] == "fnb":
            fnb_count += 1

    return selected


def main() -> int:
    logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
    parser = argparse.ArgumentParser(
        description="Harvest verified official POIs from WeMap APIs for sparse Huế wards."
    )
    parser.add_argument("--wards", type=Path, default=DEFAULT_WARDS_PATH)
    parser.add_argument("--pois", type=Path, default=DEFAULT_POIS_PATH)
    parser.add_argument("--xlsx", type=Path, default=DEFAULT_XLSX_PATH)
    parser.add_argument("--cache", type=Path, default=DEFAULT_CACHE_PATH)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_PATH)
    parser.add_argument("--offline", action="store_true", help="Use cached responses only")
    args = parser.parse_args()

    token = load_wemap_token()
    if not token and not args.offline:
        logging.error("NEXT_PUBLIC_WEMAP_ACCESS_TOKEN not found; pass --offline or set token.")
        return 2

    ward_index = WardIndex(args.wards)
    pois_data = json.loads(args.pois.read_text(encoding="utf-8"))
    existing_counts: Counter[str] = Counter()
    existing_pool: list[dict[str, Any]] = []
    for feat in pois_data["features"]:
        p = feat["properties"]
        lon, lat = feat["geometry"]["coordinates"]
        existing_counts[p["wardCode"]] += 1
        existing_pool.append(
            {
                "name": p["name"],
                "category": p["category"],
                "subCategory": p.get("subCategory", ""),
                "brand": p.get("brand"),
                "wardCode": p["wardCode"],
                "lng": float(lon),
                "lat": float(lat),
            }
        )

    target_codes = sorted(
        w["code"] for w in ward_index.wards if existing_counts[w["code"]] < SPARSE_THRESHOLD
    )
    # Include the full canonical set if re-running after enrichment
    if not target_codes:
        target_codes = sorted(TIER_A_CODES | TIER_B_CODES)
    target_set = set(target_codes)
    logging.info("Target sparse wards (%d): %s", len(target_codes), ", ".join(target_codes))

    merged_from = parse_merged_from_xlsx(args.xlsx)
    client = WeMapDiscoveryClient(args.cache, token, args.offline)

    candidates_by_ward: dict[str, list[dict[str, Any]]] = defaultdict(list)

    def consider(
        item: dict[str, Any],
        category: str,
        source_url: str,
        hint_old_names: list[str],
    ) -> None:
        raw_name = str(item.get("name") or "")
        if not raw_name:
            return
        lon = float(item["lng"])
        lat = float(item["lat"])
        # Strict PiP — reject anything outside target wards!
        w = ward_index.resolve(lon, lat)
        if w is None or w["code"] not in target_set:
            return

        disp_name = normalize_display_name(raw_name)
        if not is_valid_candidate_name(disp_name, category):
            return

        ward_hint_label = w["name"].replace("Phường ", "").replace("Xã ", "")
        # Disambiguate bare chain labels with ward name so search/map pins are distinct
        if normalize_key(disp_name) in {"sieu thi dien may xanh", "dien may xanh"}:
            disp_name = f"Siêu thị Điện máy XANH {ward_hint_label}"
        # Drop abbreviated duplicate of Bệnh viện Trung ương Huế (Cơ sở 2)
        if normalize_key(disp_name) == "benh vien trung uong co so 2":
            return

        sub_cat = infer_subcategory(category, disp_name)
        brand = extract_brand("", disp_name)
        address = build_address_string(
            str(item.get("display_name") or ""),
            w["name"],
            str(item.get("locality") or ""),
        )
        old_hint = detect_old_commune_hint(
            f"{disp_name} {item.get('display_name', '')} {item.get('locality', '')}",
            merged_from.get(w["code"], hint_old_names),
        )

        cand = {
            "name": disp_name,
            "category": category,
            "subCategory": sub_cat,
            "brand": brand,
            "address": address,
            "wardCode": w["code"],
            "wardHint": w["name"].replace("Phường ", "").replace("Xã ", ""),
            "oldCommuneHint": old_hint,
            "sourceUrl": source_url,
            "lat": round5(lat),
            "lng": round5(lon),
        }

        if is_duplicate_of_pool(cand, existing_pool, same_ward_check=True):
            return
        if is_duplicate_of_pool(cand, candidates_by_ward[w["code"]], same_ward_check=True):
            return
        candidates_by_ward[w["code"]].append(cand)

    # 1. Ingest all ALREADY-CACHED v2 entries first (0 HTTP calls!)
    cached_v2_ingested = 0
    for code in target_codes:
        old_names = merged_from.get(code, [])
        for old_name in old_names:
            for category, prefix in V2_TEMPLATES:
                query = f"{prefix} {old_name}, Huế"
                key = f"v2:{normalize_key(query)}"
                if key in client.cache:
                    for item in client.cache[key].get("items", []):
                        consider(item, category, WEMAP_V2_URL, old_names)
                    cached_v2_ingested += 1
    # Also sweep any previously cached v2 queries outside current template list
    prefix_to_cat = {
        normalize_key(p): cat
        for cat, p in [
            ("education", "Trường Tiểu học"),
            ("education", "Trường THCS"),
            ("education", "Trường THPT"),
            ("education", "Trường Mầm non"),
            ("healthcare", "Trạm Y tế"),
            ("retail", "Chợ"),
            ("retail", "Bách Hóa Xanh"),
            ("retail", "Điện Máy Xanh"),
            ("logistics", "Bưu điện"),
            ("logistics", "Viettel Post"),
        ]
    }
    for key, entry in list(client.cache.items()):
        if not key.startswith("v2:"):
            continue
        q = str(entry.get("query") or "")
        q_norm = normalize_key(q)
        matched_cat = None
        for pnorm, cat in prefix_to_cat.items():
            if q_norm.startswith(pnorm + " "):
                matched_cat = cat
                break
        if matched_cat:
            for item in entry.get("items", []):
                consider(item, matched_cat, WEMAP_V2_URL, [])
    print(
        f"[0] Ingested {cached_v2_ingested} cached v2 queries (0 HTTP). "
        f"Current candidate totals: {sum(len(v) for v in candidates_by_ward.values())}",
        flush=True,
    )

    # 2. Channel 1: WeMap v1 venue discovery across all 17 wards (fast, parallel)
    t_v1 = time.time()
    v1_http_start = client.http_calls
    for idx, code in enumerate(target_codes, 1):
        if client.rate_limited:
            break
        w = ward_index.by_code[code]
        old_names = merged_from.get(code, [])
        bbox = w["bbox"]
        with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS_V1) as ex:
            future_map = {
                ex.submit(client.search_v1, code, bbox, kw): (category, kw)
                for category, kw in V1_KEYWORDS
            }
            for fut in concurrent.futures.as_completed(future_map):
                category, _kw = future_map[fut]
                for item in fut.result():
                    consider(item, category, WEMAP_V1_URL, old_names)
        print(
            f"[v1 {idx:2d}/{len(target_codes)}] {code} {w['name']:20s} | "
            f"cur={existing_counts[code]:2d} | cand={len(candidates_by_ward[code]):3d} | "
            f"http={client.http_calls - v1_http_start}",
            flush=True,
        )

    client.save()
    print(
        f"[v1 DONE] {time.time() - t_v1:.1f}s | v1_http={client.http_calls - v1_http_start} | "
        f"errors={client.http_errors}",
        flush=True,
    )

    # 3. Channel 2: Remaining uncached WeMap v2 queries ONLY for wards still below target
    v2_tasks: list[tuple[str, str, str, list[str]]] = []
    seen_v2_queries: set[str] = set()
    for code in target_codes:
        is_tier_a = code in TIER_A_CODES
        target_enough = TARGET_ENOUGH_TIER_A if is_tier_a else TARGET_ENOUGH_TIER_B
        total_now = existing_counts[code] + len(candidates_by_ward[code])
        if total_now >= target_enough:
            continue
        old_names = merged_from.get(code, [])
        for old_name in old_names:
            for category, prefix in V2_TEMPLATES:
                query = f"{prefix} {old_name}, Huế"
                qkey = f"v2:{normalize_key(query)}"
                if qkey in client.cache or qkey in seen_v2_queries:
                    continue
                seen_v2_queries.add(qkey)
                v2_tasks.append((code, category, query, old_names))

    t_v2 = time.time()
    v2_http_start = client.http_calls
    if v2_tasks and not client.offline and not client.rate_limited:
        print(
            f"[v2] Running {len(v2_tasks)} uncached targeted queries for under-target wards "
            f"(workers={MAX_WORKERS_V2}, timeout={HTTP_TIMEOUT_S}s)...",
            flush=True,
        )
        with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS_V2) as ex:
            future_map = {
                ex.submit(client.search_v2, query): (category, old_names)
                for _code, category, query, old_names in v2_tasks
            }
            done_cnt = 0
            for fut in concurrent.futures.as_completed(future_map):
                category, old_names = future_map[fut]
                for item in fut.result():
                    consider(item, category, WEMAP_V2_URL, old_names)
                done_cnt += 1
                if done_cnt % 25 == 0 or done_cnt == len(v2_tasks):
                    print(
                        f"[v2 {done_cnt:3d}/{len(v2_tasks)}] http={client.http_calls - v2_http_start} "
                        f"errors={client.http_errors}",
                        flush=True,
                    )
    else:
        print(f"[v2] Skipped live v2 calls (needed={len(v2_tasks)}, offline={client.offline}).", flush=True)

    client.save()
    print(
        f"[v2 DONE] {time.time() - t_v2:.1f}s | total_http={client.http_calls} | "
        f"cache_hits={client.cache_hits} | errors={client.http_errors} | cache_size={len(client.cache)}",
        flush=True,
    )

    # Balance & select per ward
    final_records: list[dict[str, Any]] = []
    print("\n=== PER-WARD ENRICHMENT SUMMARY ===")
    for code in target_codes:
        w = ward_index.by_code[code]
        is_tier_a = code in TIER_A_CODES
        max_total = MAX_NEW_PER_WARD_TIER_A if is_tier_a else MAX_NEW_PER_WARD_TIER_B
        max_fnb = MAX_FNB_SHARE_CAP_TIER_A if is_tier_a else MAX_FNB_SHARE_CAP_TIER_B
        chosen = select_balanced_records(code, candidates_by_ward[code], max_total, max_fnb)
        by_cat = Counter(c["category"] for c in chosen)
        cur = existing_counts[code]
        tier_label = "A" if is_tier_a else "B"
        print(
            f"  [{tier_label}] {code} {w['name']:22s} | cur={cur:2d} | raw={len(candidates_by_ward[code]):3d} "
            f"| add={len(chosen):2d} | new_total={cur + len(chosen):2d} | {dict(sorted(by_cat.items()))}"
        )
        for rec in sorted(chosen, key=lambda r: (r["category"], r["name"])):
            print(
                f"        + [{rec['category']:15s}/{rec['subCategory']:17s}] "
                f"{rec['name']} ({rec['lat']:.5f}, {rec['lng']:.5f}) "
                f"[{'v2' if rec['sourceUrl'] == WEMAP_V2_URL else 'v1'}]"
            )
            final_records.append(
                {
                    "name": rec["name"],
                    "category": rec["category"],
                    "subCategory": rec["subCategory"],
                    "brand": rec["brand"],
                    "address": rec["address"],
                    "wardHint": rec["wardHint"],
                    "oldCommuneHint": rec["oldCommuneHint"],
                    "sourceUrl": rec["sourceUrl"],
                    "lat": rec["lat"],
                    "lng": rec["lng"],
                }
            )

    final_records.sort(key=lambda r: (r["wardHint"], r["category"], r["name"]))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(
        json.dumps(final_records, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"\nWrote {len(final_records)} verified records to {args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
