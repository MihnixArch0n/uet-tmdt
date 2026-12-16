#!/usr/bin/env python3
"""
Offline Layer 4 POI Extractor for AtlasIQ.

Reads local Geofabrik Vietnam OSM PBF directly via pyosmium (zero Overpass API calls),
classifies into PoiCategory ('warehouse' | 'post_office' | 'logistics_hub' | 'mall' | 'supermarket'),
normalizes brands and addresses, deduplicates spatially nearby entries, assigns Layer 1-3
parent province regionCode (official 2-digit GSO "01".."96"), and outputs lightweight public/data/pois.geojson.
"""

from __future__ import annotations

import argparse
import json
import math
import os
import re
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import osmium

DEFAULT_PBF_PATH = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf"
)
BRAND_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    # Logistics & Delivery
    (re.compile(r"\bviettel\s*post\b|\bbưu cục viettel\b", re.I), "Viettel Post"),
    (re.compile(r"\bvn\s*post\b|\bvietnam\s*post\b|\bbưu điện\b", re.I), "VNPost"),
    (re.compile(r"\bghtk\b|giao hàng tiết kiệm|giaohangtietkiem", re.I), "GHTK"),
    (re.compile(r"\bghn\b|giao hàng nhanh|giaohangnhanh", re.I), "GHN"),
    (re.compile(r"\bspx\b|shopee\s*express", re.I), "Shopee Express"),
    (re.compile(r"\bj\s*&\s*t\b", re.I), "J&T Express"),
    (re.compile(r"\bninja\s*van\b", re.I), "Ninja Van"),
    (re.compile(r"\bbest\s*express\b", re.I), "Best Express"),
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
    # Modern Retail, Malls & Mini-marts
    (re.compile(r"\bco\.?op\s*food\b|\bcoopfood\b", re.I), "Co.op Food"),
    (re.compile(r"\bco\.?op\s*smile\b", re.I), "Co.op Smile"),
    (re.compile(r"\bco\.?op\s*mart\b|\bcoopmart\b|\bco\.?op\s*xtra\b", re.I), "Co.opmart"),
    (re.compile(r"\bwinmart\b|\bvinmart\b", re.I), "WinMart"),
    (re.compile(r"\bbách hóa xanh\b|\bbach hoa xanh\b|\bbhx\b", re.I), "Bách Hóa Xanh"),
    (re.compile(r"\bbig\s*c\b|\bgo!\b", re.I), "GO! / Big C"),
    (re.compile(r"\bmega\s*market\b|\bmm\s*mega\b|\bmetro\b", re.I), "MM Mega Market"),
    (re.compile(r"\blotte\s*mart\b", re.I), "LOTTE Mart"),
    (re.compile(r"\blotte\s*(department|center|mall)\b", re.I), "Lotte"),
    (re.compile(r"\baeon\b", re.I), "Aeon"),
    (re.compile(r"\bvincom\b", re.I), "Vincom"),
    (re.compile(r"\btops\s*market\b", re.I), "Tops Market"),
    (re.compile(r"\bemart\b", re.I), "Emart"),
    (re.compile(r"\bfujimart\b", re.I), "FujiMart"),
    (re.compile(r"\bbrg\s*mart\b|\bhapro\s*mart\b", re.I), "BRGMart"),
    (re.compile(r"\bsatramart\b|\bsatrafoods\b", re.I), "Satramart"),
    (re.compile(r"\blanchi\s*mart\b", re.I), "LanChi Mart"),
    (re.compile(r"\bcircle\s*k\b", re.I), "Circle K"),
    (re.compile(r"\bgs25\b", re.I), "GS25"),
    (re.compile(r"\bfamily\s*mart\b|\bfamilymart\b", re.I), "FamilyMart"),
    (re.compile(r"\bministop\b", re.I), "Ministop"),
    (re.compile(r"\b7-?eleven\b", re.I), "7-Eleven"),
    (re.compile(r"\bb'?s\s*mart\b", re.I), "B's Mart"),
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
    (re.compile(r"\bpharmacity\b", re.I), "Pharmacity"),
    (re.compile(r"\blong châu\b|\blong chau\b", re.I), "Long Châu"),
    (re.compile(r"\ban khang\b", re.I), "An Khang"),
    (re.compile(r"\bfahasa\b", re.I), "Fahasa"),
    (re.compile(r"\bmuji\b", re.I), "MUJI"),
    (re.compile(r"\buniqlo\b", re.I), "UNIQLO"),
    (re.compile(r"\bdecathlon\b", re.I), "Decathlon"),
    (re.compile(r"\bparkson\b", re.I), "Parkson"),
    (re.compile(r"\btakashimaya\b", re.I), "Takashimaya"),
    (re.compile(r"\bcrescent\s*mall\b", re.I), "Crescent Mall"),
    (re.compile(r"\bgigamall\b", re.I), "Gigamall"),
    (re.compile(r"\bsc\s*vivocity\b", re.I), "SC VivoCity"),
]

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
MALL_KEYWORDS = re.compile(
    r"\bmall\b|vincom|aeon|parkson|takashimaya|lotte\s*(department|center|mall)|"
    r"crescent|gigamall|vivocity|estella|diamond\s*plaza|\btttm\b|"
    r"trung tâm thương mại|plaza|shopping\s*cent(er|re)|thiso\s*mall|parc\s*mall|"
    r"vạn hạnh\s*mall|van hanh\s*mall|savico|tràng tiền\s*plaza|indochina\s*plaza|"
    r"the garden|mipec|artemis|mac plaza|mê linh plaza|melinh plaza|sense city|"
    r"trung tâm mua sắm",
    re.I,
)
MODERN_RETAIL_CHAIN_KEYWORDS = re.compile(
    r"winmart|vinmart|bách hóa xanh|bach hoa xanh|\bbhx\b|co\.?op\s*(mart|food|xtra|smile)|"
    r"coopmart|coopfood|big\s*c|\bgo!\b|mega\s*market|mm\s*mega|lotte\s*mart|emart|"
    r"tops\s*market|fujimart|brg\s*mart|hapro\s*mart|satra(mart|foods)|lanchi\s*mart|"
    r"circle\s*k|\bgs25\b|family\s*mart|familymart|ministop|7-?eleven|b'?s\s*mart|"
    r"muji|uniqlo|decathlon|guardian|watsons|hasaki|sociolla|"
    r"thế giới di động|the gioi di dong|\btgdd\b|điện máy xanh|dien may xanh|\bdmx\b|"
    r"fpt\s*shop|cellphone\s*s|hoàng hà mobile|hoang ha mobile|viettel\s*store|"
    r"nguyễn kim|nguyen kim|media\s*mart|siêu thị điện máy|pico|"
    r"con cưng|concung|kids\s*plaza|bibo\s*mart|ava\s*kids|mykingdom|fahasa|"
    r"pharmacity|long châu|long chau|an khang|siêu thị|\bminimart\b|\bmini\s*mart\b|\bintimex\b",
    re.I,
)
SUPERMARKET_KEEP_KEYWORDS = re.compile(
    r"siêu thị|mart|coop|co\.?op|big\s*c|mega|emart|aeon|tops|bách hóa|market",
    re.I,
)
NON_LOGISTICS_NOISE = re.compile(
    r"\bkho bạc\b|^khóm\b|\bkhóm\s+\d|thanh tra giao thông|sở giao thông|"
    r"viện chiến lược|giám sát giao thông|vận tải du lịch|vận tải hành khách|"
    r"xe khách|nhà xe du lịch|bến xe|trạm xăng|cây xăng|xăng dầu|petrolimex|"
    r"pvoil|phân phối khí|vinbus|xe buýt|bus\s*depot|tổng cục hải quan|"
    r"tổ chức sự kiện|cơ khí xây dựng|ocean hub|đồ lót|ubnd|ủy ban|công an|quân sự",
    re.I,
)
NON_WAREHOUSE_NOISE = re.compile(
    r"vườn ốc|quán|nhà hàng|cafe|coffee|khách sạn|hotel|karaoke|massage|"
    r"chùa|đình|nhà thờ|trường|school|bệnh viện|phòng khám|gym|yoga|"
    r"honda|yamaha|toyota|thang máy|hoa lụa|tattoo|tiệm vải|chợ\s|"
    r"hớt tóc|barber|nail|spa|bida|billiards|cầm đồ|xổ số|vietlott|"
    r"tiệm vàng|nha khoa|thú y|sửa xe|rửa xe|gara|garage|vá vỏ|"
    r"cơm tấm|phở|bún|trà sữa|bánh mì|\bkho bạc\b|^khóm\b|\bkhóm\s+\d|"
    r"vinbus|bus\s*depot|tổng cục hải quan|xăng dầu|petrolimex|pvoil",
    re.I,
)
NON_MALL_BUILDING_NOISE = re.compile(
    r"tòa nhà|toà nhà|\btower\b|furniture|sofa|nội thất|văn phòng|\boffice\b",
    re.I,
)
WET_MARKET_PREFIX = re.compile(r"^chợ\b", re.I)

RESCUE_MODERN_RETAIL_SHOPS = {
    "convenience",
    "wholesale",
    "variety_store",
    "general",
    "electronics",
    "mobile_phone",
    "cosmetics",
    "chemist",
    "baby_goods",
    "books",
}
EXCLUDED_NON_POI_AMENITIES = {
    "school",
    "university",
    "college",
    "kindergarten",
    "hospital",
    "clinic",
    "doctors",
    "dentist",
    "bank",
    "atm",
    "fuel",
    "restaurant",
    "cafe",
    "fast_food",
    "bar",
    "pub",
    "place_of_worship",
    "bus_station",
    "parking",
}
PLACEHOLDER_NAMES = {"abc", "ddf", "yes", "no", "warehouse", "supermarket", "none", "null"}


def strip_accents(text: str) -> str:
    nfd = unicodedata.normalize("NFD", text)
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    return stripped.replace("đ", "d").replace("Đ", "D")


def normalize_name_key(name: str) -> str:
    cleaned = strip_accents(name).lower()
    cleaned = re.sub(r"[^a-z0-9\s]", " ", cleaned)
    return re.sub(r"\s+", " ", cleaned).strip()


def haversine_meters(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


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
            lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi
        ):
            inside = not inside
        j = i
    return inside


def point_in_polygon_coords(lon: float, lat: float, rings: list[list[list[float]]]) -> bool:
    if not rings or not point_in_ring(lon, lat, rings[0]):
        return False
    for hole in rings[1:]:
        if point_in_ring(lon, lat, hole):
            return False
    return True


class ProvinceLookup:
    def __init__(self, polygons: list[dict[str, Any]]) -> None:
        self.polygons = polygons

    @classmethod
    def from_sources(cls, repo_root: Path, custom_path: Path | None) -> "ProvinceLookup":
        candidates: list[Path] = []
        if custom_path is not None:
            candidates.append(custom_path)
        else:
            candidates.append(repo_root / "public/data/boundaries/provinces.geojson")

        chosen: Path | None = None
        for cand in candidates:
            if cand.exists():
                chosen = cand
                break

        if chosen is None:
            raise FileNotFoundError(
                "34-province boundary GeoJSON (public/data/boundaries/provinces.geojson) not found; "
                "run `node scripts/build-boundaries.mjs` first."
            )

        data = json.loads(chosen.read_text(encoding="utf-8"))
        polygons: list[dict[str, Any]] = []

        for feat in data.get("features", []):
            props = feat.get("properties") or {}
            geom = feat.get("geometry") or {}
            gtype = geom.get("type")
            coords = geom.get("coordinates")
            if gtype not in ("Polygon", "MultiPolygon") or not coords:
                continue

            raw_code = str(props.get("code") or "").strip()
            if not re.fullmatch(r"\d{2}", raw_code):
                continue
            code = raw_code
            vi_name = str(props.get("name") or code)

            poly_list = [coords] if gtype == "Polygon" else coords
            xs: list[float] = []
            ys: list[float] = []
            for poly in poly_list:
                if poly and poly[0]:
                    for pt in poly[0]:
                        xs.append(pt[0])
                        ys.append(pt[1])
            if not xs:
                continue
            bbox = (min(xs), min(ys), max(xs), max(ys))
            centroid = (sum(xs) / len(xs), sum(ys) / len(ys))
            polygons.append(
                {
                    "code": code,
                    "name": vi_name,
                    "bbox": bbox,
                    "centroid": centroid,
                    "polys": poly_list,
                }
            )

        return cls(polygons)

    def resolve(self, lon: float, lat: float) -> tuple[str, str] | None:
        for item in self.polygons:
            min_x, min_y, max_x, max_y = item["bbox"]
            if lon < min_x or lon > max_x or lat < min_y or lat > max_y:
                continue
            for poly in item["polys"]:
                if point_in_polygon_coords(lon, lat, poly):
                    return item["code"], item["name"]

        # Nearest centroid fallback within ~0.35 deg (~38 km) for coastal / simplified edges
        best_dist = float("inf")
        best_match: tuple[str, str] | None = None
        for item in self.polygons:
            cx, cy = item["centroid"]
            dist = math.hypot(lon - cx, lat - cy)
            if dist < best_dist:
                best_dist = dist
                best_match = (item["code"], item["name"])
        if best_dist <= 0.35 and best_match is not None:
            return best_match
        return None


def is_valid_poi_name(raw_name: str) -> bool:
    return bool(raw_name) and len(raw_name) >= 2 and raw_name.lower() not in PLACEHOLDER_NAMES


def extract_brand(tags: osmium.osm.TagList, name: str) -> str | None:
    raw_brand = unicodedata.normalize(
        "NFC", (tags.get("brand") or tags.get("operator") or "").strip()
    )
    normalized_name = unicodedata.normalize("NFC", name)
    search_text = f"{raw_brand} {normalized_name}".strip()
    for pattern, canonical in BRAND_PATTERNS:
        if pattern.search(search_text):
            return canonical
    if raw_brand and len(raw_brand) >= 2 and raw_brand.lower() not in {"yes", "no", "unknown"}:
        return raw_brand
    return None


def classify_poi(tags: osmium.osm.TagList) -> tuple[str, str] | None:
    """Returns (category, display_name) or None if excluded."""
    shop = tags.get("shop")
    amenity = tags.get("amenity")
    office = tags.get("office")
    building = tags.get("building")
    industrial = tags.get("industrial")
    landuse = tags.get("landuse")

    is_explicit_postal = amenity in ("post_office", "parcel_locker", "post_depot")
    is_explicit_warehouse = (
        building == "warehouse" or industrial == "warehouse" or amenity == "warehouse"
    )

    if not (is_explicit_postal or is_explicit_warehouse) and any(
        tags.get(k)
        for k in ("highway", "waterway", "natural", "boundary", "place", "route", "railway", "aeroway")
    ):
        return None

    raw_name = unicodedata.normalize(
        "NFC",
        (
            tags.get("name:vi")
            or tags.get("name")
            or tags.get("brand")
            or tags.get("operator")
            or ""
        ).strip(),
    )
    has_valid_name = is_valid_poi_name(raw_name)

    # 1. Postal & parcel lockers (named or unnamed post_office / post_depot)
    if is_explicit_postal:
        if has_valid_name and LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics_hub", raw_name
        if has_valid_name:
            return "post_office", raw_name
        if amenity in ("post_office", "post_depot"):
            return "post_office", "Bưu cục (OSM)"
        return None

    # 2. Logistics & courier offices (require logistics/post keywords for generic transport/moving offices)
    if office in ("logistics", "courier") or amenity in ("courier", "logistics"):
        if not has_valid_name or NON_LOGISTICS_NOISE.search(raw_name) or NON_WAREHOUSE_NOISE.search(raw_name):
            return None
        if POST_OFFICE_BRAND_KEYWORDS.search(raw_name) and not LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "post_office", raw_name
        return "logistics_hub", raw_name

    if office in ("transport", "moving_company"):
        if not has_valid_name or NON_LOGISTICS_NOISE.search(raw_name) or NON_WAREHOUSE_NOISE.search(raw_name):
            return None
        if POST_OFFICE_BRAND_KEYWORDS.search(raw_name) and not LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "post_office", raw_name
        if LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics_hub", raw_name
        if WAREHOUSE_NAME_KEYWORDS.search(raw_name):
            return "warehouse", raw_name
        return None

    # 3. Warehouses & distribution hubs (named or unnamed)
    if is_explicit_warehouse:
        if has_valid_name:
            if NON_WAREHOUSE_NOISE.search(raw_name) or NON_LOGISTICS_NOISE.search(raw_name):
                return None
            if LOGISTICS_HUB_KEYWORDS.search(raw_name):
                return "logistics_hub", raw_name
            if MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name) and not WAREHOUSE_NAME_KEYWORDS.search(raw_name):
                return "supermarket", raw_name
            return "warehouse", raw_name
        return "warehouse", "Kho hàng (OSM)"

    # Remaining rules require a valid non-noisy name
    if not has_valid_name:
        return None
    if NON_LOGISTICS_NOISE.search(raw_name) or NON_WAREHOUSE_NOISE.search(raw_name):
        return None

    # 4. Keyword/brand rescue for mis-tagged logistics, post offices & warehouses
    if amenity not in EXCLUDED_NON_POI_AMENITIES and POST_OFFICE_BRAND_KEYWORDS.search(raw_name):
        if LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics_hub", raw_name
        return "post_office", raw_name

    is_industrial_or_company = (
        office in ("company", "logistics", "transport")
        or building in ("industrial", "commercial")
        or landuse in ("industrial", "commercial")
        or shop == "wholesale"
        or (not shop and not amenity)
    )
    if LOGISTICS_HUB_KEYWORDS.search(raw_name) and is_industrial_or_company:
        return "logistics_hub", raw_name

    is_warehouse_context = (
        building in ("industrial", "commercial", "yes")
        or landuse == "industrial"
        or office == "company"
        or shop == "wholesale"
        or (not shop and not amenity)
    )
    if WAREHOUSE_NAME_KEYWORDS.search(raw_name) and is_warehouse_context:
        return "warehouse", raw_name

    # 5. Shopping malls & Modern retail chains
    if shop == "mall":
        return "mall", raw_name

    if shop == "department_store":
        if WET_MARKET_PREFIX.search(raw_name) and not (
            MALL_KEYWORDS.search(raw_name) or MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name)
        ):
            return None
        if MALL_KEYWORDS.search(raw_name):
            return "mall", raw_name
        if MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name):
            return "supermarket", raw_name
        return None

    if shop == "supermarket":
        if WET_MARKET_PREFIX.search(raw_name) and not (
            SUPERMARKET_KEEP_KEYWORDS.search(raw_name)
            or MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name)
        ):
            return None
        return "supermarket", raw_name

    if (
        shop in RESCUE_MODERN_RETAIL_SHOPS
        or building in ("retail", "supermarket", "commercial")
        or landuse == "retail"
    ):
        if WET_MARKET_PREFIX.search(raw_name) and not (
            MALL_KEYWORDS.search(raw_name) or MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name)
        ):
            return None
        if MODERN_RETAIL_CHAIN_KEYWORDS.search(raw_name):
            return "supermarket", raw_name
        if MALL_KEYWORDS.search(raw_name) and not NON_MALL_BUILDING_NOISE.search(raw_name) and shop not in (
            "electronics",
            "mobile_phone",
            "cosmetics",
            "chemist",
            "baby_goods",
            "books",
        ):
            return "mall", raw_name

    return None


def assemble_address(tags: osmium.osm.TagList, province_name: str) -> str:
    if tags.get("addr:full"):
        full = tags.get("addr:full", "").strip()
        if full:
            return full

    street_part = " ".join(
        p for p in [tags.get("addr:housenumber"), tags.get("addr:street")] if p
    ).strip()
    parts = [
        p.strip()
        for p in [
            street_part,
            tags.get("addr:subdistrict") or tags.get("addr:ward"),
            tags.get("addr:district"),
            tags.get("addr:city") or tags.get("addr:province"),
        ]
        if p and p.strip()
    ]
    if not parts:
        return province_name
    joined = ", ".join(parts)
    if len(parts) == 1 and strip_accents(province_name).lower() not in strip_accents(joined).lower():
        return f"{joined}, {province_name}"
    return joined


def run_extraction(pbf_path: Path, boundaries_path: Path | None, output_path: Path) -> None:
    t0 = time.time()
    repo_root = Path(__file__).resolve().parent.parent
    lookup = ProvinceLookup.from_sources(repo_root, boundaries_path)

    fp = (
        osmium.FileProcessor(str(pbf_path))
        .with_locations(osmium.index.create_map("flex_mem"))
        .with_filter(osmium.filter.EmptyTagFilter())
        .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
    )

    candidates: list[dict[str, Any]] = []
    unnamed_fallbacks = {"Kho hàng (OSM)", "Bưu cục (OSM)"}

    for obj in fp:
        classified = classify_poi(obj.tags)
        if classified is None:
            continue
        category, name = classified

        lon: float | None = None
        lat: float | None = None
        is_way = obj.is_way()

        if obj.is_node():
            if not obj.location.valid():
                continue
            lon = obj.location.lon
            lat = obj.location.lat
        elif is_way:
            pts = [(n.lon, n.lat) for n in obj.nodes if n.location.valid()]
            if not pts:
                continue
            lon = sum(p[0] for p in pts) / len(pts)
            lat = sum(p[1] for p in pts) / len(pts)

        if lon is None or lat is None:
            continue

        lon = round(lon, 5)
        lat = round(lat, 5)
        if not (101.0 <= lon <= 118.0 and 6.0 <= lat <= 24.0):
            continue

        resolved = lookup.resolve(lon, lat)
        if resolved is None:
            continue
        region_code, province_name = resolved

        brand = extract_brand(obj.tags, name)
        address = assemble_address(obj.tags, province_name)
        prefix = "w" if is_way else "n"
        poi_id = f"poi-osm-{prefix}{obj.id}"
        is_named = name not in unnamed_fallbacks

        # Quality score for deduplication priority: named, ways & richly tagged entries win
        richness = (
            (20 if is_named else 0)
            + (10 if is_way else 0)
            + (5 if brand else 0)
            + (3 if obj.tags.get("addr:street") else 0)
            + (1 if obj.tags.get("addr:district") else 0)
        )

        candidates.append(
            {
                "id": poi_id,
                "name": name,
                "name_key": normalize_name_key(name),
                "is_named": is_named,
                "category": category,
                "brand": brand,
                "address": address,
                "regionCode": region_code,
                "lon": lon,
                "lat": lat,
                "richness": richness,
            }
        )

    # Sort richest candidates first for deterministic deduplication
    candidates.sort(key=lambda c: (-c["richness"], c["id"]))

    grid: dict[tuple[int, int], list[dict[str, Any]]] = defaultdict(list)
    accepted: list[dict[str, Any]] = []
    dedup_radius_m = 80.0

    for item in candidates:
        gx = int(item["lon"] / 0.002)
        gy = int(item["lat"] / 0.002)
        is_dup = False
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for existing in grid.get((gx + dx, gy + dy), []):
                    dist = haversine_meters(
                        item["lon"], item["lat"], existing["lon"], existing["lat"]
                    )
                    if dist > dedup_radius_m:
                        continue
                    if not item["is_named"]:
                        if (
                            existing["name"] == item["name"]
                            and existing["category"] == item["category"]
                            and dist <= 40.0
                        ):
                            is_dup = True
                            break
                        if (
                            item["name"] == "Kho hàng (OSM)"
                            and existing["is_named"]
                            and existing["category"] in ("warehouse", "logistics_hub")
                            and dist <= 50.0
                        ):
                            is_dup = True
                            break
                        if (
                            item["name"] == "Bưu cục (OSM)"
                            and existing["is_named"]
                            and existing["category"] in ("post_office", "logistics_hub")
                            and dist <= 50.0
                        ):
                            is_dup = True
                            break
                        continue
                    same_brand = (
                        item["brand"] is not None
                        and item["brand"] == existing["brand"]
                        and item["category"] == existing["category"]
                    )
                    same_name = (
                        item["name_key"] == existing["name_key"]
                        or (
                            len(item["name_key"]) >= 5
                            and len(existing["name_key"]) >= 5
                            and (
                                item["name_key"] in existing["name_key"]
                                or existing["name_key"] in item["name_key"]
                            )
                        )
                    )
                    if same_brand or same_name:
                        is_dup = True
                        break
                if is_dup:
                    break
            if is_dup:
                break

        if not is_dup:
            grid[(gx, gy)].append(item)
            accepted.append(item)

    # Sort deterministically by regionCode, category, id
    accepted.sort(key=lambda c: (c["regionCode"], c["category"], c["id"]))

    features: list[dict[str, Any]] = []
    for item in accepted:
        props: dict[str, Any] = {
            "id": item["id"],
            "name": item["name"],
            "category": item["category"],
            "address": item["address"],
            "regionCode": item["regionCode"],
        }
        if item["brand"]:
            props["brand"] = item["brand"]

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

    geojson = {
        "type": "FeatureCollection",
        "features": features,
    }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(
        json.dumps(geojson, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )

    size_bytes = output_path.stat().st_size
    if size_bytes >= 3 * 1024 * 1024:
        raise RuntimeError(f"Output {output_path} exceeds 3 MB ({size_bytes} bytes)")

    valid_codes = {item["code"] for item in lookup.polygons}
    for feat in features:
        rc = feat["properties"]["regionCode"]
        if not re.fullmatch(r"\d{2}", rc) or rc not in valid_codes:
            raise RuntimeError(f"Invalid POI regionCode: {rc}")

    elapsed = time.time() - t0
    size_kb = size_bytes / 1024
    cat_counts = Counter(f["properties"]["category"] for f in features)
    prov_counts = Counter(f["properties"]["regionCode"] for f in features)

    print(
        f"Extracted {len(features)} POIs across {len(prov_counts)} provinces in {elapsed:.2f}s -> {output_path} ({size_kb:.1f} KB)"
    )
    print(f"Categories: {dict(cat_counts)}")
    print(f"Top provinces: {prov_counts.most_common(10)}")

    cats = ["warehouse", "logistics_hub", "post_office", "mall", "supermarket"]
    prov_names = {item["code"]: item["name"] for item in lookup.polygons}
    prov_cat: dict[str, Counter[str]] = {c: Counter() for c in prov_names}
    for feat in features:
        p = feat["properties"]
        prov_cat[p["regionCode"]][p["category"]] += 1
    print("\nZero counts per category across 34 provinces:")
    for c in cats:
        zeros = [
            f"{code} {prov_names[code]}"
            for code in sorted(prov_names)
            if prov_cat[code][c] == 0
        ]
        print(f"  {c}: {len(zeros)}/34 provinces have 0")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Extract offline Layer 4 POIs from Geofabrik Vietnam OSM PBF"
    )
    parser.add_argument("--pbf", type=Path, default=DEFAULT_PBF_PATH)
    parser.add_argument("--boundaries", type=Path, default=None)
    parser.add_argument(
        "--out",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "public/data/pois.geojson",
    )
    args = parser.parse_args()

    if not args.pbf.exists():
        print(f"Error: PBF file not found: {args.pbf}", file=sys.stderr)
        return 1

    run_extraction(args.pbf, args.boundaries, args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
