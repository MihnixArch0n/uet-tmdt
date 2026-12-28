#!/usr/bin/env python3
"""
Official Layer 4 POI ETL Pipeline for Thành phố Huế (code "46").

Extracts named OSM nodes and way/area centroids across all 6 AtlasIQ POI categories
directly from the local Geofabrik Vietnam OSM PBF via pyosmium, merges the curated
web-enriched logistics/retail/healthcare shard (`web_logistics_retail.json`) using
a deterministic cached 5-tier geocoding pipeline, deduplicates spatially within 40m,
enforces 100% strict Point-in-Polygon containment against post-merger 2025 Huế wards
(`public/data/wards.geojson`), and outputs deterministic GeoJSON + full audit artifacts.

Usage:
    # Initial run (allows bounded polite Nominatim HTTP calls <= 1 req/s, cached):
    python3 scripts/build-layer4-pois.py

    # Offline idempotent run (zero HTTP calls, uses persisted geocode_cache.json):
    python3 scripts/build-layer4-pois.py --offline
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import osmium

# ── Default Paths ────────────────────────────────────────────────────────────
REPO_ROOT = Path("/home/hplab/code/uet-tmdt")
DEFAULT_PBF_PATH = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer3-4/vietnam-261224.osm.pbf"
)
DEFAULT_WARDS_PATH = REPO_ROOT / "public/data/wards.geojson"
DEFAULT_WEB_SHARD_PATH = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer4/web_logistics_retail.json"
)
DEFAULT_SPARSE_WARDS_SHARD_PATH = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer4/web_sparse_wards_enrichment.json"
)
DEFAULT_ROADS_PATH = REPO_ROOT / "public/data/roads.geojson"
DEFAULT_LAYER6_CACHE_PATH = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer6/geocode_cache.json"
)
DEFAULT_LAYER4_DIR = Path("/home/hplab/nocow/proj_clones/web/data/layer4")
DEFAULT_PUBLIC_OUT = REPO_ROOT / "public/data/pois.geojson"

RETRIEVAL_DATE = "2026-12-26"
PROVINCE_CODE = "46"
PROVINCE_NAME = "Thành phố Huế"

# Padded Huế bbox [min_lon, min_lat, max_lon, max_lat] for fast PBF pre-filtering
HUE_BBOX_PADDED = (107.01, 15.97, 108.23, 16.77)
# Nominatim viewbox format: left,top,right,bottom (min_lon, max_lat, max_lon, min_lat)
NOMINATIM_VIEWBOX = "107.03,16.74,108.19,15.99"
NOMINATIM_USER_AGENT = "AtlasIQ-Hue-ETL/1.0"

# ── Tag Classification Sets ──────────────────────────────────────────────────
RETAIL_SHOPS = {
    "supermarket",
    "mall",
    "department_store",
    "convenience",
    "electronics",
    "mobile_phone",
    "clothes",
    "bakery",
    "wholesale",
    "books",
    "cosmetics",
    "baby_goods",
    "general",
    "variety_store",
    "beverages",
    "gift",
    "jewelry",
}

SHOP_SUBCATEGORY_MAP = {
    "convenience": "convenience_store",
}

FNB_AMENITIES = {
    "cafe",
    "restaurant",
    "fast_food",
    "bar",
    "pub",
    "food_court",
    "ice_cream",
}

EDUCATION_AMENITIES = {
    "school",
    "university",
    "college",
    "kindergarten",
    "language_school",
    "training",
    "library",
}

HEALTHCARE_AMENITIES = {
    "hospital",
    "clinic",
    "pharmacy",
    "doctors",
    "dentist",
}

HEALTHCARE_TAGS = {
    "hospital",
    "clinic",
    "pharmacy",
    "centre",
    "doctor",
}

TOURISM_TAGS = {
    "hotel",
    "guest_house",
    "hostel",
    "motel",
    "resort",
    "chalet",
    "camp_site",
    "attraction",
    "museum",
    "viewpoint",
    "information",
    "gallery",
    "theme_park",
}

HISTORIC_TAGS = {
    "monument",
    "memorial",
    "citadel",
    "castle",
    "archaeological_site",
    "tomb",
}

LEISURE_TOURISM_TAGS = {
    "water_park",
    "marina",
    "resort",
}

EXCLUDED_NOISE_AMENITIES = {
    "toilets",
    "bench",
    "grave_yard",
    "atm",
    "place_of_worship",
    "fuel",
    "parking",
    "parking_space",
    "parking_entrance",
    "bicycle_parking",
    "motorcycle_parking",
    "waste_basket",
    "waste_disposal",
    "recycling",
    "drinking_water",
    "fountain",
    "telephone",
    "shelter",
    "hunting_stand",
    "bbq",
    "shower",
    "vending_machine",
    "bank",
}

RESCUE_LOGISTICS_AMENITIES_EXCLUDE = EXCLUDED_NOISE_AMENITIES | {
    "school",
    "university",
    "college",
    "kindergarten",
    "hospital",
    "clinic",
    "doctors",
    "dentist",
    "pharmacy",
    "restaurant",
    "cafe",
    "fast_food",
    "bar",
    "pub",
    "food_court",
    "ice_cream",
    "marketplace",
}

PLACEHOLDER_NAMES = {
    "abc",
    "ddf",
    "yes",
    "no",
    "none",
    "null",
    "n/a",
    "na",
    "unknown",
    "unnamed",
    "test",
    "temp",
    "toilets",
    "toilet",
    "wc",
    "bench",
    "grave_yard",
    "graveyard",
    "cemetery",
    "atm",
    "fuel",
    "parking",
    "warehouse",
    "supermarket",
    "mall",
    "shop",
    "store",
    "cafe",
    "restaurant",
    "bar",
    "pub",
    "hotel",
    "hostel",
    "school",
    "library",
    "hospital",
    "clinic",
    "pharmacy",
    "post office",
    "post_office",
    "nha ve sinh",
    "bai do xe",
    "bai giu xe",
    "nha tho",
    "nghia trang",
    "cay xang",
    "tram xang",
    "khong ten",
    "cho",
    "buu dien",
    "buu cuc",
    "truong",
    "truong hoc",
    "nha thuoc",
    "benh vien",
    "phong kham",
    "vnpt",
}

PRICE_OR_GARBAGE_NAME = re.compile(
    r"^\d[\d.,\s]*\s*(kip|vnd|đồng|dong|usd|eur|k|đ)\b",
    re.I,
)

# ── Verified Huế KCN / Transport Hub Anchors (Tier 5) ────────────────────────
VERIFIED_HUE_ANCHORS: list[tuple[re.Pattern[str], str, float, float]] = [
    (
        re.compile(r"cảng chân mây|chan may port", re.I),
        "Cảng Chân Mây",
        108.00560,
        16.33240,
    ),
    (
        re.compile(r"cảng thuận an|thuan an port", re.I),
        "Cảng Thuận An",
        107.64350,
        16.56530,
    ),
    (
        re.compile(r"kcn phú bài|khu công nghiệp phú bài|phu bai industrial", re.I),
        "KCN Phú Bài",
        107.67450,
        16.39780,
    ),
    (
        re.compile(r"kcn phong điền|khu công nghiệp phong điền|phong dien industrial", re.I),
        "KCN Phong Điền",
        107.34520,
        16.58250,
    ),
    (
        re.compile(r"kcn tứ hạ|khu công nghiệp tứ hạ|tu ha industrial", re.I),
        "KCN Tứ Hạ",
        107.47650,
        16.51900,
    ),
    (
        re.compile(r"kcn phú đa|khu công nghiệp phú đa", re.I),
        "KCN Phú Đa",
        107.72850,
        16.43250,
    ),
    (
        re.compile(r"sân bay.*phú bài|cảng hàng không.*phú bài|phu bai.*airport", re.I),
        "Sân bay Phú Bài",
        107.70083,
        16.40150,
    ),
    (
        re.compile(r"bến xe phía nam", re.I),
        "Bến xe phía Nam Huế",
        107.60630,
        16.44790,
    ),
    (
        re.compile(r"bến xe phía bắc", re.I),
        "Bến xe phía Bắc Huế",
        107.54770,
        16.48470,
    ),
    (
        re.compile(r"kkt chân mây|khu kinh tế chân mây", re.I),
        "KKT Chân Mây - Lăng Cô",
        108.01950,
        16.29250,
    ),
]

# ── Brand Normalization Patterns (adapted from scripts/extract-pois.py) ──────
BRAND_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    # Logistics & Delivery
    (re.compile(r"\bviettel\s*post\b|\bbưu cục viettel\b", re.I), "Viettel Post"),
    (re.compile(r"\bvn\s*post\b|\bvietnam\s*post\b|\bbưu điện\b", re.I), "VNPost"),
    (re.compile(r"\bghtk\b|giao hàng tiết kiệm|giaohangtietkiem", re.I), "GHTK"),
    (re.compile(r"\bghn\b|giao hàng nhanh|giaohangnhanh", re.I), "GHN"),
    (re.compile(r"\bspx\b|shopee\s*express", re.I), "SPX Express"),
    (re.compile(r"\bj\s*&\s*t\b", re.I), "J&T Express"),
    (re.compile(r"\bninja\s*van\b", re.I), "Ninja Van"),
    (re.compile(r"\bbest\s*express\b", re.I), "BEST Express"),
    (re.compile(r"\blex\s*express\b|\blazada\s*express\b", re.I), "LEX Express"),
    (re.compile(r"\btiki\s*now\b", re.I), "TikiNOW"),
    (re.compile(r"\bahamove\b", re.I), "Ahamove"),
    (re.compile(r"\blalamove\b", re.I), "Lalamove"),
    (re.compile(r"\bnhất tín\b|\bnhat tin\b", re.I), "Nhất Tín Logistics"),
    (re.compile(r"\bnasco\s*express\b", re.I), "Nasco Express"),
    (re.compile(r"\bnetco\s*post\b", re.I), "Netco Post"),
    (re.compile(r"\b247\s*express\b", re.I), "247Express"),
    (re.compile(r"\bsuper\s*ship\b|\bsupership\b", re.I), "SuperShip"),
    (re.compile(r"\bdhl\b", re.I), "DHL"),
    (re.compile(r"\bfedex\b", re.I), "FedEx"),
    (re.compile(r"\bups\b", re.I), "UPS"),
    (re.compile(r"\btnt\b", re.I), "TNT"),
    (re.compile(r"\bkerry\b", re.I), "Kerry Express"),
    (re.compile(r"\bđường sắt việt nam\b|\bvietnam railways\b", re.I), "Đường sắt Việt Nam"),
    # Modern Retail, Malls & Mini-marts
    (re.compile(r"\bco\.?op\s*food\b|\bcoopfood\b", re.I), "Co.op Food"),
    (re.compile(r"\bco\.?op\s*smile\b", re.I), "Co.op Smile"),
    (re.compile(r"\bco\.?op\s*mart\b|\bcoopmart\b|\bco\.?op\s*xtra\b", re.I), "Co.opmart"),
    (re.compile(r"\bwinmart\s*\+|\bvinmart\s*\+", re.I), "WinMart+"),
    (re.compile(r"\bwinmart\b|\bvinmart\b", re.I), "WinMart"),
    (re.compile(r"\bbách hóa xanh\b|\bbach hoa xanh\b|\bbhx\b", re.I), "Bách Hóa Xanh"),
    (re.compile(r"\bbig\s*c\b|\bgo!\b", re.I), "GO!"),
    (re.compile(r"\bmega\s*market\b|\bmm\s*mega\b", re.I), "MM Mega Market"),
    (re.compile(r"\blotte\s*mart\b", re.I), "LOTTE Mart"),
    (re.compile(r"\baeon\s*mall\b|\baeon\b", re.I), "AEON Mall"),
    (re.compile(r"\bvincom\b", re.I), "Vincom"),
    (re.compile(r"\bcircle\s*k\b", re.I), "Circle K"),
    (re.compile(r"\bgs25\b", re.I), "GS25"),
    (re.compile(r"\bfamily\s*mart\b|\bfamilymart\b", re.I), "FamilyMart"),
    (re.compile(r"\bministop\b", re.I), "Ministop"),
    (re.compile(r"\b7-?eleven\b", re.I), "7-Eleven"),
    (re.compile(r"\bthế giới di động\b|\bthe gioi di dong\b|\btgdd\b", re.I), "Thế Giới Di Động"),
    (re.compile(r"\bđiện máy xanh\b|\bdien may xanh\b|\bdmx\b", re.I), "Điện Máy Xanh"),
    (re.compile(r"\bfpt\s*shop\b", re.I), "FPT Shop"),
    (re.compile(r"\bcellphone\s*s\b", re.I), "CellphoneS"),
    (re.compile(r"\bhoàng hà mobile\b|\bhoang ha mobile\b", re.I), "Hoàng Hà Mobile"),
    (re.compile(r"\bviettel\s*store\b", re.I), "Viettel Store"),
    (re.compile(r"\bnguyễn kim\b|\bnguyen kim\b", re.I), "Nguyễn Kim"),
    (re.compile(r"\bmedia\s*mart\b", re.I), "MediaMart"),
    (re.compile(r"\bhasaki\b", re.I), "Hasaki"),
    (re.compile(r"\bguardian\b", re.I), "Guardian"),
    (re.compile(r"\bwatsons\b", re.I), "Watsons"),
    (re.compile(r"\bcon cưng\b|\bconcung\b", re.I), "Con Cưng"),
    (re.compile(r"\bkids\s*plaza\b", re.I), "KidsPlaza"),
    (re.compile(r"\bbibo\s*mart\b", re.I), "Bibo Mart"),
    (re.compile(r"\bava\s*kids\b", re.I), "AVAKids"),
    (re.compile(r"\bfahasa\b", re.I), "Fahasa"),
    # Healthcare / Pharmacy
    (re.compile(r"\bpharmacity\b", re.I), "Pharmacity"),
    (re.compile(r"\blong châu\b|\blong chau\b", re.I), "FPT Long Châu"),
    (re.compile(r"\ban khang\b", re.I), "An Khang"),
    # F&B Chains
    (re.compile(r"\bhighlands\s*coffee\b", re.I), "Highlands Coffee"),
    (re.compile(r"\bphúc long\b|\bphuc long\b", re.I), "Phúc Long"),
    (re.compile(r"\bthe coffee house\b", re.I), "The Coffee House"),
    (re.compile(r"\bstarbucks\b", re.I), "Starbucks"),
    (re.compile(r"\bkfc\b", re.I), "KFC"),
    (re.compile(r"\bjollibee\b", re.I), "Jollibee"),
    (re.compile(r"\blotter(?:ia)?\b", re.I), "Lotteria"),
    (re.compile(r"\bmcdonald'?s\b", re.I), "McDonald's"),
    (re.compile(r"\bpizza hut\b", re.I), "Pizza Hut"),
    (re.compile(r"\bdomino'?s\b", re.I), "Domino's Pizza"),
    (re.compile(r"\btrung nguyên\b|\btrung nguyen\b", re.I), "Trung Nguyên"),
    (re.compile(r"\bkatinat\b", re.I), "Katinat"),
    (re.compile(r"\bcong\s*ca\s*phe\b|\bcộng cà phê\b", re.I), "Cộng Cà Phê"),
    (re.compile(r"\bmixue\b", re.I), "Mixue"),
    (re.compile(r"\bgong\s*cha\b", re.I), "Gong Cha"),
    (re.compile(r"\btoco\s*toco\b|\btocotoco\b", re.I), "ToCoToCo"),
]

# ── Noise & Rescue Regexes (adapted from scripts/extract-pois.py) ────────────
LOGISTICS_HUB_KEYWORDS = re.compile(
    r"\bhub\b|trung chuyển|phân loại|\blogistics\b|fulfillment|\bicd\b|"
    r"chành xe|giao nhận|vận tải|kho tổng|tổng kho|tập kết|\bdhl\b|\bfedex\b|"
    r"\bups\b|\btnt\b|\bcdek\b|\bkerry\b|distribution\s*cent|sorting\s*cent|"
    r"trung tâm\s*(giao vận|khai thác|phân phối|vận chuyển)|cảng cạn|kho bãi|"
    r"chuyển phát nhanh|express\s*hub|\bfreight\b|forward(er|ing)",
    re.I,
)
POST_OFFICE_BRAND_KEYWORDS = re.compile(
    r"viettel\s*post|bưu cục viettel|vn\s*post|vietnam\s*post|bưu điện|bưu cục|\bems\b|"
    r"\bghtk\b|giao hàng tiết kiệm|giaohangtietkiem|\bghn\b|giao hàng nhanh|giaohangnhanh|"
    r"\bj\s*&\s*t\b|\bspx\b|shopee\s*express|ninja\s*van|best\s*express|"
    r"lex\s*express|lazada\s*express|ahamove|lalamove|247\s*express|nasco\s*express|"
    r"netco\s*post|nhất tín|nhat tin|supership|super\s*ship",
    re.I,
)
WAREHOUSE_NAME_KEYWORDS = re.compile(
    r"^kho\b|\bkho\s+(hàng|lạnh|vận|bãi|chứa|vật tư|thành phẩm|nguyên liệu|"
    r"nông sản|đông lạnh|ngoại quan|trung chuyển|phân phối|tổng|spx|ghn|ghtk|"
    r"lazada|shopee|tiki|viettel|j&t|container)|\bnhà kho\b|\bwarehouse\b|\bdepot\b|"
    r"kho\s+số\s*\d",
    re.I,
)
PORT_NAME_KEYWORDS = re.compile(
    r"^cảng\s+(chân mây|thuận an|biển|hàng|tổng hợp|cá|quốc tế)|\bseaport\b|\bcargo port\b",
    re.I,
)
MALL_KEYWORDS = re.compile(
    r"\bmall\b|vincom|aeon|parkson|takashimaya|lotte\s*(department|center|mall)|"
    r"\btttm\b|trung tâm thương mại|plaza|shopping\s*cent(er|re)|trung tâm mua sắm",
    re.I,
)
MODERN_RETAIL_CHAIN_KEYWORDS = re.compile(
    r"winmart|vinmart|bách hóa xanh|bach hoa xanh|\bbhx\b|co\.?op\s*(mart|food|xtra|smile)|"
    r"coopmart|coopfood|big\s*c|\bgo!\b|mega\s*market|mm\s*mega|lotte\s*mart|emart|"
    r"circle\s*k|\bgs25\b|family\s*mart|familymart|ministop|7-?eleven|"
    r"thế giới di động|the gioi di dong|\btgdd\b|điện máy xanh|dien may xanh|\bdmx\b|"
    r"fpt\s*shop|cellphone\s*s|hoàng hà mobile|hoang ha mobile|viettel\s*store|"
    r"nguyễn kim|nguyen kim|media\s*mart|siêu thị điện máy|"
    r"con cưng|concung|kids\s*plaza|bibo\s*mart|ava\s*kids|mykingdom|fahasa|"
    r"siêu thị|\bminimart\b|\bmini\s*mart\b",
    re.I,
)
NON_LOGISTICS_NOISE = re.compile(
    r"\bkho bạc\b|^khóm\b|\bkhóm\s+\d|thanh tra giao thông|sở giao thông|"
    r"viện chiến lược|giám sát giao thông|vận tải du lịch|vận tải hành khách|"
    r"xe khách|nhà xe du lịch|trạm xăng|cây xăng|xăng dầu|petrolimex|"
    r"pvoil|phân phối khí|vinbus|xe buýt|bus\s*depot|tổng cục hải quan|"
    r"tổ chức sự kiện|cơ khí xây dựng|ocean hub|đồ lót|ubnd|ủy ban|công an|quân sự|"
    r"kho tàng|kho sách",
    re.I,
)
NON_WAREHOUSE_NOISE = re.compile(
    r"vườn ốc|quán|nhà hàng|cafe|coffee|khách sạn|hotel|karaoke|massage|"
    r"chùa|đình|nhà thờ|trường|school|bệnh viện|phòng khám|gym|yoga|"
    r"honda|yamaha|toyota|thang máy|hoa lụa|tattoo|tiệm vải|chợ\s|"
    r"hớt tóc|barber|nail|spa|bida|billiards|cầm đồ|xổ số|vietlott|"
    r"tiệm vàng|nha khoa|thú y|sửa xe|rửa xe|gara|garage|vá vỏ|"
    r"cơm tấm|phở|bún|trà sữa|bánh mì|\bkho bạc\b|^khóm\b|\bkhóm\s+\d|"
    r"vinbus|bus\s*depot|tổng cục hải quan|xăng dầu|petrolimex|pvoil|ubnd|ủy ban|công an",
    re.I,
)
NON_MALL_BUILDING_NOISE = re.compile(
    r"tòa nhà|toà nhà|\btower\b|furniture|sofa|nội thất|văn phòng|\boffice\b",
    re.I,
)
WET_MARKET_PREFIX = re.compile(r"^chợ\b", re.I)


# ── Text / Math Helpers ──────────────────────────────────────────────────────
def nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text).strip()


def strip_accents(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return stripped.replace("đ", "d").replace("Đ", "D")


def normalize_key(text: str) -> str:
    cleaned = strip_accents(nfc(text)).lower()
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned)
    return cleaned.strip()


def normalize_landmark_key(text: str) -> str:
    """Strip common transport/landmark prefixes/suffixes for fuzzy OSM matching."""
    k = normalize_key(text)
    k = re.sub(r"^(ga|ben xe|cang hang khong quoc te|cang|cho|nha ga hang hoa|seaport)\s+", "", k)
    k = re.sub(r"\s+(hue|port|seaport|station|t1|t2|nha ga hang hoa)$", "", k)
    return k.strip()


def normalize_ward_key(text: str) -> str:
    cleaned = strip_accents(nfc(text)).lower()
    cleaned = re.sub(r"^(phuong|xa|thi tran|dac khu|p\.|x\.|tt\.)\s*", "", cleaned.strip())
    cleaned = re.sub(r"[^a-z0-9]+", " ", cleaned)
    return cleaned.strip()


def normalize_street_key(text: str) -> str:
    cleaned = strip_accents(nfc(text)).lower()
    cleaned = re.sub(
        r"^(duong|pho|dai lo|quoc lo|tinh lo|dt|dl|d\.|ql\.?)\s+", "", cleaned.strip()
    )
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"[^a-z0-9 ]+", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_house_number(text: str) -> str:
    cleaned = strip_accents(nfc(text)).lower()
    cleaned = re.sub(r"^(so|số)\s*", "", cleaned)
    cleaned = re.sub(r"[^a-z0-9/]+", "", cleaned)
    # Strip leading zeros on pure integer house numbers (e.g. "08" -> "8")
    if re.fullmatch(r"0+\d+", cleaned):
        cleaned = str(int(cleaned))
    elif m := re.fullmatch(r"0+(\d+)([a-z].*)", cleaned):
        cleaned = f"{int(m.group(1))}{m.group(2)}"
    return cleaned


def round5(val: float) -> float:
    return round(val, 5)


def haversine_meters(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def closest_point_on_segment(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> tuple[float, float]:
    abx = bx - ax
    aby = by - ay
    denom = abx * abx + aby * aby
    if denom <= 1e-18:
        return ax, ay
    t = ((px - ax) * abx + (py - ay) * aby) / denom
    if t < 0.0:
        t = 0.0
    elif t > 1.0:
        t = 1.0
    return ax + t * abx, ay + t * aby


def point_in_ring(lon: float, lat: float, ring: list[list[float]]) -> bool:
    inside = False
    n = len(ring)
    if n < 3:
        return False
    j = n - 1
    for i in range(n):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if ((yi > lat) != (yj > lat)) and (
            lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-15) + xi
        ):
            inside = not inside
        j = i
    return inside


def point_in_polygon(lon: float, lat: float, rings: list[list[list[float]]]) -> bool:
    if not rings or not point_in_ring(lon, lat, rings[0]):
        return False
    for hole in rings[1:]:
        if point_in_ring(lon, lat, hole):
            return False
    return True


def is_valid_name(raw: str) -> bool:
    if not raw:
        return False
    s = nfc(raw)
    if "\ufffd" in s or len(s) < 2:
        return False
    norm = normalize_key(s)
    if len(norm) < 2 or norm in PLACEHOLDER_NAMES:
        return False
    if re.fullmatch(r"[\d\s\-_/.,]+", s):
        return False
    if PRICE_OR_GARBAGE_NAME.search(s):
        return False
    return True


def assert_no_mojibake(text: str, ctx: str) -> None:
    if "\ufffd" in text:
        raise ValueError(f"Replacement character U+FFFD detected in {ctx}: {text!r}")


# ── Ward Spatial Index ───────────────────────────────────────────────────────
class WardIndex:
    def __init__(self, wards_path: Path) -> None:
        data = json.loads(wards_path.read_text(encoding="utf-8"))
        self.wards: list[dict[str, Any]] = []
        self.by_code: dict[str, dict[str, Any]] = {}
        self.by_norm_name: dict[str, dict[str, Any]] = {}

        for feat in data["features"]:
            props = feat["properties"]
            geom = feat["geometry"]
            gtype = geom["type"]
            coords = geom["coordinates"]
            polys = [coords] if gtype == "Polygon" else coords

            min_x = min_y = float("inf")
            max_x = max_y = float("-inf")
            for poly in polys:
                for pt in poly[0]:
                    if pt[0] < min_x:
                        min_x = pt[0]
                    if pt[0] > max_x:
                        max_x = pt[0]
                    if pt[1] < min_y:
                        min_y = pt[1]
                    if pt[1] > max_y:
                        max_y = pt[1]

            entry = {
                "code": str(props["code"]),
                "name": nfc(str(props["name"])),
                "unitType": str(props.get("unitType", "")),
                "bbox": (min_x, min_y, max_x, max_y),
                "center": (float(props["center"][0]), float(props["center"][1])),
                "polys": polys,
                "_interior_anchor": None,
            }
            entry["_interior_anchor"] = self._compute_interior_anchor(entry)
            self.wards.append(entry)
            self.by_code[entry["code"]] = entry
            self.by_norm_name[normalize_ward_key(entry["name"])] = entry

        assert len(self.wards) == 40, f"Expected 40 Huế wards, found {len(self.wards)}"

    def _inside_ward(self, lon: float, lat: float, ward: dict[str, Any]) -> bool:
        min_x, min_y, max_x, max_y = ward["bbox"]
        if lon < min_x or lon > max_x or lat < min_y or lat > max_y:
            return False
        for poly in ward["polys"]:
            if point_in_polygon(lon, lat, poly):
                return True
        return False

    def _compute_interior_anchor(self, ward: dict[str, Any]) -> tuple[float, float]:
        cx, cy = ward["center"]
        if self._inside_ward(cx, cy, ward):
            return (round5(cx), round5(cy))
        min_x, min_y, max_x, max_y = ward["bbox"]
        best: tuple[float, float] | None = None
        best_dist = float("inf")
        for gx in range(1, 20):
            for gy in range(1, 20):
                px = min_x + (max_x - min_x) * (gx / 20.0)
                py = min_y + (max_y - min_y) * (gy / 20.0)
                if self._inside_ward(px, py, ward):
                    d = haversine_meters(px, py, cx, cy)
                    if d < best_dist:
                        best_dist = d
                        best = (round5(px), round5(py))
        if best is None:
            raise RuntimeError(f"Could not find interior point for ward {ward['code']}")
        return best

    def resolve(self, lon: float, lat: float) -> dict[str, Any] | None:
        for ward in self.wards:
            if self._inside_ward(lon, lat, ward):
                return ward
        return None

    def resolve_by_hint(self, hint: str) -> dict[str, Any] | None:
        if not hint:
            return None
        key = normalize_ward_key(hint)
        if key in self.by_norm_name:
            return self.by_norm_name[key]
        # Substring fallback for hints containing extra context
        for wkey, ward in self.by_norm_name.items():
            if wkey in key or key in wkey:
                return ward
        return None

    def snap_edge(
        self, lon: float, lat: float, max_dist_m: float = 250.0
    ) -> tuple[float, float, dict[str, Any], float] | None:
        """
        If (lon, lat) is within max_dist_m outside any ward boundary, snap it slightly
        inside the nearest ward and verify strict PiP after 5-decimal rounding.
        """
        # ~0.0028 deg covers 250m generously in Huế latitude (~16.4°)
        pad = 0.0032
        best_dist = float("inf")
        best_ward: dict[str, Any] | None = None
        best_pt: tuple[float, float] | None = None

        for ward in self.wards:
            min_x, min_y, max_x, max_y = ward["bbox"]
            if (
                lon < min_x - pad
                or lon > max_x + pad
                or lat < min_y - pad
                or lat > max_y + pad
            ):
                continue
            for poly in ward["polys"]:
                ring = poly[0]
                n = len(ring)
                for i in range(n - 1):
                    ax, ay = ring[i][0], ring[i][1]
                    bx, by = ring[i + 1][0], ring[i + 1][1]
                    qx, qy = closest_point_on_segment(lon, lat, ax, ay, bx, by)
                    d = haversine_meters(lon, lat, qx, qy)
                    if d < best_dist:
                        best_dist = d
                        best_ward = ward
                        best_pt = (qx, qy)

        if best_ward is None or best_pt is None or best_dist > max_dist_m:
            return None

        qx, qy = best_pt
        ax, ay = best_ward["_interior_anchor"]
        # Try stepping gently from the boundary point toward the ward interior anchor
        for step in (0.00012, 0.00025, 0.0005, 0.001, 0.002):
            dist_deg = math.hypot(ax - qx, ay - qy)
            if dist_deg <= 1e-12:
                cand_lon, cand_lat = round5(ax), round5(ay)
            else:
                frac = min(1.0, step / dist_deg)
                cand_lon = round5(qx + (ax - qx) * frac)
                cand_lat = round5(qy + (ay - qy) * frac)
            if self._inside_ward(cand_lon, cand_lat, best_ward):
                actual_d = haversine_meters(lon, lat, cand_lon, cand_lat)
                if actual_d <= max_dist_m + 35.0:
                    return (cand_lon, cand_lat, best_ward, actual_d)
        # Fallback: try nudging slightly inward from original point toward anchor
        for frac in (0.02, 0.05, 0.1, 0.2):
            cand_lon = round5(lon + (ax - lon) * frac)
            cand_lat = round5(lat + (ay - lat) * frac)
            if self._inside_ward(cand_lon, cand_lat, best_ward):
                actual_d = haversine_meters(lon, lat, cand_lon, cand_lat)
                if actual_d <= max_dist_m + 35.0:
                    return (cand_lon, cand_lat, best_ward, actual_d)
        return None

    def deterministic_point_in_ward(
        self, ward_code: str, seed_text: str, base_lon: float | None = None, base_lat: float | None = None, radius_deg: float = 0.004
    ) -> tuple[float, float]:
        """Return a deterministic point strictly inside ward_code, never identically stacked."""
        ward = self.by_code[ward_code]
        bx, by = (
            (base_lon, base_lat)
            if (base_lon is not None and base_lat is not None)
            else ward["_interior_anchor"]
        )
        digest = hashlib.sha256(seed_text.encode("utf-8")).digest()
        angle = (int.from_bytes(digest[:4], "big") / 0xFFFFFFFF) * 2.0 * math.pi
        mag_frac = 0.18 + 0.82 * (int.from_bytes(digest[4:8], "big") / 0xFFFFFFFF)

        for scale in (1.0, 0.5, 0.25, 0.1, 0.0):
            r = radius_deg * mag_frac * scale
            cand_lon = round5(bx + math.cos(angle) * r)
            cand_lat = round5(by + math.sin(angle) * r)
            if self._inside_ward(cand_lon, cand_lat, ward):
                return (cand_lon, cand_lat)

        ax, ay = ward["_interior_anchor"]
        for scale in (0.002, 0.001, 0.0005, 0.0002, 0.0):
            cand_lon = round5(ax + math.cos(angle) * scale)
            cand_lat = round5(ay + math.sin(angle) * scale)
            if self._inside_ward(cand_lon, cand_lat, ward):
                return (cand_lon, cand_lat)
        return (round5(ax), round5(ay))


# ── Brand & Address Helpers ──────────────────────────────────────────────────
def extract_brand(raw_brand_tag: str, name: str) -> str | None:
    raw_brand = nfc(raw_brand_tag or "")
    norm_name = nfc(name)
    search_text = f"{raw_brand} {norm_name}".strip()
    for pattern, canonical in BRAND_PATTERNS:
        if pattern.search(search_text):
            return canonical
    if raw_brand and len(raw_brand) >= 2 and raw_brand.lower() not in {"yes", "no", "unknown", "none"}:
        if "\ufffd" not in raw_brand:
            return raw_brand
    return None


def assemble_osm_address(tags: osmium.osm.TagList, ward_name: str) -> str:
    addr_full = nfc(tags.get("addr:full") or "")
    if addr_full and "\ufffd" not in addr_full:
        norm_full = strip_accents(addr_full).lower()
        norm_ward = strip_accents(ward_name).lower()
        if norm_ward in norm_full:
            return addr_full
        return f"{addr_full}, {ward_name}, {PROVINCE_NAME}"

    street_part = " ".join(
        p
        for p in [nfc(tags.get("addr:housenumber") or ""), nfc(tags.get("addr:street") or "")]
        if p
    ).strip()
    sub = nfc(tags.get("addr:subdistrict") or tags.get("addr:ward") or "")
    parts: list[str] = []
    if street_part:
        parts.append(street_part)
    if sub and normalize_ward_key(sub) != normalize_ward_key(ward_name):
        parts.append(sub)
    parts.append(ward_name)
    parts.append(PROVINCE_NAME)
    addr = ", ".join(p for p in parts if p and "\ufffd" not in p)
    return addr


# ── OSM Tag Classifier (All 6 Categories) ────────────────────────────────────
def classify_osm_poi(tags: osmium.osm.TagList) -> tuple[str, str, str] | None:
    """
    Returns (category, subCategory, display_name) or None if excluded.
    Covers all 6 AtlasIQ categories:
      retail, logistics, fnb, education, healthcare, tourism_service
    """
    shop = (tags.get("shop") or "").strip().lower()
    amenity = (tags.get("amenity") or "").strip().lower()
    healthcare = (tags.get("healthcare") or "").strip().lower()
    tourism = (tags.get("tourism") or "").strip().lower()
    historic = (tags.get("historic") or "").strip().lower()
    leisure = (tags.get("leisure") or "").strip().lower()
    office = (tags.get("office") or "").strip().lower()
    building = (tags.get("building") or "").strip().lower()
    industrial = (tags.get("industrial") or "").strip().lower()
    landuse = (tags.get("landuse") or "").strip().lower()
    aeroway = (tags.get("aeroway") or "").strip().lower()
    railway = (tags.get("railway") or "").strip().lower()

    # Fast exclusion of pure bare noise amenities (unless paired with another real POI tag)
    if amenity in EXCLUDED_NOISE_AMENITIES and not (
        shop
        or healthcare
        or tourism
        or historic
        or leisure in LEISURE_TOURISM_TAGS
        or aeroway in ("aerodrome", "terminal")
        or railway == "station"
        or office in ("logistics", "courier")
        or building == "warehouse"
        or industrial in ("warehouse", "logistics", "port")
    ):
        return None

    # Exclude pure highway/waterway/boundary/natural/route/place ways unless explicit POI tag
    has_explicit_poi_tag = bool(
        shop
        or (amenity and amenity not in EXCLUDED_NOISE_AMENITIES)
        or healthcare in HEALTHCARE_TAGS
        or tourism in TOURISM_TAGS
        or historic in HISTORIC_TAGS
        or leisure in LEISURE_TOURISM_TAGS
        or aeroway in ("aerodrome", "terminal")
        or railway == "station"
        or office in ("logistics", "courier")
        or building == "warehouse"
        or industrial in ("warehouse", "logistics", "port")
    )
    if not has_explicit_poi_tag and any(
        tags.get(k) for k in ("highway", "waterway", "natural", "boundary", "place", "route")
    ):
        return None

    raw_name = nfc(
        tags.get("name:vi")
        or tags.get("name")
        or tags.get("name:en")
        or ""
    )
    if not is_valid_name(raw_name):
        # Allow brand fallback only for well-known named chains on explicit retail/logistics/healthcare tags
        brand_fallback = nfc(tags.get("brand") or tags.get("operator") or "")
        if is_valid_name(brand_fallback) and (
            shop in RETAIL_SHOPS
            or amenity in ("post_office", "pharmacy", "cafe", "fast_food")
            or office in ("logistics", "courier")
        ):
            raw_name = brand_fallback
        else:
            return None

    # 1. Explicit LOGISTICS tags (high priority so stations/ports/airports/warehouses aren't misfiled)
    if aeroway in ("aerodrome", "terminal"):
        if re.search(r"cargo|hàng hóa|hang hoa", raw_name, re.I):
            return "logistics", "airport_cargo", raw_name
        return "logistics", "airport_terminal" if aeroway == "terminal" else "airport", raw_name

    if railway == "station":
        return "logistics", "station", raw_name

    if industrial == "port" or (landuse == "port" and PORT_NAME_KEYWORDS.search(raw_name)):
        if not NON_LOGISTICS_NOISE.search(raw_name):
            return "logistics", "port", raw_name

    if amenity in ("post_office", "parcel_locker", "post_depot"):
        if LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics", "logistics_hub", raw_name
        return "logistics", "parcel_locker" if amenity == "parcel_locker" else "post_office", raw_name

    if amenity == "ferry_terminal":
        return "logistics", "ferry_terminal", raw_name

    if amenity == "bus_station":
        return "logistics", "station", raw_name

    if office in ("logistics", "courier") or amenity in ("courier", "logistics"):
        if NON_LOGISTICS_NOISE.search(raw_name) or NON_WAREHOUSE_NOISE.search(raw_name):
            return None
        if POST_OFFICE_BRAND_KEYWORDS.search(raw_name) and not LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics", "post_office", raw_name
        return "logistics", "logistics_hub", raw_name

    if building == "warehouse" or industrial == "warehouse" or amenity == "warehouse":
        if NON_WAREHOUSE_NOISE.search(raw_name) or NON_LOGISTICS_NOISE.search(raw_name):
            return None
        if LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics", "logistics_hub", raw_name
        return "logistics", "warehouse", raw_name

    if industrial == "logistics":
        if NON_LOGISTICS_NOISE.search(raw_name) or NON_WAREHOUSE_NOISE.search(raw_name):
            return None
        return "logistics", "logistics_hub", raw_name

    # 2. HEALTHCARE (explicit amenity or healthcare tag)
    if amenity in HEALTHCARE_AMENITIES:
        return "healthcare", amenity, raw_name
    if healthcare in HEALTHCARE_TAGS:
        sub = "clinic" if healthcare == "centre" else ("doctors" if healthcare == "doctor" else healthcare)
        return "healthcare", sub, raw_name

    # 3. EDUCATION
    if amenity in EDUCATION_AMENITIES:
        return "education", amenity, raw_name

    # 4. F&B
    if amenity in FNB_AMENITIES:
        return "fnb", amenity, raw_name

    # 5. RETAIL
    if amenity == "marketplace":
        return "retail", "marketplace", raw_name

    if shop in RETAIL_SHOPS:
        # Rescue mis-tagged postal/courier inside shop tags
        if POST_OFFICE_BRAND_KEYWORDS.search(raw_name) and not NON_LOGISTICS_NOISE.search(raw_name):
            return "logistics", "logistics_hub" if LOGISTICS_HUB_KEYWORDS.search(raw_name) else "post_office", raw_name
        sub = SHOP_SUBCATEGORY_MAP.get(shop, shop)
        # Upgrade supermarket/department_store matching mall keywords to mall
        if shop == "department_store" and MALL_KEYWORDS.search(raw_name) and not NON_MALL_BUILDING_NOISE.search(raw_name):
            sub = "mall"
        return "retail", sub, raw_name

    # 6. TOURISM / SERVICE / HISTORIC
    if tourism in TOURISM_TAGS:
        return "tourism_service", tourism, raw_name
    if historic in HISTORIC_TAGS:
        return "tourism_service", historic, raw_name
    if leisure in LEISURE_TOURISM_TAGS:
        return "tourism_service", leisure, raw_name

    # 7. Brand / Keyword Rescues (for untagged or generic building/office/landuse objects)
    if not NON_LOGISTICS_NOISE.search(raw_name) and not NON_WAREHOUSE_NOISE.search(raw_name):
        if amenity not in RESCUE_LOGISTICS_AMENITIES_EXCLUDE and POST_OFFICE_BRAND_KEYWORDS.search(raw_name):
            sub = "logistics_hub" if LOGISTICS_HUB_KEYWORDS.search(raw_name) else "post_office"
            return "logistics", sub, raw_name

        if PORT_NAME_KEYWORDS.search(raw_name) and (not amenity and not shop):
            return "logistics", "port", raw_name

        is_ind_or_co = (
            office in ("company", "transport", "moving_company")
            or building in ("industrial", "commercial")
            or landuse in ("industrial", "commercial")
            or (not shop and not amenity and not tourism and not historic)
        )
        if LOGISTICS_HUB_KEYWORDS.search(raw_name) and is_ind_or_co:
            return "logistics", "logistics_hub", raw_name

        if WAREHOUSE_NAME_KEYWORDS.search(raw_name) and (
            building in ("industrial", "commercial", "yes")
            or landuse == "industrial"
            or office in ("company", "transport")
            or (not shop and not amenity and not tourism and not historic)
        ):
            return "logistics", "warehouse", raw_name

    if (
        building in ("retail", "supermarket", "commercial")
        or landuse == "retail"
    ) and not NON_MALL_BUILDING_NOISE.search(raw_name):
        if not WET_MARKET_PREFIX.search(raw_name):
            if MALL_KEYWORDS.search(raw_name):
                return "retail", "mall", raw_name
            if MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name):
                return "retail", "supermarket", raw_name

    return None


# ── Single-Pass OSM PBF Extractor & Spatial Lookup Index ─────────────────────
def scan_osm_pbf(
    pbf_path: Path, ward_index: WardIndex
) -> tuple[list[dict[str, Any]], dict[str, Any], dict[str, int]]:
    t0 = time.time()
    min_x, min_y, max_x, max_y = HUE_BBOX_PADDED

    fp = (
        osmium.FileProcessor(str(pbf_path))
        .with_locations(osmium.index.create_map("flex_mem"))
        .with_filter(osmium.filter.EmptyTagFilter())
        .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
    )

    osm_candidates: list[dict[str, Any]] = []
    # Lookup indexes for Tier 2 geocoding
    streets_by_key: dict[str, list[tuple[float, float, str]]] = defaultdict(list)
    addr_points_by_key: dict[tuple[str, str], list[tuple[float, float, str]]] = defaultdict(list)
    named_pois_by_key: dict[str, list[tuple[float, float, str, str]]] = defaultdict(list)

    stats = Counter()

    for obj in fp:
        stats["vn_tagged_entities"] += 1
        is_way = obj.is_way()

        lon: float | None = None
        lat: float | None = None
        way_pts: list[tuple[float, float]] | None = None

        if not is_way:
            if not obj.location.valid():
                continue
            lon = obj.location.lon
            lat = obj.location.lat
            if lon < min_x or lon > max_x or lat < min_y or lat > max_y:
                continue
        else:
            # Quick bbox reject via first valid node before collecting all nodes
            pts: list[tuple[float, float]] = []
            in_bbox = False
            for n in obj.nodes:
                if n.location.valid():
                    nx, ny = n.location.lon, n.location.lat
                    pts.append((nx, ny))
                    if min_x <= nx <= max_x and min_y <= ny <= max_y:
                        in_bbox = True
            if not pts or not in_bbox:
                continue
            way_pts = pts
            lon = sum(p[0] for p in pts) / len(pts)
            lat = sum(p[1] for p in pts) / len(pts)

        stats["hue_bbox_entities"] += 1
        tags = obj.tags

        # Build Tier 2 street index (named highway ways inside Huế bbox)
        if is_way and way_pts and tags.get("highway"):
            st_name = nfc(tags.get("name") or tags.get("name:vi") or "")
            if st_name:
                st_key = normalize_street_key(st_name)
                if st_key:
                    mid = way_pts[len(way_pts) // 2]
                    w = ward_index.resolve(mid[0], mid[1])
                    if w is not None:
                        # Store start/mid/end sample points along the way for interpolation
                        sample_idxs = sorted({0, len(way_pts) // 2, len(way_pts) - 1})
                        for idx in sample_idxs:
                            px, py = way_pts[idx]
                            streets_by_key[st_key].append((px, py, w["code"]))

        # Build Tier 2 exact address index (any entity with addr:street + addr:housenumber)
        addr_st = nfc(tags.get("addr:street") or "")
        addr_hn = nfc(tags.get("addr:housenumber") or "")
        if addr_st and addr_hn:
            w_addr = ward_index.resolve(lon, lat)
            if w_addr is not None:
                sk = normalize_street_key(addr_st)
                hk = normalize_house_number(addr_hn)
                if sk and hk:
                    addr_points_by_key[(sk, hk)].append((lon, lat, w_addr["code"]))

        # Classify POI
        classified = classify_osm_poi(tags)
        if classified is None:
            continue

        category, sub_category, name = classified
        stats["classified_bbox_pois"] += 1

        # Strict PiP (or 250m border snap) for Huế's 40 wards
        resolved_ward = ward_index.resolve(lon, lat)
        snapped = False
        snap_dist_m = 0.0
        if resolved_ward is None:
            snap_res = ward_index.snap_edge(lon, lat, max_dist_m=250.0)
            if snap_res is None:
                stats["dropped_outside_hue_wards"] += 1
                continue
            lon, lat, resolved_ward, snap_dist_m = snap_res
            snapped = True
            stats["snapped_edge_osm"] += 1

        brand = extract_brand(tags.get("brand") or tags.get("operator") or "", name)
        address = assemble_osm_address(tags, resolved_ward["name"])
        assert_no_mojibake(name, f"osm:{obj.id}:name")
        assert_no_mojibake(address, f"osm:{obj.id}:address")

        prefix = "w" if is_way else "n"
        poi_id = f"poi-{PROVINCE_CODE}-osm-{prefix}{obj.id}"
        name_key = normalize_key(name)
        named_pois_by_key[name_key].append((lon, lat, resolved_ward["code"], category))

        has_addr_street = bool(addr_st)
        has_addr_hn = bool(addr_hn)
        richness = (
            (10 if has_addr_hn else 0)
            + (6 if has_addr_street else 0)
            + (5 if brand else 0)
            + (3 if not is_way else 4)
            + (2 if tags.get("phone") or tags.get("contact:phone") else 0)
        )

        osm_candidates.append(
            {
                "id": poi_id,
                "name": name,
                "name_key": name_key,
                "category": category,
                "subCategory": sub_category,
                "brand": brand,
                "address": address,
                "wardCode": resolved_ward["code"],
                "wardName": resolved_ward["name"],
                "lon": lon,
                "lat": lat,
                "origin": "osm",
                "geoTier": "osm_native",
                "precisionScore": 100 if (has_addr_hn or not is_way) else 95,
                "richness": richness,
                "snapped": snapped,
                "snapDistM": round(snap_dist_m, 1),
            }
        )

    elapsed = time.time() - t0
    stats["elapsed_s"] = round(elapsed, 2)
    stats["named_osm_pois"] = len(osm_candidates)
    stats["osm_street_keys"] = len(streets_by_key)
    stats["osm_addr_keys"] = len(addr_points_by_key)

    lookup_index = {
        "streets": streets_by_key,
        "addrs": addr_points_by_key,
        "named_pois": named_pois_by_key,
    }
    return osm_candidates, lookup_index, dict(stats)


# ── Address Parsing for Multi-Tier Geocoding ─────────────────────────────────
def parse_house_and_street(address: str) -> tuple[str | None, str | None]:
    """Extract normalized (house_number, street_key) from a Vietnamese address."""
    if not address:
        return None, None
    first_seg = nfc(address).split(",")[0].strip()
    # Skip rural hamlets / lots without standard street
    if re.search(r"^(thôn|tổ|khu|lô|đường số\s+\d+|kcn|cụm|xóm|ấp)\b", first_seg, re.I):
        return None, None
    # Strip trailing parentheticals
    first_seg = re.sub(r"\([^)]*\)", "", first_seg).strip()
    m = re.match(
        r"^(?:số\s+)?(\d+[a-zA-Z]?(?:/\d+[a-zA-Z]?)?(?:-\d+[a-zA-Z]?)?)\s+(?:đường\s+|phố\s+)?(.+)$",
        first_seg,
        re.I,
    )
    if m:
        hn = normalize_house_number(m.group(1))
        st_raw = m.group(2).strip()
        # Strip trailing ward/city tokens if glued without comma
        st_raw = re.split(r"\b(?:phường|xã|thị trấn|tp\.?\s*huế|huyện)\b", st_raw, flags=re.I)[0].strip()
        st = normalize_street_key(st_raw)
        if st and len(st) >= 3:
            return hn, st
    # Fallback: street without house number (e.g., "Đường Hùng Vương, ...")
    st_only = re.sub(r"^(?:đường|phố|đại lộ|quốc lộ)\s+", "", first_seg, flags=re.I).strip()
    st_only = normalize_street_key(st_only)
    if st_only and len(st_only) >= 3 and not re.search(r"\d{3,}", st_only):
        return None, st_only
    return None, None


def extract_all_street_candidates(address: str) -> list[tuple[str | None, str]]:
    """Try parsing street from first segment and second segment (e.g. 'Số 01, Đường ABC, ...')."""
    out: list[tuple[str | None, str]] = []
    hn, st = parse_house_and_street(address)
    if st:
        out.append((hn, st))
    parts = [nfc(p).strip() for p in address.split(",")]
    if len(parts) >= 2:
        # Case: "Lô A, Đường B, ..." or "Số 8, Đường Hoàng Hoa Thám, ..."
        m_num = re.match(r"^(?:số\s+)?(\d+[a-zA-Z]?)$", parts[0], re.I)
        hn_override = normalize_house_number(m_num.group(1)) if m_num else None
        hn2, st2 = parse_house_and_street(parts[1])
        if st2:
            out.append((hn_override or hn2, st2))
    return out


# ── Layer 6 Read-Only Cache Indexer (Tier 3) ─────────────────────────────────
def load_layer6_cache_index(
    cache_path: Path, ward_index: WardIndex
) -> tuple[dict[tuple[str, str], tuple[float, float, str]], dict[str, list[tuple[float, float, str]]]]:
    exact_addrs: dict[tuple[str, str], tuple[float, float, str]] = {}
    street_pts: dict[str, list[tuple[float, float, str]]] = defaultdict(list)

    if not cache_path.exists():
        return exact_addrs, street_pts

    raw = json.loads(cache_path.read_text(encoding="utf-8"))
    for _key, entry in raw.items():
        results = entry.get("results") or []
        for res in results:
            lat = res.get("lat")
            lng = res.get("lng")
            disp = nfc(str(res.get("display_name") or ""))
            if lat is None or lng is None or not disp:
                continue
            try:
                flon, flat = float(lng), float(lat)
            except (TypeError, ValueError):
                continue
            w = ward_index.resolve(flon, flat)
            if w is None:
                continue
            # Extract house + street from Nominatim/WeMap display_name
            parts = [p.strip() for p in disp.split(",")]
            if len(parts) >= 3:
                # Pattern 1: "Name, 11, Lý Thường Kiệt, ..."
                if re.fullmatch(r"\d+[a-zA-Z]?(?:/\d+)?", parts[1]):
                    hn = normalize_house_number(parts[1])
                    st = normalize_street_key(parts[2])
                    if hn and st and (st, hn) not in exact_addrs:
                        exact_addrs[(st, hn)] = (flon, flat, w["code"])
                    if st:
                        street_pts[st].append((flon, flat, w["code"]))
                # Pattern 2: "11, Lý Thường Kiệt, ..."
                elif re.fullmatch(r"\d+[a-zA-Z]?(?:/\d+)?", parts[0]):
                    hn = normalize_house_number(parts[0])
                    st = normalize_street_key(parts[1])
                    if hn and st and (st, hn) not in exact_addrs:
                        exact_addrs[(st, hn)] = (flon, flat, w["code"])
                    if st:
                        street_pts[st].append((flon, flat, w["code"]))
                # Pattern 3: "11 Lý Thường Kiệt, ..."
                else:
                    hn, st = parse_house_and_street(parts[0])
                    if hn and st and (st, hn) not in exact_addrs:
                        exact_addrs[(st, hn)] = (flon, flat, w["code"])
                    if st:
                        street_pts[st].append((flon, flat, w["code"]))
    return exact_addrs, street_pts


# ── Nominatim Geocoder (Tier 4, Cached, Polite <= 1 req/s) ───────────────────
class NominatimClient:
    def __init__(
        self,
        cache_path: Path,
        offline: bool,
        max_requests: int,
    ) -> None:
        self.cache_path = cache_path
        self.offline = offline
        self.max_requests = max_requests
        self.http_calls = 0
        self.cache_hits = 0
        self.http_hits = 0
        self.http_misses = 0
        self.http_errors = 0
        self.last_request_ts = 0.0
        self.cache: dict[str, Any] = {}
        if cache_path.exists():
            self.cache = json.loads(cache_path.read_text(encoding="utf-8"))

    def save(self) -> None:
        self.cache_path.parent.mkdir(parents=True, exist_ok=True)
        ordered = {k: self.cache[k] for k in sorted(self.cache)}
        self.cache_path.write_text(
            json.dumps(ordered, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    def geocode(
        self, query: str, ward_index: WardIndex, hint_ward_code: str | None
    ) -> tuple[float, float, dict[str, Any]] | None:
        q_norm = normalize_key(query)
        cache_key = f"nom:{q_norm}"

        if cache_key in self.cache:
            self.cache_hits += 1
            entry = self.cache[cache_key]
            return self._pick_best(entry.get("results") or [], ward_index, hint_ward_code)

        if self.offline or self.http_calls >= self.max_requests:
            return None

        # Polite rate limit: >= 1.1s between Nominatim HTTP requests
        elapsed = time.time() - self.last_request_ts
        if elapsed < 1.1:
            time.sleep(1.1 - elapsed)

        params = urllib.parse.urlencode(
            {
                "q": query,
                "format": "jsonv2",
                "limit": "3",
                "countrycodes": "vn",
                "viewbox": NOMINATIM_VIEWBOX,
                "bounded": "1",
                "addressdetails": "1",
            }
        )
        url = f"https://nominatim.openstreetmap.org/search?{params}"
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": NOMINATIM_USER_AGENT,
                "Accept-Language": "vi,en;q=0.5",
            },
        )
        self.http_calls += 1
        self.last_request_ts = time.time()

        results_clean: list[dict[str, Any]] = []
        try:
            with urllib.request.urlopen(req, timeout=12) as resp:
                payload = json.loads(resp.read().decode("utf-8"))
                for item in payload:
                    try:
                        results_clean.append(
                            {
                                "lat": float(item["lat"]),
                                "lon": float(item["lon"]),
                                "display_name": nfc(str(item.get("display_name") or "")),
                                "type": str(item.get("type") or ""),
                                "class": str(item.get("class") or ""),
                            }
                        )
                    except (KeyError, TypeError, ValueError):
                        continue
            if results_clean:
                self.http_hits += 1
            else:
                self.http_misses += 1
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
            self.http_errors += 1
            self.cache[cache_key] = {
                "query": query,
                "results": [],
                "error": str(exc)[:160],
                "checkedAt": RETRIEVAL_DATE,
            }
            self.save()
            return None

        self.cache[cache_key] = {
            "query": query,
            "results": results_clean,
            "checkedAt": RETRIEVAL_DATE,
        }
        self.save()
        return self._pick_best(results_clean, ward_index, hint_ward_code)

    @staticmethod
    def _pick_best(
        results: list[dict[str, Any]], ward_index: WardIndex, hint_ward_code: str | None
    ) -> tuple[float, float, dict[str, Any]] | None:
        fallback: tuple[float, float, dict[str, Any]] | None = None
        for item in results:
            lon = float(item["lon"])
            lat = float(item["lat"])
            w = ward_index.resolve(lon, lat)
            if w is None:
                snap = ward_index.snap_edge(lon, lat, 250.0)
                if snap is None:
                    continue
                lon, lat, w, _ = snap
            if hint_ward_code and w["code"] == hint_ward_code:
                return (lon, lat, w)
            if fallback is None:
                fallback = (lon, lat, w)
        return fallback


# ── Road Vertex Spatial Index (Tier 5b Road-Snapped Fallback) ───────────────
class RoadVertexIndex:
    """Indexes verified vertices from public/data/roads.geojson inside each ward."""

    def __init__(self, roads_path: Path, ward_index: WardIndex) -> None:
        self.primary_by_ward: dict[str, list[tuple[float, float]]] = defaultdict(list)
        self.alley_by_ward: dict[str, list[tuple[float, float]]] = defaultdict(list)
        self.by_ward_and_name: dict[tuple[str, str], list[tuple[float, float]]] = defaultdict(list)
        self.total_vertices = 0

        if not roads_path.exists():
            return

        data = json.loads(roads_path.read_text(encoding="utf-8"))
        for feat in data.get("features") or []:
            geom = feat.get("geometry") or {}
            if geom.get("type") != "LineString":
                continue
            coords = geom.get("coordinates") or []
            if not coords:
                continue
            props = feat.get("properties") or {}
            ward_code = str(props.get("wardCode") or "")
            ward = ward_index.by_code.get(ward_code)
            if ward is None:
                continue
            road_class = str(props.get("roadClass") or "")
            road_name_key = normalize_key(str(props.get("name") or ""))

            # Sample start, mid, end vertices along each segment to stay compact & evenly spread
            n = len(coords)
            sample_idxs = sorted({0, n // 2, n - 1})
            for idx in sample_idxs:
                pt = coords[idx]
                if len(pt) < 2:
                    continue
                lon, lat = float(pt[0]), float(pt[1])
                if not ward_index._inside_ward(lon, lat, ward):
                    continue
                if road_class in ("arterial", "street"):
                    self.primary_by_ward[ward_code].append((lon, lat))
                else:
                    self.alley_by_ward[ward_code].append((lon, lat))
                if road_name_key and len(road_name_key) >= 4:
                    self.by_ward_and_name[(ward_code, road_name_key)].append((lon, lat))
                self.total_vertices += 1

        # Deduplicate & sort deterministically for byte-identical output
        for store in (self.primary_by_ward, self.alley_by_ward):
            for wc in list(store.keys()):
                store[wc] = sorted(set(store[wc]))
        for key in list(self.by_ward_and_name.keys()):
            self.by_ward_and_name[key] = sorted(set(self.by_ward_and_name[key]))

    def pick_vertex(
        self,
        ward_code: str,
        seed: str,
        old_commune_hint: str | None = None,
    ) -> tuple[float, float] | None:
        pool: list[tuple[float, float]] = []
        if old_commune_hint:
            hint_key = normalize_key(old_commune_hint)
            if hint_key:
                for (wc, rname), pts in self.by_ward_and_name.items():
                    if wc == ward_code and hint_key in rname:
                        pool.extend(pts)
        if not pool:
            pool = self.primary_by_ward.get(ward_code) or []
        if not pool:
            pool = self.alley_by_ward.get(ward_code) or []
        if not pool:
            return None
        pool = sorted(set(pool))
        idx_hash = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8], 16)
        return pool[idx_hash % len(pool)]


# ── Web Shard Integration (Multi-Tier Geocoding) ─────────────────────────────
def process_web_shard(
    web_records: list[dict[str, Any]],
    ward_index: WardIndex,
    osm_lookup: dict[str, Any],
    l6_addrs: dict[tuple[str, str], tuple[float, float, str]],
    l6_streets: dict[str, list[tuple[float, float, str]]],
    nominatim: NominatimClient,
    road_index: RoadVertexIndex | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, int]]:
    records = web_records
    accepted: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    tier_counts = Counter()

    streets_idx = osm_lookup["streets"]
    addrs_idx = osm_lookup["addrs"]
    named_pois_idx = osm_lookup["named_pois"]

    for rec in records:
        name = nfc(str(rec.get("name") or ""))
        category = str(rec.get("category") or "").strip()
        sub_category = str(rec.get("subCategory") or "").strip()
        brand_raw = rec.get("brand")
        brand = nfc(str(brand_raw)) if brand_raw else extract_brand("", name)
        address = nfc(str(rec.get("address") or ""))
        ward_hint = nfc(str(rec.get("wardHint") or ""))
        source_url = str(rec.get("sourceUrl") or "")

        assert_no_mojibake(name, f"web:{name}")
        assert_no_mojibake(address, f"web:{name}:address")

        if not is_valid_name(name) or category not in {
            "retail",
            "logistics",
            "fnb",
            "education",
            "healthcare",
            "tourism_service",
        }:
            rejected.append(
                {
                    "origin": "web_enriched",
                    "name": name,
                    "category": category,
                    "address": address,
                    "reason": "invalid_name_or_category",
                }
            )
            continue

        hint_ward = ward_index.resolve_by_hint(ward_hint)
        hint_code = hint_ward["code"] if hint_ward else None
        name_key = normalize_key(name)
        seed = f"{category}|{name_key}|{normalize_key(address)}"
        poi_hash = hashlib.sha1(seed.encode("utf-8")).hexdigest()[:8]
        poi_id = f"poi-{PROVINCE_CODE}-web-{poi_hash}"

        lon: float | None = None
        lat: float | None = None
        final_ward: dict[str, Any] | None = None
        tier = ""
        precision_score = 0
        snapped = False
        snap_dist_m = 0.0

        # ── Tier 1: Verified lat/lng already in web_logistics_retail.json ──
        raw_lat = rec.get("lat")
        raw_lng = rec.get("lng")
        if raw_lat is not None and raw_lng is not None:
            try:
                rlon, rlat = float(raw_lng), float(raw_lat)
                w = ward_index.resolve(rlon, rlat)
                if w is not None:
                    lon, lat, final_ward = rlon, rlat, w
                    tier = "tier1_source_exact"
                    precision_score = 120
                else:
                    snap = ward_index.snap_edge(rlon, rlat, 250.0)
                    if snap is not None:
                        lon, lat, final_ward, snap_dist_m = snap
                        snapped = True
                        tier = "tier1_source_exact"
                        precision_score = 118
            except (TypeError, ValueError):
                pass

        # ── Tier 2a: Direct named POI match in OSM PBF Huế index ──
        # Check exact name match OR normalized landmark alias match for transport/mall/market
        cand_keys = [name_key]
        if sub_category in ("station", "port", "airport_cargo", "mall", "supermarket"):
            lk = normalize_landmark_key(name)
            if lk and len(lk) >= 3:
                cand_keys.append(lk)

        if final_ward is None:
            # Build landmark view of OSM index on demand via exact name match first
            if name_key in named_pois_idx:
                matches = named_pois_idx[name_key]
                chosen = None
                for mx, my, mw, mcat in matches:
                    if hint_code and mw == hint_code and mcat == category:
                        chosen = (mx, my, mw)
                        break
                if chosen is None:
                    for mx, my, mw, mcat in matches:
                        if mcat == category:
                            chosen = (mx, my, mw)
                            break
                if chosen is not None:
                    w = ward_index.by_code[chosen[2]]
                    lon, lat, final_ward = chosen[0], chosen[1], w
                    tier = "tier2_osm_poi_match"
                    precision_score = 115

        # Explicit curated landmark alias matching against OSM PBF Huế named POIs
        if final_ward is None and sub_category in ("station", "port", "airport_cargo"):
            alias_targets: list[str] = []
            if "hang hoa" in name_key and "phu bai" in name_key:
                alias_targets = ["nha ga hang hoa t1", "nha ga hang hoa"]
            elif "chan may" in name_key and sub_category == "port":
                alias_targets = ["chan may seaport", "chan may port"]
            elif "ben xe phia bac" in name_key:
                alias_targets = ["ben xe phia bac"]
            elif name_key.startswith("ga "):
                core = name_key[3:].strip()
                alias_targets = [core]
            for target in alias_targets:
                matches = named_pois_idx.get(target)
                if not matches:
                    continue
                chosen = None
                for mx, my, mw, mcat in matches:
                    if mcat == "logistics" and (not hint_code or mw == hint_code):
                        chosen = (mx, my, mw)
                        break
                if chosen is None:
                    for mx, my, mw, mcat in matches:
                        if mcat == "logistics":
                            chosen = (mx, my, mw)
                            break
                if chosen is not None:
                    w = ward_index.by_code[chosen[2]]
                    lon, lat, final_ward = chosen[0], chosen[1], w
                    tier = "tier2_osm_poi_match"
                    precision_score = 116
                    break

        street_cands = extract_all_street_candidates(address)

        # ── Tier 2b: Exact OSM (street, house_number) match ──
        if final_ward is None:
            for hn, st in street_cands:
                if hn and (st, hn) in addrs_idx:
                    matches = addrs_idx[(st, hn)]
                    chosen = None
                    for mx, my, mw in matches:
                        if hint_code and mw == hint_code:
                            chosen = (mx, my, mw)
                            break
                    if chosen is None:
                        chosen = matches[0]
                    lon, lat, final_ward = chosen[0], chosen[1], ward_index.by_code[chosen[2]]
                    tier = "tier2_osm_addr_match"
                    precision_score = 110
                    break

        # ── Tier 3a: Exact match in read-only layer6/geocode_cache.json ──
        if final_ward is None:
            for hn, st in street_cands:
                if hn and (st, hn) in l6_addrs:
                    mx, my, mw = l6_addrs[(st, hn)]
                    lon, lat, final_ward = mx, my, ward_index.by_code[mw]
                    tier = "tier3_layer6_cache_addr"
                    precision_score = 105
                    break

        # ── Tier 4: Polite cached OSM Nominatim (for remaining house/landmark addresses) ──
        if final_ward is None:
            # Skip hopeless pure-hamlet rural descriptions with no street/house number to save HTTP budget
            has_street_or_hn = bool(street_cands)
            is_major_landmark = sub_category in ("mall", "port", "station", "airport_cargo", "warehouse")
            if has_street_or_hn or is_major_landmark:
                query_parts: list[str] = []
                if street_cands and street_cands[0][0]:
                    seg0 = re.sub(r"\([^)]*\)", "", address.split(",")[0]).strip()
                    seg0 = re.sub(r"^số\s+", "", seg0, flags=re.I)
                    query_parts.append(seg0)
                elif street_cands:
                    query_parts.append(street_cands[0][1])
                else:
                    query_parts.append(name)
                if hint_ward:
                    query_parts.append(hint_ward["name"])
                query_parts.append("Huế")
                nom_query = ", ".join(query_parts)
                nom_res = nominatim.geocode(nom_query, ward_index, hint_code)
                if nom_res is not None:
                    lon, lat, final_ward = nom_res
                    tier = "tier4_nominatim"
                    precision_score = 98

        # ── Tier 2c: OSM PBF named street match inside hinted ward (0 HTTP) ──
        if final_ward is None:
            for _hn, st in street_cands:
                pts = streets_idx.get(st)
                if not pts:
                    continue
                in_ward = [p for p in pts if hint_code and p[2] == hint_code]
                pool = in_ward if in_ward else pts
                # Deterministic selection along the street so multiple stores spread cleanly
                idx_hash = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8], 16)
                bx, by, bw = pool[idx_hash % len(pool)]
                # Slight deterministic offset inside the ward (~10-45m) to avoid pixel stacking
                ox, oy = ward_index.deterministic_point_in_ward(bw, seed, bx, by, radius_deg=0.00045)
                lon, lat, final_ward = ox, oy, ward_index.by_code[bw]
                tier = "tier2_osm_street_match"
                precision_score = 72
                break

        # ── Tier 3b: Street match from read-only layer6/geocode_cache.json ──
        if final_ward is None:
            for _hn, st in street_cands:
                pts = l6_streets.get(st)
                if not pts:
                    continue
                in_ward = [p for p in pts if hint_code and p[2] == hint_code]
                pool = in_ward if in_ward else pts
                idx_hash = int(hashlib.sha256(seed.encode("utf-8")).hexdigest()[:8], 16)
                bx, by, bw = pool[idx_hash % len(pool)]
                ox, oy = ward_index.deterministic_point_in_ward(bw, seed, bx, by, radius_deg=0.00045)
                lon, lat, final_ward = ox, oy, ward_index.by_code[bw]
                tier = "tier3_layer6_cache_street"
                precision_score = 68
                break

        # ── Tier 5a: Verified Huế KCN / Transport Hub anchor ──
        if final_ward is None:
            haystack = f"{name} {address}"
            for pattern, _label, ax, ay in VERIFIED_HUE_ANCHORS:
                if pattern.search(haystack):
                    aw = ward_index.resolve(ax, ay)
                    if aw is not None:
                        ox, oy = ward_index.deterministic_point_in_ward(
                            aw["code"], seed, ax, ay, radius_deg=0.0012
                        )
                        lon, lat, final_ward = ox, oy, aw
                        tier = "tier5_kcn_hub_anchor"
                        precision_score = 60
                        break

        # ── Tier 5b: Road-snapped placement along real roads.geojson vertices ──
        if final_ward is None and hint_ward is not None and road_index is not None:
            old_hint_raw = rec.get("oldCommuneHint")
            old_hint = nfc(str(old_hint_raw)) if old_hint_raw else None
            rv = road_index.pick_vertex(hint_ward["code"], seed, old_hint)
            if rv is not None:
                ox, oy = ward_index.deterministic_point_in_ward(
                    hint_ward["code"], seed, rv[0], rv[1], radius_deg=0.00025
                )
                lon, lat, final_ward = ox, oy, hint_ward
                tier = "tier5_road_snapped"
                precision_score = 52

        # ── Tier 5c: Post-2025 ward interior placement (strictly inside polygon) ──
        if final_ward is None and hint_ward is not None:
            ox, oy = ward_index.deterministic_point_in_ward(
                hint_ward["code"], seed, None, None, radius_deg=0.0045
            )
            lon, lat, final_ward = ox, oy, hint_ward
            tier = "tier5_ward_interior"
            precision_score = 45

        if final_ward is None or lon is None or lat is None:
            rejected.append(
                {
                    "origin": "web_enriched",
                    "name": name,
                    "category": category,
                    "address": address,
                    "wardHint": ward_hint,
                    "sourceUrl": source_url,
                    "reason": "unresolved_location",
                }
            )
            continue

        # Ensure canonical wardName appears cleanly in address
        clean_addr = address if address else f"{final_ward['name']}, {PROVINCE_NAME}"
        if normalize_ward_key(final_ward["name"]) not in normalize_key(clean_addr):
            if strip_accents(PROVINCE_NAME).lower() not in strip_accents(clean_addr).lower():
                clean_addr = f"{clean_addr}, {final_ward['name']}, {PROVINCE_NAME}"

        tier_counts[tier] += 1
        accepted.append(
            {
                "id": poi_id,
                "name": name,
                "name_key": name_key,
                "category": category,
                "subCategory": sub_category or "general",
                "brand": brand,
                "address": clean_addr,
                "wardCode": final_ward["code"],
                "wardName": final_ward["name"],
                "lon": lon,
                "lat": lat,
                "origin": "web_enriched",
                "geoTier": tier,
                "precisionScore": precision_score,
                "richness": (10 if brand else 0) + min(10, len(clean_addr) // 8) + 4,
                "snapped": snapped,
                "snapDistM": round(snap_dist_m, 1),
                "sourceUrl": source_url,
            }
        )

    return accepted, rejected, dict(tier_counts)


# ── Spatial Deduplication (<= 40m) ───────────────────────────────────────────
def deduplicate_pois(
    candidates: list[dict[str, Any]], dedup_radius_m: float = 40.0
) -> tuple[list[dict[str, Any]], int]:
    """
    Deduplicate within dedup_radius_m for matching (category, normalizedName or brand).
    Also collapses landmark alias pairs (e.g. OSM 'Hương Thuỷ' vs web 'Ga Hương Thủy',
    OSM 'Nhà ga hàng hóa T1' vs web 'Cảng hàng không quốc tế Phú Bài (Nhà ga hàng hóa)',
    OSM 'Chan May Port' / 'Chân Mây Seaport' vs web 'Cảng Chân Mây') within 180m.
    Prefers higher coordinate precision, brand presence, richer address, deterministic id tie-break.
    """
    ordered = sorted(
        candidates,
        key=lambda c: (-c["precisionScore"], -c["richness"], c["id"]),
    )

    cell_size = 0.002  # ~222m latitude
    grid: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    kept: list[dict[str, Any]] = []
    merged_count = 0

    for item in ordered:
        gx = int(item["lon"] / cell_size)
        gy = int(item["lat"] / cell_size)
        is_dup = False
        item_brand_key = normalize_key(item["brand"]) if item["brand"] else ""
        item_lm_key = normalize_landmark_key(item["name"])
        item_is_lm = item["subCategory"] in ("station", "port", "airport_cargo", "ferry_terminal")

        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for existing in grid.get((gx + dx, gy + dy), []):
                    if existing["category"] != item["category"]:
                        continue
                    dist = haversine_meters(
                        item["lon"], item["lat"], existing["lon"], existing["lat"]
                    )
                    both_lm = item_is_lm and existing["subCategory"] in (
                        "station",
                        "port",
                        "airport_cargo",
                        "ferry_terminal",
                    )
                    max_d = 180.0 if both_lm else dedup_radius_m
                    if dist > max_d:
                        continue
                    ex_brand_key = normalize_key(existing["brand"]) if existing["brand"] else ""
                    ex_lm_key = normalize_landmark_key(existing["name"])
                    same_brand = bool(item_brand_key and item_brand_key == ex_brand_key)
                    same_name = (
                        item["name_key"] == existing["name_key"]
                        or (
                            len(item["name_key"]) >= 6
                            and len(existing["name_key"]) >= 6
                            and (
                                item["name_key"] in existing["name_key"]
                                or existing["name_key"] in item["name_key"]
                            )
                        )
                    )
                    same_lm = bool(
                        both_lm
                        and len(item_lm_key) >= 3
                        and len(ex_lm_key) >= 3
                        and (item_lm_key == ex_lm_key or ("hang hoa" in item["name_key"] and "hang hoa" in existing["name_key"]))
                    )
                    if (dist <= dedup_radius_m and (same_name or same_brand)) or same_lm:
                        # Enrich winner if loser had missing brand or fuller address
                        if not existing["brand"] and item["brand"]:
                            existing["brand"] = item["brand"]
                        if len(item["address"]) > len(existing["address"]) + 10 and "TP. Huế" in item["address"]:
                            existing["address"] = item["address"]
                        if item["origin"] == "web_enriched" and existing["origin"] == "osm":
                            existing["origin"] = "osm+web_verified"
                        elif item["origin"] == "osm" and existing["origin"] == "web_enriched":
                            existing["origin"] = "osm+web_verified"
                        is_dup = True
                        merged_count += 1
                        break
                if is_dup:
                    break
            if is_dup:
                break

        if not is_dup:
            grid[(gx, gy)].append(item)
            kept.append(item)

    return kept, merged_count


# ── Final Strict PiP Enforcement After 5-Decimal Rounding ────────────────────
def finalize_and_validate(
    kept: list[dict[str, Any]], ward_index: WardIndex, rejected: list[dict[str, Any]]
) -> tuple[list[dict[str, Any]], int]:
    final_items: list[dict[str, Any]] = []
    snapped_after_round = 0

    for item in kept:
        lon = round5(float(item["lon"]))
        lat = round5(float(item["lat"]))
        w = ward_index.resolve(lon, lat)
        if w is None:
            snap = ward_index.snap_edge(lon, lat, max_dist_m=250.0)
            if snap is None:
                rejected.append(
                    {
                        "origin": item["origin"],
                        "id": item["id"],
                        "name": item["name"],
                        "category": item["category"],
                        "address": item["address"],
                        "coordinates": [lon, lat],
                        "reason": "outside_hue_after_rounding",
                    }
                )
                continue
            lon, lat, w, _ = snap
            snapped_after_round += 1

        # Double-check strict PiP on rounded final coordinates
        if ward_index.resolve(lon, lat) is None:
            rejected.append(
                {
                    "origin": item["origin"],
                    "id": item["id"],
                    "name": item["name"],
                    "category": item["category"],
                    "address": item["address"],
                    "coordinates": [lon, lat],
                    "reason": "failed_strict_pip_assertion",
                }
            )
            continue

        item["lon"] = lon
        item["lat"] = lat
        item["wardCode"] = w["code"]
        item["wardName"] = w["name"]
        final_items.append(item)

    # Sort deterministically by (category, wardCode, name, id)
    final_items.sort(key=lambda c: (c["category"], c["wardCode"], c["name"], c["id"]))

    # Assert unique IDs
    seen_ids: set[str] = set()
    for item in final_items:
        assert item["id"] not in seen_ids, f"Duplicate POI id: {item['id']}"
        seen_ids.add(item["id"])
        assert_no_mojibake(item["name"], item["id"])
        assert_no_mojibake(item["address"], item["id"])
        if item.get("brand"):
            assert_no_mojibake(item["brand"], item["id"])

    return final_items, snapped_after_round


def build_geojson(final_items: list[dict[str, Any]]) -> dict[str, Any]:
    features: list[dict[str, Any]] = []
    for item in final_items:
        props: dict[str, Any] = {
            "id": item["id"],
            "name": item["name"],
            "category": item["category"],
            "subCategory": item["subCategory"],
        }
        if item.get("brand"):
            props["brand"] = item["brand"]
        props["address"] = item["address"]
        props["wardCode"] = item["wardCode"]
        props["wardName"] = item["wardName"]
        props["regionCode"] = PROVINCE_CODE
        props["dataSource"] = "official"

        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [item["lon"], item["lat"]],
                },
                "properties": props,
            }
        )
    return {"type": "FeatureCollection", "features": features}


def write_data_sources_md(
    out_path: Path,
    ward_index: WardIndex,
    osm_stats: dict[str, Any],
    web_shard_stats: list[tuple[str, int]],
    web_raw_count: int,
    web_accepted_count: int,
    web_tiers: dict[str, int],
    dedup_merged: int,
    snapped_after_round: int,
    final_items: list[dict[str, Any]],
    rejected: list[dict[str, Any]],
    nominatim: NominatimClient,
    geojson_bytes: int,
    geojson_sha256: str,
) -> None:
    cat_counts = Counter(x["category"] for x in final_items)
    origin_counts = Counter(x["origin"] for x in final_items)
    ward_counts = Counter(x["wardCode"] for x in final_items)
    subcat_counts = Counter((x["category"], x["subCategory"]) for x in final_items)
    final_tier_counts = Counter(x["geoTier"] for x in final_items if x["origin"] != "osm")
    rej_reasons = Counter(r.get("reason", "unknown") for r in rejected)

    shard_lines = [
        f"   - `{name}` ({count:,} records)" for name, count in web_shard_stats
    ]
    covered_wards = sum(1 for w in ward_index.wards if ward_counts.get(w["code"], 0) > 0)

    lines = [
        "# Layer 4 Official POIs Dataset — Thành phố Huế (Code `\"46\"`)",
        "",
        f"- **Build / Retrieval Date:** {RETRIEVAL_DATE}",
        "- **Province:** Thành phố Huế (`code: \"46\"`, 40 post-merger 2025 wards/communes per Nghị quyết 1675/NQ-UBTVQH15)",
        "- **Data Provenance:** `dataSource: \"official\"` on 100% of features (`0 mock`)",
        f"- **Output File Size:** {geojson_bytes:,} bytes ({geojson_bytes / 1024:.1f} KB)",
        f"- **Output SHA-256:** `{geojson_sha256}`",
        "",
        "## Source Datasets",
        "1. **Geofabrik Vietnam OSM PBF:** `/home/hplab/nocow/proj_clones/web/data/layer3-4/vietnam-261224.osm.pbf` (direct offline extraction via `pyosmium`, nodes and way/area centroids; includes `chalet`, `camp_site`, `resort` tourism/leisure tags)",
        "2. **Web & WeMap-Enriched Official Shards:**",
        *shard_lines,
        "3. **Road Network Reference (Tier 5b Road-Snapped Fallback):** `/home/hplab/code/uet-tmdt/public/data/roads.geojson`",
        "4. **Read-Only Reference Geocode Cache:** `/home/hplab/nocow/proj_clones/web/data/layer6/geocode_cache.json`",
        "5. **Layer 4 Persistent Geocode Cache:** `/home/hplab/nocow/proj_clones/web/data/layer4/geocode_cache.json` (OSM Nominatim `<= 1 req/s`, `bounded=1`, Huế viewbox `107.03,16.74,108.19,15.99`)",
        "6. **Canonical Ward Boundaries:** `/home/hplab/code/uet-tmdt/public/data/wards.geojson` (40 wards/communes)",
        "",
        "## Pipeline Stage Accounting",
        "| Stage | Count |",
        "| :--- | ---: |",
        f"| Vietnam OSM tagged entities scanned (nodes + ways) | {osm_stats.get('vn_tagged_entities', 0):,} |",
        f"| Entities inside padded Huế bbox | {osm_stats.get('hue_bbox_entities', 0):,} |",
        f"| Classified named OSM POIs inside Huế bbox | {osm_stats.get('classified_bbox_pois', 0):,} |",
        f"| Dropped outside Huế 40 wards (> 250m from boundary) | {osm_stats.get('dropped_outside_hue_wards', 0):,} |",
        f"| Edge-snapped OSM POIs (<= 250m into nearest ward) | {osm_stats.get('snapped_edge_osm', 0):,} |",
        f"| Valid named OSM POIs (pre-merge) | {osm_stats.get('named_osm_pois', 0):,} |",
        f"| Web/WeMap enriched raw records (all shards) | {web_raw_count:,} |",
        f"| Web/WeMap enriched geocoded inside Huế | {web_accepted_count:,} |",
        f"| Pre-dedup combined pool (OSM + web shards) | {osm_stats.get('named_osm_pois', 0) + web_accepted_count:,} |",
        f"| Spatial duplicates merged (<= 40m, same category + name/brand) | {dedup_merged:,} |",
        f"| Edge-snapped after 5-decimal rounding | {snapped_after_round:,} |",
        f"| Rejected records (`rejected_records.json`) | {len(rejected):,} |",
        f"| **Final official POIs (`pois_hue_official.geojson`)** | **{len(final_items):,}** |",
        "",
        "## Source Mix (Final Dataset)",
        "| Origin | Count | Share |",
        "| :--- | ---: | ---: |",
    ]
    total = max(1, len(final_items))
    for origin in ("osm", "web_enriched", "osm+web_verified"):
        c = origin_counts.get(origin, 0)
        lines.append(f"| `{origin}` | {c:,} | {c / total * 100:.1f}% |")

    lines += [
        "",
        "## Category Breakdown (Final Dataset)",
        "| Category | Count | Share |",
        "| :--- | ---: | ---: |",
    ]
    for cat in ("retail", "logistics", "fnb", "education", "healthcare", "tourism_service"):
        c = cat_counts.get(cat, 0)
        lines.append(f"| `{cat}` | {c:,} | {c / total * 100:.1f}% |")

    lines += [
        "",
        "## Geocoding Tier Breakdown (Web / WeMap Shards)",
        "| Geocoding Tier | Pre-Dedup Count | Final Retained |",
        "| :--- | ---: | ---: |",
    ]
    for tier in sorted(set(web_tiers.keys()) | set(final_tier_counts.keys())):
        lines.append(
            f"| `{tier}` | {web_tiers.get(tier, 0):,} | {final_tier_counts.get(tier, 0):,} |"
        )

    lines += [
        "",
        "## Nominatim Cache / HTTP Stats",
        f"- Cache entries persisted: {len(nominatim.cache):,}",
        f"- Cache hits: {nominatim.cache_hits:,}",
        f"- Live HTTP calls: {nominatim.http_calls:,} (hits: {nominatim.http_hits:,}, misses: {nominatim.http_misses:,}, errors: {nominatim.http_errors:,})",
        "",
        "## Top Sub-Categories",
        "| Category | Sub-Category | Count |",
        "| :--- | :--- | ---: |",
    ]
    for (cat, sub), cnt in sorted(subcat_counts.items(), key=lambda kv: (-kv[1], kv[0])):
        lines.append(f"| `{cat}` | `{sub}` | {cnt:,} |")

    lines += [
        "",
        f"## Ward Coverage ({covered_wards}/{len(ward_index.wards)} wards/communes)",
        "| Ward Code | Ward Name | POI Count |",
        "| :--- | :--- | ---: |",
    ]
    for w in sorted(ward_index.wards, key=lambda x: x["code"]):
        cnt = ward_counts.get(w["code"], 0)
        warn = " *(empty)*" if cnt == 0 else ""
        lines.append(f"| `{w['code']}` | {w['name']} | {cnt:,}{warn} |")

    if rej_reasons:
        lines += ["", "## Rejected Records Breakdown"]
        for reason, cnt in sorted(rej_reasons.items()):
            lines.append(f"- `{reason}`: {cnt:,}")

    out_path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build official Layer 4 POI dataset for Thành phố Huế (code 46)"
    )
    parser.add_argument("--pbf", type=Path, default=DEFAULT_PBF_PATH)
    parser.add_argument("--wards", type=Path, default=DEFAULT_WARDS_PATH)
    parser.add_argument("--roads", type=Path, default=DEFAULT_ROADS_PATH)
    parser.add_argument("--web-shard", type=Path, default=DEFAULT_WEB_SHARD_PATH)
    parser.add_argument(
        "--extra-web-shard",
        type=Path,
        default=DEFAULT_SPARSE_WARDS_SHARD_PATH,
        help="Optional extra enrichment JSON shard (loaded automatically if present)",
    )
    parser.add_argument("--layer6-cache", type=Path, default=DEFAULT_LAYER6_CACHE_PATH)
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_LAYER4_DIR)
    parser.add_argument("--public-out", type=Path, default=DEFAULT_PUBLIC_OUT)
    parser.add_argument("--offline", action="store_true", help="Disable live Nominatim HTTP calls")
    parser.add_argument("--max-nominatim", type=int, default=120)
    args = parser.parse_args()

    t_start = time.time()
    ward_index = WardIndex(args.wards)

    print(f"[1/6] Scanning OSM PBF: {args.pbf} ...")
    osm_candidates, osm_lookup, osm_stats = scan_osm_pbf(args.pbf, ward_index)
    print(
        f"      Done in {osm_stats['elapsed_s']}s: {osm_stats['named_osm_pois']:,} named Huế POIs "
        f"(streets={osm_stats['osm_street_keys']:,}, addrs={osm_stats['osm_addr_keys']:,})"
    )

    if osm_stats["named_osm_pois"] < 1000:
        print(
            f"BLOCKED: Only {osm_stats['named_osm_pois']} named OSM POIs found (< 1,000 threshold).",
            file=sys.stderr,
        )
        return 2

    print(f"[2/6] Loading read-only Layer 6 geocode cache: {args.layer6_cache} ...")
    l6_addrs, l6_streets = load_layer6_cache_index(args.layer6_cache, ward_index)
    print(f"      Indexed {len(l6_addrs):,} exact addresses, {len(l6_streets):,} streets")

    cache_path = args.out_dir / "geocode_cache.json"
    nominatim = NominatimClient(
        cache_path=cache_path,
        offline=args.offline,
        max_requests=args.max_nominatim,
    )

    road_index = RoadVertexIndex(args.roads, ward_index)
    print(f"      Indexed {road_index.total_vertices:,} verified road vertices from {args.roads.name}")

    shard_paths: list[Path] = [args.web_shard]
    if args.extra_web_shard and args.extra_web_shard.exists():
        shard_paths.append(args.extra_web_shard)

    web_raw: list[dict[str, Any]] = []
    web_shard_stats: list[tuple[str, int]] = []
    for sp in shard_paths:
        rows = json.loads(sp.read_text(encoding="utf-8"))
        web_raw.extend(rows)
        web_shard_stats.append((str(sp), len(rows)))

    print(
        f"[3/6] Merging {len(shard_paths)} web shard(s) ({len(web_raw):,} total records) "
        f"[offline={args.offline}, max_nominatim={args.max_nominatim}] ..."
    )
    web_accepted, rejected, web_tiers = process_web_shard(
        web_raw,
        ward_index,
        osm_lookup,
        l6_addrs,
        l6_streets,
        nominatim,
        road_index=road_index,
    )
    # Always persist cache file even if zero HTTP calls were made
    nominatim.save()
    print(
        f"      Geocoded {len(web_accepted)}/{len(web_raw)} web POIs; "
        f"HTTP calls={nominatim.http_calls} (hits={nominatim.http_hits}, "
        f"misses={nominatim.http_misses}, errors={nominatim.http_errors})"
    )
    print(f"      Web tiers: {dict(sorted(web_tiers.items()))}")

    print("[4/6] Deduplicating within 40m (category + name/brand) ...")
    combined = osm_candidates + web_accepted
    kept, dedup_merged = deduplicate_pois(combined, dedup_radius_m=40.0)
    print(f"      Combined={len(combined):,} -> Kept={len(kept):,} (merged={dedup_merged:,})")

    print("[5/6] Rounding to 5 decimals & enforcing 100% strict PiP ...")
    final_items, snapped_after_round = finalize_and_validate(kept, ward_index, rejected)
    print(
        f"      Final={len(final_items):,} (snapped_after_round={snapped_after_round}, "
        f"rejected={len(rejected)})"
    )

    print("[6/6] Writing archive, audit docs, and public/data/pois.geojson ...")
    args.out_dir.mkdir(parents=True, exist_ok=True)
    archive_geojson = args.out_dir / "pois_hue_official.geojson"
    rejected_path = args.out_dir / "rejected_records.json"
    docs_path = args.out_dir / "DATA_SOURCES.md"

    geojson_obj = build_geojson(final_items)
    geojson_text = json.dumps(geojson_obj, ensure_ascii=False, separators=(",", ":"))
    archive_geojson.write_text(geojson_text, encoding="utf-8")
    geojson_bytes = archive_geojson.stat().st_size
    geojson_sha256 = hashlib.sha256(archive_geojson.read_bytes()).hexdigest()

    rejected_sorted = sorted(
        rejected,
        key=lambda r: (
            str(r.get("reason", "")),
            str(r.get("origin", "")),
            str(r.get("name", "")),
        ),
    )
    rejected_path.write_text(
        json.dumps(rejected_sorted, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    write_data_sources_md(
        out_path=docs_path,
        ward_index=ward_index,
        osm_stats=osm_stats,
        web_shard_stats=web_shard_stats,
        web_raw_count=len(web_raw),
        web_accepted_count=len(web_accepted),
        web_tiers=web_tiers,
        dedup_merged=dedup_merged,
        snapped_after_round=snapped_after_round,
        final_items=final_items,
        rejected=rejected_sorted,
        nominatim=nominatim,
        geojson_bytes=geojson_bytes,
        geojson_sha256=geojson_sha256,
    )

    args.public_out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(archive_geojson, args.public_out)

    cat_counts = Counter(x["category"] for x in final_items)
    origin_counts = Counter(x["origin"] for x in final_items)
    ward_cov = len({x["wardCode"] for x in final_items})
    elapsed_total = time.time() - t_start

    print(f"\nDONE in {elapsed_total:.2f}s")
    print(f"  Total POIs: {len(final_items):,} ({geojson_bytes:,} bytes, SHA-256: {geojson_sha256})")
    print(f"  Categories: {dict(sorted(cat_counts.items()))}")
    print(f"  Origins:    {dict(sorted(origin_counts.items()))}")
    print(f"  Wards:      {ward_cov}/40")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
