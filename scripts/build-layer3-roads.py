#!/usr/bin/env python3
"""Build Layer 3 official OSM road network for Thành phố Huế (code "46").

Reads the Geofabrik Vietnam OSM PBF extract directly via pyosmium, assigns each
way to one of the 40 post-merger 2025 Huế wards/communes (Nghị quyết 1675) via a
bbox-indexed point-in-polygon check (with vertex fallback and 150 m nearest-ward
border fallback inside the province bbox), classifies highways deterministically
into `arterial | street | alley`, chains contiguous named ways sharing
`(normalizedName, roadClass, wardCode)` across degree-2 junctions, simplifies
with iterative Ramer-Douglas-Peucker, computes geodesic Haversine lengths, and
emits deterministic GeoJSON + DATA_SOURCES.md.

Outputs:
  - /home/hplab/nocow/proj_clones/web/data/layer3/roads_hue_official.geojson
  - /home/hplab/nocow/proj_clones/web/data/layer3/DATA_SOURCES.md
  - /home/hplab/code/uet-tmdt/public/data/roads.geojson
"""

from __future__ import annotations

import hashlib
import json
import math
import os
import re
import shutil
import sys
import time
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import osmium

# ── Paths & constants ───────────────────────────────────────────────────────
REPO_ROOT = Path(__file__).resolve().parent.parent
PBF_PATH = Path("/home/hplab/nocow/proj_clones/web/data/layer3-4/vietnam-261224.osm.pbf")
PBF_SOURCE_URL = "https://download.geofabrik.de/asia/vietnam.html (vietnam-261224.osm.pbf)"
RETRIEVAL_DATE = "2026-12-26"

WARDS_PATH = REPO_ROOT / "public" / "data" / "wards.geojson"
PROVINCE_PATH = REPO_ROOT / "public" / "data" / "province.geojson"

ARCHIVE_DIR = Path("/home/hplab/nocow/proj_clones/web/data/layer3")
ARCHIVE_GEOJSON = ARCHIVE_DIR / "roads_hue_official.geojson"
DATA_SOURCES_MD = ARCHIVE_DIR / "DATA_SOURCES.md"
PUBLIC_GEOJSON = REPO_ROOT / "public" / "data" / "roads.geojson"

PROVINCE_CODE = "46"
PROVINCE_NAME = "Thành phố Huế"
EXPECTED_WARD_COUNT = 40

# Slight margin around official Huế bbox when pre-filtering PBF ways
BBOX_PAD_DEG = 0.015
NEAREST_WARD_MAX_M = 150.0

# Geometry simplification & curation parameters
RDP_EPSILON_DEG = 0.00004  # ~4.4 m at 16.4°N; preserves crisp curves while staying 4–6 MB
COORD_DECIMALS = 5
MIN_UNNAMED_ALLEY_KM = 0.04
MIN_PER_WARD_UNNAMED_ALLEYS = 40  # ensures dense urban wards retain local residential/service alleys
UNNAMED_ALLEY_CAP = 5700  # tunes total to ~9,600 features and ~4.1–4.5 MB
MIN_VALID_HUE_SEGMENTS = 4000

ARTERIAL_HIGHWAYS = frozenset({
    "motorway",
    "motorway_link",
    "trunk",
    "trunk_link",
    "primary",
    "primary_link",
    "secondary",
    "secondary_link",
})
STREET_HIGHWAYS = frozenset({
    "tertiary",
    "tertiary_link",
    "unclassified",
})
ALLOWED_HIGHWAYS = ARTERIAL_HIGHWAYS | STREET_HIGHWAYS | frozenset({
    "residential",
    "living_street",
    "service",
})
EXCLUDED_SERVICE_SUBTYPES = frozenset({
    "parking_aisle",
    "driveway",
    "emergency_access",
})

ALLEY_PREFIX_RE = re.compile(r"^(kiệt|ngõ|hẻm)\b", re.IGNORECASE)
WHITESPACE_RE = re.compile(r"\s+")
FIRST_INT_RE = re.compile(r"^(\d+)")

DEFAULT_LANES = {"arterial": 4, "street": 2, "alley": 1}
DEFAULT_SURFACE = {"arterial": "asphalt", "street": "asphalt", "alley": "concrete"}

SURFACE_MAP = {
    "asphalt": "asphalt",
    "chipseal": "asphalt",
    "tar": "asphalt",
    "bitumen": "asphalt",
    "concrete": "concrete",
    "concrete:plates": "concrete",
    "concrete:lanes": "concrete",
    "cement": "concrete",
    "paved": "paved",
    "paving_stones": "paved",
    "sett": "paved",
    "cobblestone": "paved",
    "brick": "paved",
    "interlock": "paved",
    "metal": "paved",
    "wood": "paved",
    "gravel": "gravel",
    "fine_gravel": "gravel",
    "pebblestone": "gravel",
    "compacted": "gravel",
    "unpaved": "unpaved",
    "dirt": "unpaved",
    "ground": "unpaved",
    "earth": "unpaved",
    "mud": "unpaved",
    "sand": "unpaved",
    "grass": "unpaved",
    "clay": "unpaved",
}

# Equirectangular projection constants at Huế (~16.4°N) for fast border distance check
M_PER_DEG_LAT = 111320.0
M_PER_DEG_LNG = 111320.0 * math.cos(math.radians(16.4))
EARTH_RADIUS_KM = 6371.0088


# ── Text & attribute helpers ────────────────────────────────────────────────
def clean_text(raw: str) -> str:
    if not raw:
        return ""
    s = unicodedata.normalize("NFC", raw)
    return WHITESPACE_RE.sub(" ", s).strip()


def norm_name_key(s: str) -> str:
    return WHITESPACE_RE.sub(" ", unicodedata.normalize("NFC", s).strip()).lower()


def parse_lanes(raw: str) -> int | None:
    if not raw:
        return None
    for part in re.split(r"[;/,\-]", raw.strip()):
        token = part.strip()
        m = FIRST_INT_RE.match(token)
        if m:
            val = int(m.group(1))
            if 1 <= val <= 8:
                return val
    return None


def normalize_surface(raw: str) -> str | None:
    if not raw:
        return None
    for part in raw.lower().split(";"):
        token = part.strip()
        if token in SURFACE_MAP:
            return SURFACE_MAP[token]
    return None


def weighted_choice(entries: list[tuple[Any, float]], default: Any) -> tuple[Any, bool]:
    """Choose most common non-None value weighted by segment length."""
    totals: dict[Any, float] = defaultdict(float)
    for val, weight in entries:
        if val is not None:
            totals[val] += weight
    if not totals:
        return default, False
    best = max(totals.items(), key=lambda kv: (kv[1], str(kv[0])))[0]
    return best, True


# ── Spatial helpers ─────────────────────────────────────────────────────────
def point_in_ring(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i]
        xj, yj = ring[j]
        if ((yi > y) != (yj > y)) and (
            x < (xj - xi) * (y - yi) / ((yj - yi) or 1e-18) + xi
        ):
            inside = not inside
        j = i
    return inside


def point_in_polygon(x: float, y: float, poly: list[list[list[float]]]) -> bool:
    if not point_in_ring(x, y, poly[0]):
        return False
    for hole in poly[1:]:
        if point_in_ring(x, y, hole):
            return False
    return True


def dist_pt_to_seg_m(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> float:
    dx = (bx - ax) * M_PER_DEG_LNG
    dy = (by - ay) * M_PER_DEG_LAT
    qx = (px - ax) * M_PER_DEG_LNG
    qy = (py - ay) * M_PER_DEG_LAT
    denom = dx * dx + dy * dy
    if denom == 0.0:
        return math.hypot(qx, qy)
    t = (qx * dx + qy * dy) / denom
    if t < 0.0:
        t = 0.0
    elif t > 1.0:
        t = 1.0
    return math.hypot(qx - t * dx, qy - t * dy)


class WardSpatialIndex:
    """Bbox-indexed point-in-polygon + nearest-border lookup for Huế wards."""

    def __init__(self, wards_geojson_path: Path) -> None:
        fc = json.loads(wards_geojson_path.read_text(encoding="utf-8"))
        self.wards: list[dict[str, Any]] = []
        for feat in fc["features"]:
            props = feat["properties"]
            geom = feat["geometry"]
            polys = (
                geom["coordinates"]
                if geom["type"] == "MultiPolygon"
                else [geom["coordinates"]]
            )
            poly_bboxes = []
            for poly in polys:
                xs = [pt[0] for pt in poly[0]]
                ys = [pt[1] for pt in poly[0]]
                poly_bboxes.append((min(xs), min(ys), max(xs), max(ys)))
            self.wards.append({
                "code": str(props["code"]),
                "name": clean_text(props["name"]),
                "bbox": tuple(float(v) for v in props["bbox"]),
                "polys": polys,
                "poly_bboxes": poly_bboxes,
            })
        self.wards.sort(key=lambda w: w["code"])
        if len(self.wards) != EXPECTED_WARD_COUNT:
            raise ValueError(
                f"Expected {EXPECTED_WARD_COUNT} wards, got {len(self.wards)}"
            )

    def find_pip(self, x: float, y: float) -> dict[str, Any] | None:
        for w in self.wards:
            b0, b1, b2, b3 = w["bbox"]
            if b0 <= x <= b2 and b1 <= y <= b3:
                for poly, pb in zip(w["polys"], w["poly_bboxes"]):
                    if pb[0] <= x <= pb[2] and pb[1] <= y <= pb[3]:
                        if point_in_polygon(x, y, poly):
                            return w
        return None

    def find_nearest_within(
        self, x: float, y: float, max_m: float = NEAREST_WARD_MAX_M
    ) -> dict[str, Any] | None:
        dlat = max_m / M_PER_DEG_LAT
        dlng = max_m / M_PER_DEG_LNG
        best_w: dict[str, Any] | None = None
        best_d = max_m
        for w in self.wards:
            b0, b1, b2, b3 = w["bbox"]
            if not (b0 - dlng <= x <= b2 + dlng and b1 - dlat <= y <= b3 + dlat):
                continue
            for poly, pb in zip(w["polys"], w["poly_bboxes"]):
                if not (pb[0] - dlng <= x <= pb[2] + dlng and pb[1] - dlat <= y <= pb[3] + dlat):
                    continue
                ring = poly[0]
                for i in range(len(ring) - 1):
                    d = dist_pt_to_seg_m(
                        x, y, ring[i][0], ring[i][1], ring[i + 1][0], ring[i + 1][1]
                    )
                    if d < best_d:
                        best_d = d
                        best_w = w
        return best_w


def haversine_km(coords: list[list[float]] | list[tuple[float, float]]) -> float:
    total = 0.0
    for i in range(len(coords) - 1):
        lon1 = math.radians(coords[i][0])
        lat1 = math.radians(coords[i][1])
        lon2 = math.radians(coords[i + 1][0])
        lat2 = math.radians(coords[i + 1][1])
        dlon = lon2 - lon1
        dlat = lat2 - lat1
        a = (
            math.sin(dlat * 0.5) ** 2
            + math.cos(lat1) * math.cos(lat2) * math.sin(dlon * 0.5) ** 2
        )
        total += 2.0 * EARTH_RADIUS_KM * math.asin(min(1.0, math.sqrt(a)))
    return total


def rdp_simplify(
    points: list[tuple[float, float]] | list[list[float]], epsilon: float
) -> list[list[float]]:
    """Iterative Ramer-Douglas-Peucker simplification keeping >= 2 points."""
    n = len(points)
    if n <= 2:
        return [[points[0][0], points[0][1]], [points[-1][0], points[-1][1]]]
    eps2 = epsilon * epsilon
    keep = [False] * n
    keep[0] = True
    keep[-1] = True
    stack = [(0, n - 1)]
    while stack:
        start, end = stack.pop()
        if end - start <= 1:
            continue
        ax, ay = points[start][0], points[start][1]
        bx, by = points[end][0], points[end][1]
        dx = bx - ax
        dy = by - ay
        denom = dx * dx + dy * dy
        max_d2 = -1.0
        idx = start
        for i in range(start + 1, end):
            px, py = points[i][0], points[i][1]
            if denom == 0.0:
                d2 = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = ((px - ax) * dx + (py - ay) * dy) / denom
                if t < 0.0:
                    t = 0.0
                elif t > 1.0:
                    t = 1.0
                cx = ax + t * dx
                cy = ay + t * dy
                d2 = (px - cx) ** 2 + (py - cy) ** 2
            if d2 > max_d2:
                max_d2 = d2
                idx = i
        if max_d2 > eps2:
            keep[idx] = True
            stack.append((start, idx))
            stack.append((idx, end))
    out = [[points[i][0], points[i][1]] for i in range(n) if keep[i]]
    if len(out) < 2:
        return [[points[0][0], points[0][1]], [points[-1][0], points[-1][1]]]
    return out


def finalize_coords(
    raw_coords: list[tuple[float, float]] | list[list[float]],
) -> list[list[float]] | None:
    """Simplify with RDP, round to 5 decimals, drop consecutive duplicates."""
    simplified = rdp_simplify(raw_coords, RDP_EPSILON_DEG)
    rounded = [[round(p[0], COORD_DECIMALS), round(p[1], COORD_DECIMALS)] for p in simplified]
    deduped = [rounded[0]]
    for pt in rounded[1:]:
        if pt != deduped[-1]:
            deduped.append(pt)
    if len(deduped) < 2:
        # Preserve distinct rounded endpoints if available
        p0 = [round(raw_coords[0][0], COORD_DECIMALS), round(raw_coords[0][1], COORD_DECIMALS)]
        p1 = [round(raw_coords[-1][0], COORD_DECIMALS), round(raw_coords[-1][1], COORD_DECIMALS)]
        if p0 != p1:
            return [p0, p1]
        return None
    return deduped


def chain_named_segments(segs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Safely chain contiguous ways sharing exact 6-decimal endpoints at degree-2 nodes."""
    if len(segs) <= 1:
        return [
            {
                "coords": s["coords"],
                "members": [s],
                "min_osm_id": s["osm_id"],
            }
            for s in segs
        ]

    segs_sorted = sorted(segs, key=lambda s: s["osm_id"])
    adj: dict[tuple[float, float], list[tuple[int, tuple[float, float]]]] = defaultdict(list)
    endpoints: list[tuple[tuple[float, float], tuple[float, float]]] = []
    for i, s in enumerate(segs_sorted):
        c = s["coords"]
        p0 = (round(c[0][0], 6), round(c[0][1], 6))
        p1 = (round(c[-1][0], 6), round(c[-1][1], 6))
        endpoints.append((p0, p1))
        adj[p0].append((i, p1))
        if p1 != p0:
            adj[p1].append((i, p0))

    visited = [False] * len(segs_sorted)
    chains: list[dict[str, Any]] = []

    def trace(start_idx: int, from_node: tuple[float, float]) -> dict[str, Any]:
        visited[start_idx] = True
        member_indices = [start_idx]
        c = segs_sorted[start_idx]["coords"]
        p0, p1 = endpoints[start_idx]
        if from_node == p0:
            pts = list(c)
            cur = p1
        else:
            pts = list(reversed(c))
            cur = p0
        # Only traverse unambiguously through degree-2 nodes (no T-junction guessing)
        while cur != from_node and len(adj[cur]) == 2:
            nxt = None
            for ni, other in adj[cur]:
                if not visited[ni]:
                    nxt = (ni, other)
                    break
            if nxt is None:
                break
            ni, other = nxt
            visited[ni] = True
            member_indices.append(ni)
            nc = segs_sorted[ni]["coords"]
            np0, _ = endpoints[ni]
            if cur == np0:
                pts.extend(nc[1:])
            else:
                pts.extend(list(reversed(nc))[1:])
            cur = other
        members = [segs_sorted[idx] for idx in member_indices]
        return {
            "coords": pts,
            "members": members,
            "min_osm_id": min(m["osm_id"] for m in members),
        }

    # Pass 1: start from all non-degree-2 nodes (dead ends & junctions)
    for node in sorted(adj.keys()):
        if len(adj[node]) != 2:
            for si, _ in sorted(adj[node]):
                if not visited[si]:
                    chains.append(trace(si, node))

    # Pass 2: remaining pure cycles (all nodes degree 2)
    for si in range(len(segs_sorted)):
        if not visited[si]:
            chains.append(trace(si, endpoints[si][0]))

    return chains


# ── Main pipeline ───────────────────────────────────────────────────────────
def build_feature_from_members(
    coords_raw: list[tuple[float, float]],
    road_class: str,
    ward_code: str,
    ward_name: str,
    members: list[dict[str, Any]],
    fallback_name: str | None = None,
) -> dict[str, Any] | None:
    coords = finalize_coords(coords_raw)
    if coords is None:
        return None
    length_km = max(0.01, round(haversine_km(coords), 3))
    min_osm_id = min(m["osm_id"] for m in members)

    if fallback_name is not None:
        display_name = fallback_name
    else:
        name_val, _ = weighted_choice(
            [(m["display"], m["len_km"]) for m in members], members[0]["display"]
        )
        display_name = clean_text(str(name_val))

    lanes_val, has_lanes = weighted_choice(
        [(m["lanes"], m["len_km"]) for m in members], DEFAULT_LANES[road_class]
    )
    surface_val, has_surface = weighted_choice(
        [(m["surface"], m["len_km"]) for m in members], DEFAULT_SURFACE[road_class]
    )

    return {
        "type": "Feature",
        "geometry": {
            "type": "LineString",
            "coordinates": coords,
        },
        "properties": {
            "id": f"road-{PROVINCE_CODE}-osm-{min_osm_id}",
            "name": display_name,
            "roadClass": road_class,
            "wardCode": ward_code,
            "wardName": ward_name,
            "lengthKm": length_km,
            "lanes": int(lanes_val),
            "surface": str(surface_val),
            "dataSource": "official",
        },
        "_meta": {
            "has_osm_lanes": has_lanes,
            "has_osm_surface": has_surface,
            "merged_count": len(members),
            "is_named": fallback_name is None,
        },
    }


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def main() -> int:
    t0 = time.time()
    if not PBF_PATH.exists():
        print(f"ERROR: Missing OSM PBF: {PBF_PATH}", file=sys.stderr)
        return 1

    prov_fc = json.loads(PROVINCE_PATH.read_text(encoding="utf-8"))
    p_min_x, p_min_y, p_max_x, p_max_y = (
        float(v) for v in prov_fc["features"][0]["properties"]["bbox"]
    )
    scan_min_x = p_min_x - BBOX_PAD_DEG
    scan_min_y = p_min_y - BBOX_PAD_DEG
    scan_max_x = p_max_x + BBOX_PAD_DEG
    scan_max_y = p_max_y + BBOX_PAD_DEG

    ward_index = WardSpatialIndex(WARDS_PATH)

    # Counters for DATA_SOURCES.md stage accounting
    total_vn_highway_ways = 0
    invalid_geom_ways = 0
    in_scan_bbox_ways = 0
    excluded_hw_counts: Counter[str] = Counter()
    excluded_service_count = 0
    assign_stats: Counter[str] = Counter()
    hue_raw_by_class: Counter[str] = Counter()
    hue_raw_by_hw: Counter[str] = Counter()

    grouped_named: dict[tuple[str, str, str], list[dict[str, Any]]] = defaultdict(list)
    unnamed_core: list[dict[str, Any]] = []
    unnamed_alley_candidates: list[dict[str, Any]] = []
    dropped_short_unnamed_alleys = 0

    print(f"Scanning {PBF_PATH} ...")
    fp = (
        osmium.FileProcessor(str(PBF_PATH))
        .with_locations("flex_mem")
        .with_filter(osmium.filter.EntityFilter(osmium.osm.WAY))
        .with_filter(osmium.filter.KeyFilter("highway"))
    )

    for w in fp:
        total_vn_highway_ways += 1
        nodes = w.nodes
        n_nodes = len(nodes)
        if n_nodes < 2:
            invalid_geom_ways += 1
            continue
        n0 = nodes[0]
        n1 = nodes[-1]
        nm = nodes[n_nodes // 2]
        if not (n0.location.valid() and n1.location.valid() and nm.location.valid()):
            invalid_geom_ways += 1
            continue
        if not (
            (scan_min_x <= n0.lon <= scan_max_x and scan_min_y <= n0.lat <= scan_max_y)
            or (scan_min_x <= n1.lon <= scan_max_x and scan_min_y <= n1.lat <= scan_max_y)
            or (scan_min_x <= nm.lon <= scan_max_x and scan_min_y <= nm.lat <= scan_max_y)
        ):
            continue

        in_scan_bbox_ways += 1
        hw = w.tags.get("highway", "")
        if hw not in ALLOWED_HIGHWAYS:
            excluded_hw_counts[hw] += 1
            continue
        if hw == "service":
            svc = w.tags.get("service", "").strip().lower()
            if svc in EXCLUDED_SERVICE_SUBTYPES:
                excluded_service_count += 1
                continue

        coords: list[tuple[float, float]] = []
        ok = True
        for n in nodes:
            if not n.location.valid():
                ok = False
                break
            coords.append((round(n.lon, 6), round(n.lat, 6)))
        if not ok or len(coords) < 2:
            invalid_geom_ways += 1
            continue

        # Ward assignment via midpoint PiP -> vertex PiP -> 150m nearest ward inside province bbox
        mid = coords[len(coords) // 2]
        ward = ward_index.find_pip(mid[0], mid[1])
        if ward is not None:
            assign_stats["midpoint_pip"] += 1
        else:
            for pt in [coords[0], coords[-1]] + coords[1:-1]:
                ward = ward_index.find_pip(pt[0], pt[1])
                if ward is not None:
                    assign_stats["vertex_pip"] += 1
                    break
        if ward is None and (
            p_min_x - 0.005 <= mid[0] <= p_max_x + 0.005
            and p_min_y - 0.005 <= mid[1] <= p_max_y + 0.005
        ):
            ward = ward_index.find_nearest_within(mid[0], mid[1], NEAREST_WARD_MAX_M)
            if ward is not None:
                assign_stats["nearest_150m"] += 1

        if ward is None:
            assign_stats["dropped_outside_hue"] += 1
            continue

        raw_name = clean_text(w.tags.get("name", ""))
        raw_ref = clean_text(w.tags.get("ref", ""))
        lanes = parse_lanes(w.tags.get("lanes", ""))
        surface = normalize_surface(w.tags.get("surface", ""))
        len_km = haversine_km(coords)

        if hw in ARTERIAL_HIGHWAYS:
            road_class = "arterial"
            label = raw_name or raw_ref
            is_named = bool(label)
            display = label or f"Tuyến trục chính ({ward['name']})"
        elif hw in STREET_HIGHWAYS:
            road_class = "street"
            label = raw_name or raw_ref
            is_named = bool(label)
            if hw == "tertiary_link":
                display = label or f"Đường nhánh ({ward['name']})"
            elif hw == "tertiary":
                display = label or f"Đường liên khu vực ({ward['name']})"
            else:
                display = label or f"Đường liên xã ({ward['name']})"
        elif hw == "residential":
            if raw_name:
                is_named = True
                display = raw_name
                road_class = "alley" if ALLEY_PREFIX_RE.match(raw_name) else "street"
            else:
                is_named = False
                road_class = "alley"
                display = f"Đường dân cư ({ward['name']})"
        elif hw == "living_street":
            road_class = "alley"
            label = raw_name or raw_ref
            is_named = bool(label)
            display = label or f"Đường dân sinh ({ward['name']})"
        elif hw == "service":
            road_class = "alley"
            label = raw_name or raw_ref
            is_named = bool(label)
            display = label or f"Đường nội bộ ({ward['name']})"
        else:
            continue

        hue_raw_by_class[road_class] += 1
        hue_raw_by_hw[hw] += 1

        seg = {
            "osm_id": int(w.id),
            "hw": hw,
            "coords": coords,
            "display": display,
            "road_class": road_class,
            "ward_code": ward["code"],
            "ward_name": ward["name"],
            "lanes": lanes,
            "surface": surface,
            "len_km": len_km,
        }

        if is_named:
            key = (norm_name_key(display), road_class, ward["code"])
            grouped_named[key].append(seg)
        elif road_class in ("arterial", "street") or hw == "living_street":
            unnamed_core.append(seg)
        else:
            # Unnamed residential or non-driveway service way -> length gate & deterministic curation
            if len_km >= MIN_UNNAMED_ALLEY_KM:
                unnamed_alley_candidates.append(seg)
            else:
                dropped_short_unnamed_alleys += 1

    total_valid_hue = sum(hue_raw_by_class.values())
    print(f"Scan complete in {time.time() - t0:.2f}s | valid Huế ways: {total_valid_hue}")
    if total_valid_hue < MIN_VALID_HUE_SEGMENTS:
        print(
            f"BLOCKED: PBF yielded only {total_valid_hue} valid Huế segments (< {MIN_VALID_HUE_SEGMENTS})",
            file=sys.stderr,
        )
        return 2

    # ── Chain named segments sharing (normalizedName, roadClass, wardCode) ──
    features_with_meta: list[dict[str, Any]] = []
    named_way_count_before_chain = 0
    named_chain_count_after = 0
    dropped_degenerate = 0

    for key in sorted(grouped_named.keys()):
        segs = grouped_named[key]
        named_way_count_before_chain += len(segs)
        ward_code = segs[0]["ward_code"]
        ward_name = segs[0]["ward_name"]
        road_class = segs[0]["road_class"]
        chains = chain_named_segments(segs)
        named_chain_count_after += len(chains)
        for ch in chains:
            feat = build_feature_from_members(
                ch["coords"], road_class, ward_code, ward_name, ch["members"]
            )
            if feat is None:
                dropped_degenerate += 1
            else:
                features_with_meta.append(feat)

    # ── Add unnamed core ways (arterial, street, living_street) ─────────────
    for seg in sorted(unnamed_core, key=lambda s: s["osm_id"]):
        feat = build_feature_from_members(
            seg["coords"],
            seg["road_class"],
            seg["ward_code"],
            seg["ward_name"],
            [seg],
            fallback_name=seg["display"],
        )
        if feat is None:
            dropped_degenerate += 1
        else:
            features_with_meta.append(feat)

    # ── Curate unnamed residential & non-driveway service alleys ────────────
    # Deterministic two-stage selection:
    # 1) Keep up to MIN_PER_WARD_UNNAMED_ALLEYS longest ways (>= 0.04 km) per ward so dense
    #    downtown wards retain representative local alleys for 3-ring spatial scoring.
    # 2) Fill remaining budget up to UNNAMED_ALLEY_CAP by longest way globally.
    unnamed_by_ward: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for seg in unnamed_alley_candidates:
        unnamed_by_ward[seg["ward_code"]].append(seg)

    selected_unnamed: list[dict[str, Any]] = []
    remaining_unnamed: list[dict[str, Any]] = []
    for wcode in sorted(unnamed_by_ward.keys()):
        wlist = sorted(
            unnamed_by_ward[wcode],
            key=lambda s: (-s["len_km"], s["hw"], s["osm_id"]),
        )
        selected_unnamed.extend(wlist[:MIN_PER_WARD_UNNAMED_ALLEYS])
        remaining_unnamed.extend(wlist[MIN_PER_WARD_UNNAMED_ALLEYS:])

    remaining_unnamed.sort(
        key=lambda s: (-s["len_km"], s["ward_code"], s["hw"], s["osm_id"])
    )
    slots_left = max(0, UNNAMED_ALLEY_CAP - len(selected_unnamed))
    selected_unnamed.extend(remaining_unnamed[:slots_left])
    curated_out_unnamed = max(0, len(unnamed_alley_candidates) - len(selected_unnamed))
    curated_min_len_km = min((s["len_km"] for s in selected_unnamed), default=0.0)
    curated_global_min_len_km = min(
        (s["len_km"] for s in remaining_unnamed[:slots_left]), default=curated_min_len_km
    )

    for seg in selected_unnamed:
        feat = build_feature_from_members(
            seg["coords"],
            "alley",
            seg["ward_code"],
            seg["ward_name"],
            [seg],
            fallback_name=seg["display"],
        )
        if feat is None:
            dropped_degenerate += 1
        else:
            features_with_meta.append(feat)

    # ── Collect metadata stats & strip internal _meta ───────────────────────
    osm_lanes_count = sum(1 for f in features_with_meta if f["_meta"]["has_osm_lanes"])
    osm_surface_count = sum(1 for f in features_with_meta if f["_meta"]["has_osm_surface"])
    named_features_count = sum(1 for f in features_with_meta if f["_meta"]["is_named"])

    features = [
        {
            "type": f["type"],
            "geometry": f["geometry"],
            "properties": f["properties"],
        }
        for f in features_with_meta
    ]

    # Deterministic final sort by (roadClass, wardCode, name, id)
    features.sort(
        key=lambda f: (
            f["properties"]["roadClass"],
            f["properties"]["wardCode"],
            f["properties"]["name"],
            f["properties"]["id"],
        )
    )

    # ── Strict integrity assertions ─────────────────────────────────────────
    seen_ids: set[str] = set()
    valid_ward_codes = {w["code"] for w in ward_index.wards}
    class_counts: Counter[str] = Counter()
    class_length_km: defaultdict[str, float] = defaultdict(float)
    ward_counts: Counter[str] = Counter()
    surface_counts: Counter[str] = Counter()
    total_vertices = 0

    for feat in features:
        assert feat["geometry"]["type"] == "LineString"
        coords = feat["geometry"]["coordinates"]
        assert len(coords) >= 2
        total_vertices += len(coords)
        for lng, lat in coords:
            assert math.isfinite(lng) and math.isfinite(lat)
        p = feat["properties"]
        assert p["id"] not in seen_ids, f"Duplicate id: {p['id']}"
        seen_ids.add(p["id"])
        assert p["id"].startswith("road-46-osm-")
        assert p["roadClass"] in ("arterial", "street", "alley")
        assert p["wardCode"] in valid_ward_codes
        assert p["lengthKm"] >= 0.01
        assert 1 <= p["lanes"] <= 8
        assert p["surface"] in ("asphalt", "concrete", "paved", "gravel", "unpaved")
        assert p["dataSource"] == "official"
        assert "\ufffd" not in p["name"] and "\ufffd" not in p["wardName"]
        assert p["name"] == unicodedata.normalize("NFC", p["name"])
        assert len(p["name"]) > 0
        class_counts[p["roadClass"]] += 1
        class_length_km[p["roadClass"]] += p["lengthKm"]
        ward_counts[p["wardCode"]] += 1
        surface_counts[p["surface"]] += 1

    assert set(class_counts.keys()) == {"arterial", "street", "alley"}
    assert len(ward_counts) == EXPECTED_WARD_COUNT, (
        f"Expected {EXPECTED_WARD_COUNT}/40 wards covered, got {len(ward_counts)}"
    )

    fc = {
        "type": "FeatureCollection",
        "features": features,
    }
    payload = json.dumps(fc, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    assert b"\xef\xbf\xbd" not in payload, "Found U+FFFD replacement character in output!"

    size_bytes = len(payload)
    size_mb_dec = size_bytes / 1_000_000
    size_mib = size_bytes / (1024 * 1024)

    ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    ARCHIVE_GEOJSON.write_bytes(payload)
    shutil.copyfile(ARCHIVE_GEOJSON, PUBLIC_GEOJSON)

    sha256_hex = sha256_file(ARCHIVE_GEOJSON)
    total_len_km = sum(class_length_km.values())
    avg_verts = total_vertices / len(features)
    min_ward_n = min(ward_counts.values())
    max_ward_n = max(ward_counts.values())

    # ── Write DATA_SOURCES.md ───────────────────────────────────────────────
    excl_hw_rows = "\n".join(
        f"| `{hw}` | {cnt:,} |" for hw, cnt in sorted(excluded_hw_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    )
    surface_rows = "\n".join(
        f"| `{surf}` | {cnt:,} | {cnt * 100.0 / len(features):.1f}% |"
        for surf, cnt in sorted(surface_counts.items(), key=lambda kv: (-kv[1], kv[0]))
    )
    md = f"""# Layer 3 Official Road Network Dataset — Thành phố Huế (Code `"46"`)

- **Retrieval / Build Date:** {RETRIEVAL_DATE}
- **Source File:** `{PBF_PATH}`
- **Source Portal:** {PBF_SOURCE_URL}
- **Province:** {PROVINCE_NAME} (`code: "{PROVINCE_CODE}"`, {EXPECTED_WARD_COUNT} post-merger 2025 wards/communes per Nghị quyết 1675/NQ-UBTVQH15)
- **Data Provenance:** `dataSource: "official"` (100% OpenStreetMap highway ways; zero mock segments)
- **Build Script:** `scripts/build-layer3-roads.py`
- **Archive Output:** `roads_hue_official.geojson` (copied byte-for-byte to `public/data/roads.geojson`)

## Output Metrics
- **Total Features:** {len(features):,}
- **Total Road Length:** {total_len_km:,.2f} km
- **Ward Coverage:** {len(ward_counts)}/{EXPECTED_WARD_COUNT} wards/communes (min {min_ward_n}, max {max_ward_n} features per ward)
- **File Size:** {size_bytes:,} bytes ({size_mb_dec:.2f} MB decimal / {size_mib:.2f} MiB)
- **SHA-256:** `{sha256_hex}`
- **Average Vertices per LineString:** {avg_verts:.1f} (RDP epsilon `{RDP_EPSILON_DEG}°` ≈ 4.4 m, rounded to {COORD_DECIMALS} decimals)
- **Named / Ref Features:** {named_features_count:,} ({named_features_count * 100.0 / len(features):.1f}%)
- **Explicit OSM `lanes` Tag:** {osm_lanes_count:,} ({osm_lanes_count * 100.0 / len(features):.1f}%)
- **Explicit OSM `surface` Tag:** {osm_surface_count:,} ({osm_surface_count * 100.0 / len(features):.1f}%)

## Class Breakdown
| `roadClass` | Features | Share | Total Length (km) |
| :--- | ---: | ---: | ---: |
| `arterial` | {class_counts['arterial']:,} | {class_counts['arterial'] * 100.0 / len(features):.1f}% | {class_length_km['arterial']:,.2f} |
| `street` | {class_counts['street']:,} | {class_counts['street'] * 100.0 / len(features):.1f}% | {class_length_km['street']:,.2f} |
| `alley` | {class_counts['alley']:,} | {class_counts['alley'] * 100.0 / len(features):.1f}% | {class_length_km['alley']:,.2f} |
| **Total** | **{len(features):,}** | **100.0%** | **{total_len_km:,.2f}** |

## Surface Distribution (Normalized)
| `surface` | Features | Share |
| :--- | ---: | ---: |
{surface_rows}

## Pipeline Stage Accounting
| Stage | Count |
| :--- | ---: |
| Vietnam OSM ways with `highway` tag scanned | {total_vn_highway_ways:,} |
| Ways inside padded Huế scan bbox (`±{BBOX_PAD_DEG}°`) | {in_scan_bbox_ways:,} |
| Invalid/missing node geometry skipped | {invalid_geom_ways:,} |
| Excluded non-road `highway` values | {sum(excluded_hw_counts.values()):,} |
| Excluded `service` subtypes (`parking_aisle`, `driveway`, `emergency_access`) | {excluded_service_count:,} |
| Dropped outside Huế (after PiP & {NEAREST_WARD_MAX_M:.0f} m border check) | {assign_stats['dropped_outside_hue']:,} |
| Assigned via midpoint PiP | {assign_stats['midpoint_pip']:,} |
| Assigned via vertex fallback PiP | {assign_stats['vertex_pip']:,} |
| Assigned via nearest ward within {NEAREST_WARD_MAX_M:.0f} m (inside province bbox) | {assign_stats['nearest_150m']:,} |
| Valid raw Huế OSM road ways | {total_valid_hue:,} |
| — Raw `arterial` ways (100% retained) | {hue_raw_by_class['arterial']:,} |
| — Raw `street` ways (100% retained) | {hue_raw_by_class['street']:,} |
| — Raw `alley` ways | {hue_raw_by_class['alley']:,} |
| Named/ref ways before degree-2 endpoint chaining | {named_way_count_before_chain:,} |
| Named/ref continuous LineStrings after chaining | {named_chain_count_after:,} |
| Unnamed core ways retained (`arterial`, `street`, `living_street`) | {len(unnamed_core):,} |
| Unnamed `residential`/`service` alleys `< {MIN_UNNAMED_ALLEY_KM:.2f} km` dropped | {dropped_short_unnamed_alleys:,} |
| Unnamed `residential`/`service` alley candidates `>= {MIN_UNNAMED_ALLEY_KM:.2f} km` | {len(unnamed_alley_candidates):,} |
| Unnamed alleys curated out (deterministic cap `{UNNAMED_ALLEY_CAP:,}`) | {curated_out_unnamed:,} |
| Unnamed alleys retained (up to {MIN_PER_WARD_UNNAMED_ALLEYS}/ward + global longest; global cutoff `{curated_global_min_len_km:.3f} km`, per-ward min `{curated_min_len_km:.3f} km`) | {len(selected_unnamed):,} |
| Degenerate geometries dropped after simplification | {dropped_degenerate:,} |
| **Final Official Features (`roads_hue_official.geojson`)** | **{len(features):,}** |

## Excluded `highway` Tag Breakdown (in scan bbox)
| OSM `highway` Tag | Ways Excluded |
| :--- | ---: |
{excl_hw_rows}

## Classification & Hygiene Rules
- **`arterial`:** `motorway`, `motorway_link`, `trunk`, `trunk_link`, `primary`, `primary_link`, `secondary`, `secondary_link` (100% retained; name = `name`, else `ref`, else `Tuyến trục chính (<wardName>)`).
- **`street`:** `tertiary`, `tertiary_link`, `unclassified`, and named `residential` (except names matching `^(kiệt|ngõ|hẻm)\\b` case-insensitive, reclassified to `alley`).
- **`alley`:** `living_street`, named non-driveway `service`, named `residential` matching `^(kiệt|ngõ|hẻm)\\b`, plus curated unnamed `residential` and non-driveway `service` (`>= {MIN_UNNAMED_ALLEY_KM:.2f} km`).
- **Endpoint Chaining:** Named/ref ways sharing `(normalizedName, roadClass, wardCode)` are chained only across degree-2 nodes at exact 6-decimal endpoints to eliminate OSM fragmentation without arbitrarily merging T-junction branches.
- **Attribute Fallbacks:** `lanes` (`arterial: 4, street: 2, alley: 1`) and `surface` (`arterial: "asphalt", street: "asphalt", alley: "concrete"`) are used only when the OSM way lacks an explicit valid tag; when chaining, explicit OSM tags are selected by length-weighted mode.
- **ID Stability:** `id` is `"road-46-osm-<min_osm_way_id>"`, giving 100% uniqueness and direct traceability to OpenStreetMap way IDs.
- **Determinism:** Features are sorted by `(roadClass, wardCode, name, id)`. Unicode NFC normalization is enforced with zero `U+FFFD` replacement characters.
"""
    DATA_SOURCES_MD.write_text(md, encoding="utf-8")

    print(
        f"DONE in {time.time() - t0:.2f}s | features={len(features)} | "
        f"classes={dict(class_counts)} | wards={len(ward_counts)}/40 | "
        f"size={size_mb_dec:.2f} MB ({size_mib:.2f} MiB) | sha256={sha256_hex}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
