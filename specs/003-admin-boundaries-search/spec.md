# Feature Specification: Administrative Boundaries, Multi-Level Drill-Down & Fuzzy Location Search

**Feature Branch**: `003-admin-boundaries-search` (authored on `dev`)

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Layer 1 Administrative Boundaries, 4-level drill-down, Breadcrumb navigation, Fuzzy SearchBar with flyTo, and wiring Layers 2 & 3 to complete 113-code boundaries matching demographics.json and ecommerce.json."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Full National, Provincial, District, and Ward Map Coverage with Sovereignty & Data Integrity (Priority: P1)

When an analyst opens AtlasIQ, the map renders Vietnam's complete national territory—explicitly including the Hoàng Sa (Paracel) and Trường Sa (Spratly) archipelagos—alongside all 63 provinces/municipalities, 29 urban focus districts (across Hanoi, Ho Chi Minh City, and Da Nang), and 20 focus wards/communes. Every administrative polygon seamlessly joins to the platform's demographic and e-commerce datasets using its official administrative code so users can inspect population, income, and EBI metrics anywhere in the country without encountering blank regions or broken joins.

**Why this priority**: Currently only 3 sample provinces are rendered on the map, leaving 60 provinces, 29 districts, and 20 wards invisible despite having full statistical data. Restoring 100% spatial-to-statistical coverage is the foundational prerequisite for national market exploration, thematic choropleths, market filtering, and region comparison.

**Independent Test**: Can be tested independently by loading the map and running the automated boundary verification check to confirm that all 113 administrative codes (`1` national + `63` provinces + `29` districts + `20` wards) exist as valid geographic features, Hoàng Sa and Trường Sa are visible in national and provincial views, every boundary file remains lightweight (`< 2 MB`), and demographic/e-commerce overlays colorize all 63 provinces and subordinate focus areas accurately.

**Acceptance Scenarios**:

1. **Given** the user opens AtlasIQ at the national viewport, **When** the boundary and thematic layers finish loading, **Then** Vietnam's mainland and both Hoàng Sa and Trường Sa archipelagos are clearly rendered, and all 63 provinces display accurate boundaries and matching demographic/e-commerce shading.
2. **Given** any of the 113 administrative units in the market datasets (`VN`, 63 provinces, 29 districts, or 20 wards), **When** an automated or user-triggered lookup queries that region's boundary, **Then** a matching geographic polygon with a valid center point and parent reference exists with 100% code parity.
3. **Given** the user toggles between Demographic Density, Total Population, and E-Commerce Readiness (EBI / Income / Retail Sales) overlays, **When** inspecting provinces, districts, or wards, **Then** every rendered administrative level reflects the same synchronized boundary geometry without visual mismatches or stale sample shapes.

---

### User Story 2 - Interactive 4-Level Administrative Drill-Down & Breadcrumb Navigation (Priority: P1)

To evaluate retail or logistics opportunities at finer granularity, an analyst clicks a province on the map (e.g., Hanoi, Ho Chi Minh City, or Da Nang) to focus the viewport onto that province and reveal its subordinate districts, then clicks a district (e.g., Cầu Giấy, Đống Đa, Quận 1, or Quận 7) to inspect its focus wards. A floating breadcrumb trail displays the user's current administrative path (`Vietnam > Hà Nội > Quận Cầu Giấy`) and lets them jump directly back up to the provincial or national level in one click.

**Why this priority**: Supporting 4-level exploration (`Country -> Province -> District -> Ward`) directly unlocks neighborhood-level e-commerce analysis while keeping the map uncluttered at national zoom.

**Independent Test**: Can be tested independently by clicking Hanoi on the provincial map to enter District view, clicking Quận Cầu Giấy to enter Ward view, verifying the breadcrumb updates at each step and opens the active region's analytics drawer, and clicking earlier breadcrumb segments to step back up to Province and Country views.

**Acceptance Scenarios**:

1. **Given** the user is at the national/provincial overview (`Country` or `Province` level), **When** the user clicks a province that has subordinate district boundaries (Hanoi, Ho Chi Minh City, or Da Nang), **Then** the map smoothly centers on that province, reveals its districts, selects the province in the analytics drawer, and updates the breadcrumb trail to `Vietnam > [Province Name]`.
2. **Given** the user is inspecting districts inside a province, **When** the user clicks a district that has subordinate ward boundaries (e.g., Quận Cầu Giấy, Quận Đống Đa, Quận 1, or Quận 7), **Then** the map focuses on that district, reveals its wards, selects the district for inspection, and updates the breadcrumb trail to `Vietnam > [Province Name] > [District Name]`.
3. **Given** the user has drilled down to a district or ward, **When** the user clicks any parent level in the breadcrumb bar (e.g., `Vietnam` or `[Province Name]`), **Then** the map smoothly returns to that parent level's viewport and boundary tier and updates the breadcrumb accordingly.
4. **Given** the user is in Region Comparison Mode or Site Selection Mode, **When** the user clicks a boundary polygon, **Then** the boundary interaction respects the active tool mode (assigning comparison slots or scoring a site) instead of unexpectedly hijacking the map via drill-down.

---

### User Story 3 - Vietnamese Fuzzy Location Search with Old/New Province Alias Support (Priority: P2)

An analyst wants to jump quickly to a target province, district, or ward by typing into the top search bar—whether using full Vietnamese diacritics (`Quận Cầu Giấy`, `Thừa Thiên Huế`), unaccented ASCII (`cau giay`, `ho chi minh`), common abbreviations (`HCM`, `HN`, `ĐN`), or post-01/07/2025 merged province names (e.g., searching `An Giang` or `TP. Huế` or `Bắc Kạn`). Selecting a result smoothly flies the camera to that location, loads the appropriate administrative tier, and displays its metrics.

**Why this priority**: Fast location lookup saves analysts from manually panning and zooming across 63 provinces and accommodates users familiar with either the historical 63-province nomenclature or the 01/07/2025 34-province reform names.

**Independent Test**: Can be tested independently by typing accented queries (`Đà Nẵng`), unaccented queries (`quan 7`, `ben nghe`), abbreviations (`HCM`), and merged province aliases (`Huế`, `Tân Định`) into the search bar, selecting a result, and verifying the map camera flies to the region's coordinates, sets the active drill-down level, and populates the region detail drawer.

**Acceptance Scenarios**:

1. **Given** the user clicks or types in the search bar, **When** they enter an accented or unaccented query matching any of the 113 administrative units (e.g., `ha noi`, `cau giay`, `quan 1`, `ben thanh`), **Then** matching results appear immediately with administrative tier badges (`Country`, `Province`, `District`, `Ward`) and parent context.
2. **Given** the user searches using a post-01/07/2025 merged 34-province name or alias (e.g., `Phú Thọ mới`, `Thừa Thiên Huế` / `Thành phố Huế`, `Bà Rịa - Vũng Tàu`), **When** results are ranked, **Then** the corresponding 63-province boundary entry (and/or merged target) is surfaced with a clear alias indicator so users can navigate without dead ends.
3. **Given** the user selects a search result (via mouse click or keyboard navigation), **When** selection occurs, **Then** the map camera flies smoothly to that region's center, sets the active drill-down tier so the selected polygon is visible, and opens its analytics summary.

---

### Edge Cases

- **Clicking a province without subordinate districts in the dataset**: Out of 63 provinces, 60 provinces only have province-level data (no district polygons). Clicking one of those 60 provinces selects it for demographic/e-commerce inspection and highlights it without leaving an empty district layer or broken breadcrumb.
- **Clicking a district without subordinate wards**: Only 4 districts (Cầu Giấy, Đống Đa, Quận 1, Quận 7) contain ward-level polygons. Clicking any of the other 25 districts selects it and displays its metrics while remaining cleanly at the district view.
- **Boundary file size & initial load performance**: Unsimplified raw GIS files exceed 15 MB. Every static boundary file delivered to the browser MUST stay strictly under `2 MB` while preserving recognizable coastlines, islands (Hoàng Sa, Trường Sa, Phú Quốc, Côn Đảo), and topological adjacency.
- **Accented vs. unaccented Vietnamese & special characters**: Queries containing `đ`/`d`, `hoà`/`hòa`, punctuation (`-`, `.`), or extra whitespace must normalize consistently during search matching.
- **Viewport responsiveness on mobile/narrow screens**: The breadcrumb bar must remain readable and non-overlapping with the top navbar, left detail drawer, and right layer control panel across desktop (`>= 1280px`) and mobile (`375px`) viewports.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST provide static GeoJSON boundary collections covering all **113 administrative codes** present in `public/data/demographics.json` and `public/data/ecommerce.json`: `1` country (`VN`), `63` provinces (`VN-*`), `29` districts (3-digit GSO codes across Hanoi, Da Nang, and Ho Chi Minh City), and `20` wards (5-digit GSO codes across Cầu Giấy, Đống Đa, Quận 1, and Quận 7).
- **FR-002**: The national and provincial boundary datasets MUST depict Vietnam's full territorial sovereignty, explicitly including the Hoàng Sa (Paracel) and Trường Sa (Spratly) archipelagos alongside all coastal islands.
- **FR-003**: Every boundary feature MUST carry standardized metadata (`code`, `name`, `level`, `center` as `[longitude, latitude]`, and `parentCode` for all sub-national tiers) matching the `RegionProperties` schema contract, and every boundary file MUST be simplified to strictly under `2 MB` (`< 2,097,152` bytes).
- **FR-004**: The system MUST provide a repeatable, local-only data generation script that reads strictly from `/home/hplab/nocow/proj_clones/web/data/layer1` without modifying raw sources or copying raw archives into the repository, plus an automated verification check confirming 100% 113-code parity across Layers 1, 2, and 3 and file size compliance (`< 2 MB/file`).
- **FR-005**: The boundary overlay MUST support interactive **4-level administrative drill-down** (`country` -> `province` -> `district` -> `ward`) with hover highlights, active-selection outlines, and smooth camera transitions onto clicked regions when subordinate geometries exist.
- **FR-006**: The system MUST display an interactive **Breadcrumb Navigation** control showing the active hierarchy path (e.g., `Vietnam > Thành phố Hà Nội > Quận Cầu Giấy`) and allowing one-click ascent to any parent administrative level, synchronized with the map viewport and active boundary tier.
- **FR-007**: The demographic choropleth/3D layer, e-commerce choropleth layer, market filter lookup, region comparison selector, and AI site-containment check MUST all consume the unified boundary dataset (replacing the legacy 3-province sample fixture) so all 63 provinces and drilled-down districts/wards render and interact consistently across all layers.
- **FR-008**: The location search bar MUST index all 113 administrative units plus historical-to-current (`63 <-> 34`) province name aliases, supporting Vietnamese accented/unaccented fuzzy matching, keyboard navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`), clear tier badges, and automatic camera `flyTo` + region selection + drill-down synchronization upon selection.
- **FR-009**: When Region Comparison Mode or Site Selection Mode is active, boundary clicks MUST delegate to the active mode (comparison slot assignment or site buffer evaluation) rather than triggering unintended drill-down navigation.
- **FR-010**: All user-facing labels for drill-down controls, breadcrumbs, administrative tiers, and search states MUST support bilingual Vietnamese and English switching synchronized with the active application language.

### Key Entities *(include if feature involves data)*

- **Administrative Boundary Feature**: A geographic polygon (`Polygon` or `MultiPolygon`) representing a Country, Province, District, or Ward, identified by unique `code`, display `name`, `level`, optional `parentCode`, and centroid `center` (`[longitude, latitude]`).
- **Province Conversion Mapping (`63 -> 34`)**: A reference lookup linking each of the 63 legacy provincial codes (`VN-*`) to its Vietnamese/English names, GSO numeric prefix, and corresponding post-01/07/2025 merged 34-province entity and aliases for search and historical continuity.
- **Navigation Drill State**: Centralized UI state tracking the active administrative tier (`country` | `province` | `district` | `ward`), active parent region code, and ordered breadcrumb path of parent regions.
- **Location Search Entry**: An indexed searchable record containing `code`, `name`, accent-folded search text, `level`, `parentCode`, `parentName`, `center`, recommended zoom level, and optional `63 <-> 34` aliases.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Automated verification confirms **100% code match (113 / 113 codes)** between Layer 1 boundary features (`country`, `provinces`, `districts`, `wards`) and both `demographics.json` and `ecommerce.json`, with zero orphaned or duplicate codes.
- **SC-002**: Every static GeoJSON file under `public/data/boundaries/` is strictly under **2 MB** (`< 2,097,152` bytes), and the national/provincial view renders all 63 provinces plus Hoàng Sa and Trường Sa within **1.5 seconds** on a standard desktop browser.
- **SC-003**: Users can complete a full 4-level drill-down (`Country -> Province -> District -> Ward`) and ascend back via the Breadcrumb control in **1 click per level** with zero console errors or blank map states.
- **SC-004**: Fuzzy search returns accurate top-5 results in **under 100ms** for both accented and unaccented Vietnamese queries across all 113 administrative units and `63 <-> 34` province aliases.
- **SC-005**: Demographic 2D/3D overlays, E-commerce EBI/Income/Retail Sales overlays, Market Filters, and Compare Mode operate seamlessly across all 63 provinces and drilled-down sub-regions with **zero TypeScript or lint errors**.

## Assumptions

- The 113 administrative codes in `public/data/demographics.json` and `public/data/ecommerce.json` (`VN` + 63 `VN-*` provinces + 29 GSO 3-digit districts + 20 GSO 5-digit wards) are authoritative and read-only; Layer 1 geometries MUST conform to them rather than altering Layer 2 or Layer 3 datasets.
- Subordinate district and ward polygons are required for the 29 districts and 20 wards in the 113-code contract (with optional inclusion of sibling polygons only if kept lightweight, though restricting or clearly tagging the 29 districts and 20 wards guarantees 100% metric alignment without unbacked empty polygons unless explicitly marked `"No data"`—see Design Decision in `research.md`).
- Raw datasets at `/home/hplab/nocow/proj_clones/web/data/layer1` remain read-only external inputs used solely by the reproducible build script and are never committed to Git.
