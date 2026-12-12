#!/usr/bin/env python3
"""
Offline Layer 4 POI Extractor for AtlasIQ.

Reads local Geofabrik Vietnam OSM PBF directly via pyosmium (zero Overpass API calls),
classifies into PoiCategory ('warehouse' | 'post_office' | 'logistics_hub' | 'mall' | 'supermarket'),
normalizes brands and addresses, deduplicates spatially nearby entries, assigns Layer 1-3
parent province regionCode (VN-*), and outputs lightweight public/data/pois.geojson.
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
DEFAULT_FALLBACK_BOUNDARIES = Path(
    "/home/hplab/nocow/proj_clones/web/data/layer1/Free-GIS-Data/"
    "Vietnam Administrative Divisions (Pre-2025) - Đơn vị hành chính Việt Nam (Trước 2025)/"
    "Provinces_included_Paracel_SpratlyIslands.geojson"
)

# Authoritative Free-GIS Pre-2025 Name -> (ISO VN-* code matching demographics.json, Vietnamese display name)
FREE_GIS_PROVINCE_MAP: dict[str, tuple[str, str]] = {
    "Lai Chau": ("VN-01", "Tỉnh Lai Châu"),
    "Lao Cai": ("VN-02", "Tỉnh Lào Cai"),
    "Ha Giang": ("VN-03", "Tỉnh Hà Giang"),
    "Cao Bang": ("VN-04", "Tỉnh Cao Bằng"),
    "Son La": ("VN-05", "Tỉnh Sơn La"),
    "Yen Bai": ("VN-06", "Tỉnh Yên Bái"),
    "Tuyen Quang": ("VN-07", "Tỉnh Tuyên Quang"),
    "Lang Son": ("VN-09", "Tỉnh Lạng Sơn"),
    "Quang Ninh": ("VN-13", "Tỉnh Quảng Ninh"),
    "Hoa Binh": ("VN-14", "Tỉnh Hòa Bình"),
    "Ninh Binh": ("VN-18", "Tỉnh Ninh Bình"),
    "Thai Binh": ("VN-20", "Tỉnh Thái Bình"),
    "Thanh Hoa": ("VN-21", "Tỉnh Thanh Hóa"),
    "Nghe An": ("VN-22", "Tỉnh Nghệ An"),
    "Ha Tinh": ("VN-23", "Tỉnh Hà Tĩnh"),
    "Quang Binh": ("VN-24", "Tỉnh Quảng Bình"),
    "Quang Tri": ("VN-25", "Tỉnh Quảng Trị"),
    "Thua Thien - Hue": ("VN-26", "Tỉnh Thừa Thiên Huế"),
    "Quang Nam": ("VN-27", "Tỉnh Quảng Nam"),
    "Kon Tum": ("VN-28", "Tỉnh Kon Tum"),
    "Quang Ngai": ("VN-29", "Tỉnh Quảng Ngai"),
    "Gia Lai": ("VN-30", "Tỉnh Gia Lai"),
    "Binh Dinh": ("VN-31", "Tỉnh Bình Định"),
    "Phu Yen": ("VN-32", "Tỉnh Phú Yên"),
    "Dak Lak": ("VN-33", "Tỉnh Đắk Lắk"),
    "Khanh Hoa": ("VN-34", "Tỉnh Khánh Hòa"),
    "Lam Dong": ("VN-35", "Tỉnh Lâm Đồng"),
    "Ninh Thuan": ("VN-36", "Tỉnh Ninh Thuận"),
    "Tay Ninh": ("VN-37", "Tỉnh Tây Ninh"),
    "Dong Nai": ("VN-39", "Tỉnh Đồng Nai"),
    "Binh Thuan": ("VN-40", "Tỉnh Bình Thuận"),
    "Long An": ("VN-41", "Tỉnh Long An"),
    "Ba Ria - Vung Tau": ("VN-43", "Tỉnh Bà Rịa - Vũng Tàu"),
    "An Giang": ("VN-44", "Tỉnh An Giang"),
    "Dong Thap": ("VN-45", "Tỉnh Đồng Tháp"),
    "Tien Giang": ("VN-46", "Tỉnh Tiền Giang"),
    "Kien Giang": ("VN-47", "Tỉnh Kiên Giang"),
    "Vinh Long": ("VN-49", "Tỉnh Vĩnh Long"),
    "Ben Tre": ("VN-50", "Tỉnh Bến Tre"),
    "Tra Vinh": ("VN-51", "Tỉnh Trà Vinh"),
    "Soc Trang": ("VN-52", "Tỉnh Sóc Trăng"),
    "Bac Kan": ("VN-53", "Tỉnh Bắc Kạn"),
    "Bac Giang": ("VN-54", "Tỉnh Bắc Giang"),
    "Bac Lieu": ("VN-55", "Tỉnh Bạc Liêu"),
    "Bac Ninh": ("VN-56", "Tỉnh Bắc Ninh"),
    "Binh Duong": ("VN-57", "Tỉnh Bình Dương"),
    "Binh Phuoc": ("VN-58", "Tỉnh Bình Phước"),
    "Ca Mau": ("VN-59", "Tỉnh Cà Mau"),
    "Hai Duong": ("VN-61", "Tỉnh Hải Dương"),
    "Ha Nam": ("VN-63", "Tỉnh Hà Nam"),
    "Hung Yen": ("VN-66", "Tỉnh Hưng Yên"),
    "Nam Dinh": ("VN-67", "Tỉnh Nam Định"),
    "Phu Tho": ("VN-68", "Tỉnh Phú Thọ"),
    "Thai Nguyen": ("VN-69", "Tỉnh Thái Nguyên"),
    "Vinh Phuc": ("VN-70", "Tỉnh Vĩnh Phúc"),
    "Dien Bien": ("VN-71", "Tỉnh Điện Biên"),
    "Dak Nong": ("VN-72", "Tỉnh Đắk Nông"),
    "Hau Giang": ("VN-73", "Tỉnh Hậu Giang"),
    "Can Tho city": ("VN-CT", "Thành phố Cần Thơ"),
    "Da Nang city": ("VN-DN", "Thành phố Đà Nẵng"),
    "Ha Noi city": ("VN-HN", "Thành phố Hà Nội"),
    "Hai Phong city": ("VN-HP", "Thành phố Hải Phòng"),
    "Ho Chi Minh city": ("VN-SG", "Thành phố Hồ Chí Minh"),
}

BRAND_PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bviettel\s*post\b|\bbưu cục viettel\b", re.I), "Viettel Post"),
    (re.compile(r"\bvn\s*post\b|\bvietnam\s*post\b|\bbưu điện\b", re.I), "VNPost"),
    (re.compile(r"\bghtk\b|giao hàng tiết kiệm|giaohangtietkiem", re.I), "GHTK"),
    (re.compile(r"\bghn\b|giao hàng nhanh|giaohangnhanh", re.I), "GHN"),
    (re.compile(r"\bspx\b|shopee\s*express", re.I), "Shopee Express"),
    (re.compile(r"\bj\s*&\s*t\b", re.I), "J&T Express"),
    (re.compile(r"\bninja\s*van\b", re.I), "Ninja Van"),
    (re.compile(r"\bbest\s*express\b", re.I), "Best Express"),
    (re.compile(r"\bdhl\b", re.I), "DHL"),
    (re.compile(r"\bfedex\b", re.I), "FedEx"),
    (re.compile(r"\bkerry\b", re.I), "Kerry Express"),
    (re.compile(r"\bwinmart\b|\bvinmart\b", re.I), "WinMart"),
    (re.compile(r"\bco\.?op\s*mart\b|\bcoopmart\b|\bco\.?op\s*xtra\b", re.I), "Co.opmart"),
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
    (re.compile(r"\bparkson\b", re.I), "Parkson"),
    (re.compile(r"\btakashimaya\b", re.I), "Takashimaya"),
    (re.compile(r"\bcrescent\s*mall\b", re.I), "Crescent Mall"),
    (re.compile(r"\bgigamall\b", re.I), "Gigamall"),
    (re.compile(r"\bsc\s*vivocity\b", re.I), "SC VivoCity"),
]

LOGISTICS_HUB_KEYWORDS = re.compile(
    r"\bhub\b|trung chuyển|phân loại|\blogistics\b|fulfillment|\bicd\b|"
    r"chành xe|giao nhận|vận tải|kho tổng|tổng kho|tập kết|\bdhl\b|\bfedex\b|"
    r"\bcdek\b|\bkerry\b|distribution|sorting|\bdc\b",
    re.I,
)
POST_OFFICE_BRAND_KEYWORDS = re.compile(
    r"viettel\s*post|vn\s*post|vietnam\s*post|bưu điện|bưu cục|\bems\b|"
    r"\bghtk\b|giao hàng tiết kiệm|\bghn\b|giao hàng nhanh|\bj\s*&\s*t\b|"
    r"\bspx\b|shopee\s*express|ninja\s*van|best\s*express",
    re.I,
)
MALL_KEYWORDS = re.compile(
    r"\bmall\b|vincom|aeon|parkson|takashimaya|lotte\s*(department|center|mall)|"
    r"crescent|gigamall|vivocity|estella|diamond\s*plaza|tttm|"
    r"trung tâm thương mại|plaza|shopping\s*cent(er|re)",
    re.I,
)
SUPERMARKET_FROM_DEPT_KEYWORDS = re.compile(
    r"bách hóa|mega\s*market|big\s*c|\bgo!\b|emart|tops\s*market|winmart|"
    r"vinmart|co\.?op|siêu thị|fujimart|brg\s*mart|satramart",
    re.I,
)
NON_WAREHOUSE_NOISE = re.compile(
    r"vườn ốc|quán|nhà hàng|cafe|coffee|khách sạn|hotel|karaoke|massage|"
    r"chùa|đình|nhà thờ|trường|school|bệnh viện|phòng khám|gym|yoga|"
    r"honda|yamaha|toyota|thang máy|hoa lụa|tattoo|tiệm vải|chợ\s",
    re.I,
)
WET_MARKET_PREFIX = re.compile(r"^chợ\b", re.I)
SUPERMARKET_KEEP_KEYWORDS = re.compile(
    r"siêu thị|mart|coop|co\.?op|big\s*c|mega|emart|aeon|tops|bách hóa|market",
    re.I,
)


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
            candidates.append(DEFAULT_FALLBACK_BOUNDARIES)

        chosen: Path | None = None
        for cand in candidates:
            if cand.exists():
                chosen = cand
                break

        if chosen is None:
            raise FileNotFoundError("No province boundary GeoJSON found for regionCode lookup")

        data = json.loads(chosen.read_text(encoding="utf-8"))
        polygons: list[dict[str, Any]] = []

        for feat in data.get("features", []):
            props = feat.get("properties") or {}
            geom = feat.get("geometry") or {}
            gtype = geom.get("type")
            coords = geom.get("coordinates")
            if gtype not in ("Polygon", "MultiPolygon") or not coords:
                continue

            if "code" in props and str(props["code"]).startswith("VN-"):
                code = str(props["code"])
                vi_name = str(props.get("name") or code)
            else:
                raw_name = str(props.get("Name") or "").strip()
                mapped = FREE_GIS_PROVINCE_MAP.get(raw_name)
                if mapped is None:
                    continue
                code, vi_name = mapped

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


def extract_brand(tags: osmium.osm.TagList, name: str) -> str | None:
    raw_brand = (tags.get("brand") or tags.get("operator") or "").strip()
    search_text = f"{raw_brand} {name}".strip()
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

    raw_name = (
        tags.get("name:vi")
        or tags.get("name")
        or tags.get("brand")
        or tags.get("operator")
        or ""
    ).strip()

    if not raw_name or len(raw_name) < 2:
        return None
    if raw_name.lower() in {"abc", "ddf", "yes", "no", "warehouse", "supermarket"}:
        return None

    # 1. Postal & parcel lockers
    if amenity in ("post_office", "parcel_locker"):
        if office == "logistics" and LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics_hub", raw_name
        return "post_office", raw_name

    # 2. Logistics & courier offices
    if office in ("logistics", "courier") or amenity == "courier":
        if POST_OFFICE_BRAND_KEYWORDS.search(raw_name) and not LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "post_office", raw_name
        return "logistics_hub", raw_name

    # 3. Warehouses & distribution hubs
    if building == "warehouse":
        if NON_WAREHOUSE_NOISE.search(raw_name):
            return None
        if SUPERMARKET_FROM_DEPT_KEYWORDS.search(raw_name) and not LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "supermarket", raw_name
        if LOGISTICS_HUB_KEYWORDS.search(raw_name):
            return "logistics_hub", raw_name
        return "warehouse", raw_name

    # 4. Shopping malls
    if shop == "mall":
        return "mall", raw_name

    # 5. Department stores (strictly filter out non-mall/non-supermarket small shops)
    if shop == "department_store":
        if MALL_KEYWORDS.search(raw_name):
            return "mall", raw_name
        if SUPERMARKET_FROM_DEPT_KEYWORDS.search(raw_name):
            return "supermarket", raw_name
        return None

    # 6. Supermarkets (exclude pure traditional wet markets unless supermarket keyword present)
    if shop == "supermarket":
        if WET_MARKET_PREFIX.search(raw_name) and not SUPERMARKET_KEEP_KEYWORDS.search(raw_name):
            return None
        return "supermarket", raw_name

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
        .with_filter(osmium.filter.EntityFilter(osmium.osm.NODE | osmium.osm.WAY))
        .with_filter(
            osmium.filter.TagFilter(
                ("shop", "mall"),
                ("shop", "supermarket"),
                ("shop", "department_store"),
                ("amenity", "post_office"),
                ("amenity", "parcel_locker"),
                ("amenity", "courier"),
                ("office", "logistics"),
                ("office", "courier"),
                ("building", "warehouse"),
            )
        )
    )

    candidates: list[dict[str, Any]] = []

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

        # Quality score for deduplication priority: ways & richly tagged entries win
        richness = (
            (10 if is_way else 0)
            + (5 if brand else 0)
            + (3 if obj.tags.get("addr:street") else 0)
            + (1 if obj.tags.get("addr:district") else 0)
        )

        candidates.append(
            {
                "id": poi_id,
                "name": name,
                "name_key": normalize_name_key(name),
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

    elapsed = time.time() - t0
    size_kb = output_path.stat().st_size / 1024
    cat_counts = Counter(f["properties"]["category"] for f in features)
    prov_counts = Counter(f["properties"]["regionCode"] for f in features)

    print(
        f"Extracted {len(features)} POIs in {elapsed:.2f}s -> {output_path} ({size_kb:.1f} KB)"
    )
    print(f"Categories: {dict(cat_counts)}")
    print(f"Top provinces: {prov_counts.most_common(10)}")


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
