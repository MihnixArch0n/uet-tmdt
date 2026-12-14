#!/usr/bin/env python3
"""
Builds post-01/07/2025 35-record Layer 2 (demographics.json) and Layer 3 (ecommerce.json)
datasets from official GSO 2025 Excel tables, VECOM EBI 2026 report PDF, and
population-weighted 63->34 legacy baseline aggregation via `git show dev:...`.
"""

from __future__ import annotations

import json
import math
import re
import subprocess
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
DATA_ROOT = Path("/home/hplab/nocow/proj_clones/web/data")
GSO_FILES = {
    "area_pop": DATA_ROOT / "gso" / "1" / "PL.V02.01.xlsx",
    "gender_urban": DATA_ROOT / "gso" / "2" / "PL.V02.02-04.xlsx",
    "income": DATA_ROOT / "gso" / "3" / "PL.V14.11.xlsx",
    "retail": DATA_ROOT / "gso" / "4" / "PL.V08.01.xlsx",
}
EBI_PDF_PATH = DATA_ROOT / "Báo cáo EBI 2026 v2.8 Final.pdf"
PROVINCES_GEOJSON_PATH = REPO_ROOT / "public" / "data" / "boundaries" / "provinces.geojson"
MAPPING_PATH = REPO_ROOT / "public" / "data" / "boundaries" / "mapping_63_to_34.json"
OUT_DEMOGRAPHICS = REPO_ROOT / "public" / "data" / "demographics.json"
OUT_ECOMMERCE = REPO_ROOT / "public" / "data" / "ecommerce.json"

NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"

DEMO_SOURCE_LABEL = (
    "Cục Thống kê / GSO (Niên giám 2025); cơ cấu nhóm tuổi quy đổi 63→34 theo tỷ trọng dân số"
)
ECOM_SOURCE_LABEL = (
    "VECOM EBI 2026 & Cục Thống kê (GSO 2025); đơn hàng/AOV/ngành hàng quy đổi 63→34"
)


def normalize_vi(text: str) -> str:
    nfd = unicodedata.normalize("NFD", str(text or ""))
    stripped = "".join(ch for ch in nfd if unicodedata.category(ch) != "Mn")
    stripped = stripped.replace("đ", "d").replace("Đ", "d").lower()
    return re.sub(r"[^a-z0-9]+", " ", stripped).strip()


def strip_province_prefix(name: str) -> str:
    cleaned = re.sub(r"^(Thành phố|Tỉnh|TP\.?|Tp\.?)\s+", "", name.strip(), flags=re.I)
    return cleaned.strip()


def col_letters_to_idx(col_ref: str) -> int:
    letters = "".join(ch for ch in col_ref if ch.isalpha())
    idx = 0
    for ch in letters:
        idx = idx * 26 + (ord(ch.upper()) - ord("A") + 1)
    return idx - 1


def read_xlsx_rows(xlsx_path: Path) -> list[list[str | None]]:
    if not xlsx_path.exists():
        raise FileNotFoundError(f"GSO Excel file not found: {xlsx_path}")

    with zipfile.ZipFile(xlsx_path, "r") as zf:
        shared_strings: list[str] = []
        if "xl/sharedStrings.xml" in zf.namelist():
            ss_root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
            for si in ss_root.findall(f"{{{NS_MAIN}}}si"):
                parts = [t.text or "" for t in si.iter(f"{{{NS_MAIN}}}t")]
                shared_strings.append("".join(parts))

        wb_root = ET.fromstring(zf.read("xl/workbook.xml"))
        rels_root = ET.fromstring(zf.read("xl/_rels/workbook.xml.rels"))
        rid_to_target = {
            el.attrib["Id"]: el.attrib["Target"]
            for el in rels_root
            if "Id" in el.attrib and "Target" in el.attrib
        }

        first_sheet = wb_root.find(f".//{{{NS_MAIN}}}sheet")
        if first_sheet is None:
            raise ValueError(f"No worksheet found in {xlsx_path}")
        rid = first_sheet.attrib.get(f"{{{NS_REL}}}id")
        if not rid or rid not in rid_to_target:
            raise ValueError(f"Missing worksheet relationship {rid} in {xlsx_path}")

        target = rid_to_target[rid].lstrip("/")
        if not target.startswith("xl/"):
            target = "xl/" + target
        if target not in zf.namelist():
            raise FileNotFoundError(f"Resolved worksheet XML '{target}' missing in {xlsx_path}")

        sheet_root = ET.fromstring(zf.read(target))
        rows_out: list[list[str | None]] = []
        for row_el in sheet_root.findall(f".//{{{NS_MAIN}}}row"):
            cells: dict[int, str | None] = {}
            max_col = -1
            for c_el in row_el.findall(f"{{{NS_MAIN}}}c"):
                ref = c_el.attrib.get("r", "")
                col_idx = col_letters_to_idx(ref) if ref else (max_col + 1)
                max_col = max(max_col, col_idx)
                cell_type = c_el.attrib.get("t")
                v_el = c_el.find(f"{{{NS_MAIN}}}v")
                is_el = c_el.find(f"{{{NS_MAIN}}}is")
                val: str | None = None
                if v_el is not None and v_el.text is not None:
                    val = (
                        shared_strings[int(v_el.text)]
                        if cell_type == "s"
                        else v_el.text
                    )
                elif is_el is not None:
                    val = "".join(t.text or "" for t in is_el.iter(f"{{{NS_MAIN}}}t"))
                cells[col_idx] = val
            if max_col >= 0:
                rows_out.append([cells.get(i) for i in range(max_col + 1)])
        return rows_out


def build_province_name_lookup() -> tuple[dict[str, str], list[str]]:
    provinces_geo = json.loads(PROVINCES_GEOJSON_PATH.read_text(encoding="utf-8"))
    name_to_code: dict[str, str] = {
        "ca nuoc": "VN",
        "viet nam": "VN",
    }
    ordered_codes: list[str] = []
    for feat in provinces_geo["features"]:
        props = feat["properties"]
        code = props["code"]
        name = props["name"]
        ordered_codes.append(code)
        name_to_code[normalize_vi(name)] = code
        name_to_code[normalize_vi(strip_province_prefix(name))] = code

    ordered_codes.sort()
    if len(ordered_codes) != 34:
        raise ValueError(f"Expected 34 provinces in provinces.geojson, got {len(ordered_codes)}")
    return name_to_code, ordered_codes


def resolve_region_code(raw_label: str | None, name_to_code: dict[str, str]) -> str | None:
    if not raw_label:
        return None
    norm = normalize_vi(strip_province_prefix(raw_label))
    return name_to_code.get(norm)


def parse_gso_datasets(
    name_to_code: dict[str, str], expected_codes: set[str]
) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    demo_gso: dict[str, dict[str, Any]] = defaultdict(dict)
    ecom_gso: dict[str, dict[str, Any]] = defaultdict(dict)

    # 1. PL.V02.01.xlsx -> areaKm2, population, density
    for row in read_xlsx_rows(GSO_FILES["area_pop"]):
        code = resolve_region_code(row[0] if len(row) > 0 else None, name_to_code)
        if not code or len(row) < 4:
            continue
        area = round(float(row[1]), 2)
        pop = round(float(row[2]) * 1000)
        density = round(float(row[3]), 2)
        demo_gso[code]["areaKm2"] = area
        demo_gso[code]["population"] = pop
        demo_gso[code]["density"] = density

    # 2. PL.V02.02-04.xlsx -> genderRatio, urbanizationRate
    for row in read_xlsx_rows(GSO_FILES["gender_urban"]):
        code = resolve_region_code(row[0] if len(row) > 0 else None, name_to_code)
        if not code or len(row) < 6:
            continue
        total_k = float(row[1])
        male_k = float(row[2])
        female_k = float(row[3])
        urban_k = float(row[4])
        male_pct = round((male_k / (male_k + female_k)) * 100, 1)
        female_pct = round(100.0 - male_pct, 1)
        urban_pct = round((urban_k / total_k) * 100, 1)
        demo_gso[code]["genderRatio"] = {"male": male_pct, "female": female_pct}
        demo_gso[code]["urbanizationRate"] = urban_pct

    # 3. PL.V14.11.xlsx -> avgMonthlyIncome (VND)
    for row in read_xlsx_rows(GSO_FILES["income"]):
        code = resolve_region_code(row[0] if len(row) > 0 else None, name_to_code)
        if not code or len(row) < 2:
            continue
        ecom_gso[code]["avgMonthlyIncome"] = round(float(row[1]) * 1000)

    # 4. PL.V08.01.xlsx -> totalRetailSales (Billion VND)
    for row in read_xlsx_rows(GSO_FILES["retail"]):
        code = resolve_region_code(row[0] if len(row) > 0 else None, name_to_code)
        if not code or len(row) < 2:
            continue
        ecom_gso[code]["totalRetailSales"] = round(float(row[1]), 1)

    for label, store in [("PL.V02.01+02", demo_gso), ("PL.V14.11+08", ecom_gso)]:
        missing = expected_codes - set(store.keys())
        if missing:
            raise ValueError(f"{label} missing codes: {sorted(missing)}")

    return demo_gso, ecom_gso


def parse_vn_float(raw: str) -> float:
    return float(raw.strip().replace(",", "."))


def parse_bar_chart_page(page_text: str, name_to_code: dict[str, str]) -> dict[str, tuple[int, float]]:
    # Matches lines like: "        Hà Nội     1             92,4"
    pattern = re.compile(r"^\s*(.+?)\s+(\d{1,2})\s+(\d{1,3}[.,]\d+)\s*$")
    results: dict[str, tuple[int, float]] = {}
    for line in page_text.splitlines():
        m = pattern.match(line)
        if not m:
            continue
        raw_name, rank_str, val_str = m.group(1), m.group(2), m.group(3)
        code = resolve_region_code(raw_name, name_to_code)
        if code and code != "VN":
            results[code] = (int(rank_str), parse_vn_float(val_str))
    return results


def parse_ranking_table_page(page_text: str, name_to_code: dict[str, str]) -> tuple[dict[str, tuple[int, float]], float]:
    nat_match = re.search(
        r"Điểm trung bình của Chỉ số năm nay là\s+(\d+[.,]\d+)\s+điểm",
        page_text,
    )
    if not nat_match:
        raise ValueError("Could not find national EBI 2026 average score on p. 58")
    national_ebi = parse_vn_float(nat_match.group(1))

    # Two-column table rows: "<name1>  <score1>  <rank1>   <name2>  <score2>  <rank2>"
    pair_re = re.compile(r"([A-Za-zÀ-ỹ.\s]+?)\s+(\d{1,3}[.,]\d+)\s+(\d{1,2})(?=\s|$)")
    results: dict[str, tuple[int, float]] = {}
    in_table = False
    for line in page_text.splitlines():
        if "Bảng xếp hạng Chỉ số thương mại điện tử Việt Nam 2026" in line:
            in_table = True
            continue
        if not in_table:
            continue
        for m in pair_re.finditer(line):
            raw_name, score_str, rank_str = m.group(1), m.group(2), m.group(3)
            code = resolve_region_code(raw_name, name_to_code)
            if code and code != "VN":
                results[code] = (int(rank_str), parse_vn_float(score_str))
    return results, national_ebi


def parse_ebi_2026_pdf(name_to_code: dict[str, str], province_codes: set[str]) -> tuple[dict[str, dict[str, Any]], float]:
    if not EBI_PDF_PATH.exists():
        raise FileNotFoundError(f"EBI 2026 PDF not found: {EBI_PDF_PATH}")

    raw_text = subprocess.check_output(
        ["pdftotext", "-f", "58", "-l", "63", "-layout", str(EBI_PDF_PATH), "-"],
        text=True,
    )
    pages = raw_text.split("\x0c")

    hr_scores: dict[str, tuple[int, float]] = {}
    b2c_scores: dict[str, tuple[int, float]] = {}
    b2b_scores: dict[str, tuple[int, float]] = {}
    table_scores: dict[str, tuple[int, float]] = {}
    chart49_scores: dict[str, tuple[int, float]] = {}
    national_ebi: float | None = None

    for page in pages:
        if "Hình 46:" in page:
            hr_scores = parse_bar_chart_page(page, name_to_code)
        elif "Hình 47:" in page:
            b2c_scores = parse_bar_chart_page(page, name_to_code)
        elif "Hình 48:" in page:
            b2b_scores = parse_bar_chart_page(page, name_to_code)
        elif "Bảng xếp hạng Chỉ số thương mại điện tử Việt Nam 2026" in page:
            table_scores, national_ebi = parse_ranking_table_page(page, name_to_code)
        elif "Hình 49:" in page:
            chart49_scores = parse_bar_chart_page(page, name_to_code)

    for label, data in [
        ("Hình 46 (Infra/HR)", hr_scores),
        ("Hình 47 (B2C)", b2c_scores),
        ("Hình 48 (B2B)", b2b_scores),
        ("Bảng xếp hạng (p. 58)", table_scores),
        ("Hình 49 (p. 59)", chart49_scores),
    ]:
        if set(data.keys()) != province_codes:
            missing = sorted(province_codes - set(data.keys()))
            raise ValueError(f"{label} did not extract all 34 provinces. Missing: {missing}")

    if national_ebi is None:
        raise ValueError("National EBI average missing from PDF")

    ebi_by_code: dict[str, dict[str, Any]] = {}
    ranks_seen: set[int] = set()
    for code in sorted(province_codes):
        t_rank, t_score = table_scores[code]
        c_rank, c_score = chart49_scores[code]
        if (t_rank, t_score) != (c_rank, c_score):
            raise ValueError(f"Mismatch between p.58 table and Hình 49 for {code}: {(t_rank, t_score)} vs {(c_rank, c_score)}")

        hr_val = hr_scores[code][1]
        b2c_val = b2c_scores[code][1]
        b2b_val = b2b_scores[code][1]
        recomputed = 0.1 * hr_val + 0.6 * b2c_val + 0.3 * b2b_val
        if abs(recomputed - t_score) > 2.5:
            raise ValueError(
                f"Weighted EBI consistency failed for {code}: 0.1*{hr_val} + 0.6*{b2c_val} + 0.3*{b2b_val} = {recomputed:.2f} vs {t_score}"
            )

        ranks_seen.add(t_rank)
        ebi_by_code[code] = {
            "ebiScore": t_score,
            "ebiRank": t_rank,
            "ebiSubIndices": {
                "humanResourcesInfra": hr_val,
                "b2c": b2c_val,
                "b2b": b2b_val,
            },
        }

    if ranks_seen != set(range(1, 35)):
        raise ValueError(f"EBI ranks must cover 1..34 uniquely, got {sorted(ranks_seen)}")

    return ebi_by_code, national_ebi


def load_git_dev_json(rel_path: str) -> list[dict[str, Any]]:
    raw = subprocess.check_output(["git", "show", f"dev:{rel_path}"], cwd=REPO_ROOT, text=True)
    return json.loads(raw)


def round_shares_to_100(raw_shares: list[tuple[str, float, float]]) -> list[dict[str, Any]]:
    """Takes [(category, weighted_share, weighted_growth)] top-4 and normalizes shares to sum to 100."""
    total_share = sum(s for _, s, _ in raw_shares)
    if total_share <= 0:
        raise ValueError("Non-positive total category share")

    exact = [(cat, (s / total_share) * 100.0, g) for cat, s, g in raw_shares]
    floors = [int(math.floor(x[1])) for x in exact]
    remainder = 100 - sum(floors)
    # Largest remainder distribution
    order = sorted(range(len(exact)), key=lambda i: -(exact[i][1] - floors[i]))
    for idx in order[:remainder]:
        floors[idx] += 1

    out: list[dict[str, Any]] = []
    for i, (cat, _, growth) in enumerate(exact):
        out.append(
            {
                "category": cat,
                "marketShare": floors[i],
                "growthRate": round(growth, 1),
            }
        )
    out.sort(key=lambda c: (-c["marketShare"], c["category"]))
    return out


def compute_weighted_estimates(
    mapping_entries: list[dict[str, Any]],
    legacy_demo_by_code: dict[str, dict[str, Any]],
    legacy_ecom_by_code: dict[str, dict[str, Any]],
) -> tuple[dict[str, dict[str, int | float]], dict[str, dict[str, Any]]]:
    groups: dict[str, list[str]] = defaultdict(list)
    for m in mapping_entries:
        groups[m["new34Code"]].append(m["code"])
    groups["VN"] = [m["code"] for m in mapping_entries]

    age_by_code: dict[str, dict[str, float]] = {}
    ecom_est_by_code: dict[str, dict[str, Any]] = {}

    for target_code, legacy_codes in groups.items():
        total_pop = 0.0
        age_acc = defaultdict(float)
        orders_acc = 0.0
        aov_acc = 0.0
        cat_share_acc: dict[str, float] = defaultdict(float)
        cat_growth_weight_acc: dict[str, float] = defaultdict(float)

        for lcode in legacy_codes:
            d = legacy_demo_by_code[lcode]
            e = legacy_ecom_by_code[lcode]
            pop = float(d["population"])
            total_pop += pop

            for k in ("under18", "genZ", "workingAge", "above45"):
                age_acc[k] += pop * float(d["ageGroups"][k])

            orders_acc += pop * float(e["monthlyOnlineOrders"])
            aov_acc += pop * float(e["avgOrderValue"])

            for cat in e["topCategories"]:
                cname = cat["category"]
                cshare = float(cat["marketShare"])
                cgrowth = float(cat["growthRate"])
                cat_share_acc[cname] += pop * cshare
                cat_growth_weight_acc[cname] += pop * cshare * cgrowth

        if total_pop <= 0:
            raise ValueError(f"Zero total legacy population for {target_code}")

        u18 = round(age_acc["under18"] / total_pop, 1)
        gz = round(age_acc["genZ"] / total_pop, 1)
        a45 = round(age_acc["above45"] / total_pop, 1)
        wa = round(100.0 - u18 - gz - a45, 1)
        age_by_code[target_code] = {
            "under18": u18,
            "genZ": gz,
            "workingAge": wa,
            "above45": a45,
        }

        top4_raw = sorted(
            [
                (
                    cname,
                    share_sum / total_pop,
                    cat_growth_weight_acc[cname] / share_sum,
                )
                for cname, share_sum in cat_share_acc.items()
                if share_sum > 0
            ],
            key=lambda x: -x[1],
        )[:4]

        ecom_est_by_code[target_code] = {
            "monthlyOnlineOrders": round(orders_acc / total_pop, 1),
            "avgOrderValue": int(round((aov_acc / total_pop) / 1000.0) * 1000),
            "topCategories": round_shares_to_100(top4_raw),
        }

    return age_by_code, ecom_est_by_code


def main() -> None:
    name_to_code, province_codes_list = build_province_name_lookup()
    province_codes = set(province_codes_list)
    all_35_codes = {"VN"} | province_codes

    demo_gso, ecom_gso = parse_gso_datasets(name_to_code, all_35_codes)
    ebi_by_code, national_ebi = parse_ebi_2026_pdf(name_to_code, province_codes)

    mapping_entries = json.loads(MAPPING_PATH.read_text(encoding="utf-8"))
    legacy_demo = {d["code"]: d for d in load_git_dev_json("public/data/demographics.json")}
    legacy_ecom = {e["code"]: e for e in load_git_dev_json("public/data/ecommerce.json")}

    age_by_code, ecom_est_by_code = compute_weighted_estimates(
        mapping_entries, legacy_demo, legacy_ecom
    )

    ordered_all = ["VN"] + sorted(province_codes)
    demographics_out: list[dict[str, Any]] = []
    ecommerce_out: list[dict[str, Any]] = []

    for code in ordered_all:
        dg = demo_gso[code]
        demographics_out.append(
            {
                "code": code,
                "areaKm2": dg["areaKm2"],
                "population": dg["population"],
                "density": dg["density"],
                "genderRatio": dg["genderRatio"],
                "ageGroups": age_by_code[code],
                "urbanizationRate": dg["urbanizationRate"],
                "dataSource": "official",
                "sourceLabel": DEMO_SOURCE_LABEL,
                "referenceYear": 2025,
                "estimatedFields": ["ageGroups"],
            }
        )

        eg = ecom_gso[code]
        ee = ecom_est_by_code[code]
        if code == "VN":
            ebi_score = national_ebi
            ebi_rank = None
            ebi_sub = None
        else:
            ebi_info = ebi_by_code[code]
            ebi_score = ebi_info["ebiScore"]
            ebi_rank = ebi_info["ebiRank"]
            ebi_sub = ebi_info["ebiSubIndices"]

        ecommerce_out.append(
            {
                "code": code,
                "ebiScore": ebi_score,
                "ebiRank": ebi_rank,
                "ebiSubIndices": ebi_sub,
                "avgMonthlyIncome": eg["avgMonthlyIncome"],
                "totalRetailSales": eg["totalRetailSales"],
                "monthlyOnlineOrders": ee["monthlyOnlineOrders"],
                "avgOrderValue": ee["avgOrderValue"],
                "topCategories": ee["topCategories"],
                "dataSource": "official",
                "sourceLabel": ECOM_SOURCE_LABEL,
                "referenceYear": 2026,
                "estimatedFields": ["monthlyOnlineOrders", "avgOrderValue", "topCategories"],
            }
        )

    # Strict contract & integrity assertions
    assert len(demographics_out) == 35, f"Expected 35 demographics records, got {len(demographics_out)}"
    assert len(ecommerce_out) == 35, f"Expected 35 ecommerce records, got {len(ecommerce_out)}"
    assert {r["code"] for r in demographics_out} == all_35_codes
    assert {r["code"] for r in ecommerce_out} == all_35_codes

    for r in demographics_out:
        assert isinstance(r["population"], int) and r["population"] > 0
        assert isinstance(r["density"], (int, float)) and math.isfinite(r["density"]) and r["density"] > 0
        assert isinstance(r["areaKm2"], (int, float)) and math.isfinite(r["areaKm2"]) and r["areaKm2"] > 0
        assert round(r["genderRatio"]["male"] + r["genderRatio"]["female"], 1) == 100.0
        ag = r["ageGroups"]
        assert round(ag["under18"] + ag["genZ"] + ag["workingAge"] + ag["above45"], 1) == 100.0
        assert 0 < r["urbanizationRate"] <= 100

    for r in ecommerce_out:
        assert r["ebiScore"] is not None and 0 < r["ebiScore"] <= 100
        assert r["avgMonthlyIncome"] is not None and r["avgMonthlyIncome"] > 0
        assert r["totalRetailSales"] is not None and r["totalRetailSales"] > 0
        assert sum(c["marketShare"] for c in r["topCategories"]) == 100
        assert len(r["topCategories"]) == 4
        if r["code"] == "VN":
            assert r["ebiScore"] == 15.8
            assert r["ebiRank"] is None
            assert r["ebiSubIndices"] is None
        else:
            assert isinstance(r["ebiRank"], int) and 1 <= r["ebiRank"] <= 34
            sub = r["ebiSubIndices"]
            assert sub is not None
            for k in ("humanResourcesInfra", "b2c", "b2b"):
                assert isinstance(sub[k], (int, float)) and 0 <= sub[k] <= 100

    OUT_DEMOGRAPHICS.write_text(
        json.dumps(demographics_out, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    OUT_ECOMMERCE.write_text(
        json.dumps(ecommerce_out, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )

    print(
        f"Wrote {len(demographics_out)} records -> {OUT_DEMOGRAPHICS} ({OUT_DEMOGRAPHICS.stat().st_size / 1024:.1f} KB)"
    )
    print(
        f"Wrote {len(ecommerce_out)} records -> {OUT_ECOMMERCE} ({OUT_ECOMMERCE.stat().st_size / 1024:.1f} KB)"
    )
    print("EBI 2026 Top 5:", [(r["ebiRank"], r["code"], r["ebiScore"], r["ebiSubIndices"]) for r in sorted([x for x in ecommerce_out if x["code"] != "VN"], key=lambda x: x["ebiRank"])[:5]])
    print("VN Demographic:", demographics_out[0])
    print("VN Ecommerce:", ecommerce_out[0])


if __name__ == "__main__":
    main()
