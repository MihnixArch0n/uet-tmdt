# Feature Specification: Logistics & Retail POIs and 3-Concentric-Ring Site Selection

**Feature Branch**: `004-poi-site-selection` (authored on `dev`)

**Created**: 2026-12-12

**Status**: Draft

**Input**: User description: "Layer 4 OSM PBF POI extraction into pois.geojson, PoiLayer clustering & distinct logistics vs retail icons with rich popups, 3-Concentric-Ring scoring algorithm (0-1km, 1-2km, 2-3km, <5,000 threshold, distance decay, Min-Max [0,100]) in spatial.ts, SiteSelectionTool with weight sliders & presets wired into AI Consultant, plus unit tests."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Extract, Normalize, and Visualize Clustered Logistics & Retail POIs (Priority: P1)

An e-commerce operations or retail expansion analyst enables the Infrastructure & Retail POI layer to inspect real-world fulfillment hubs, warehouses, post offices (e.g., Viettel Post, VNPost, GHTK, GHN, SPX), shopping malls, and supermarkets extracted locally from Vietnam OpenStreetMap data—prioritizing Hanoi, Ho Chi Minh City, Da Nang, and major urban centers. At national or city-wide zoom, dense markers cluster cleanly with numeric counts; as the user zooms in, clusters split into visually distinct symbols separating **Logistics Infrastructure** from **Retail Competitors**, and clicking any marker opens a rich detail popup.

**Why this priority**: Currently `pois.geojson` contains only 4 placeholder points. Real, deduplicated, nationwide/urban POI coverage with clustering and rich popups is essential before any neighborhood logistics or retail competition analysis can be trusted.

**Independent Test**: Can be tested independently by running the local POI extraction script, validating `public/data/pois.geojson` against the `PoiProperties` contract, opening the map to observe clustered counts at low zoom, zooming into Hanoi/HCMC/Da Nang to see distinct logistics vs. retail markers, and clicking markers to verify popups show name, category, brand, address, and region code.

**Acceptance Scenarios**:

1. **Given** the local OSM PBF extraction script is executed offline against `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf`, **When** extraction finishes, **Then** it outputs a deduplicated, lightweight `public/data/pois.geojson` covering Hanoi, Ho Chi Minh City, Da Nang, and major urban hubs with every feature conforming strictly to `PoiProperties` (`id`, `name`, `category`, `brand`, `address`, `regionCode`) and valid `[longitude, latitude]` coordinates.
2. **Given** the POI layer is enabled at provincial or city-wide zoom, **When** multiple POIs lie in close proximity, **Then** they group into count-badged clusters that expand smoothly on zoom or cluster click.
3. **Given** the user zooms into an urban district, **When** individual POIs render, **Then** logistics facilities (`warehouse`, `post_office`, `logistics_hub`) and retail outlets (`mall`, `supermarket`) are visually distinguishable by color and icon/symbol, and clicking a POI opens an informative popup displaying its title, category badge, brand, address, and administrative code.

---

### User Story 2 - 3-Concentric-Ring Spatial Site Scoring (`0–3km`) with Exclusion Threshold (Priority: P1)

An expansion planner activates the **Site Selection Tool** and clicks any candidate coordinate on the map. The system draws three concentric buffer rings (`0–1km` Core, `1–2km` Near-Ring, `2–3km` Outer-Ring), resolves real local population density and E-Commerce Readiness (EBI) from Layers 2 and 3, assigns each nearby POI to exactly one ring (preventing double-counting), applies ring-specific distance decay weights, enforces the `< 5,000` reachable population exclusion gate (`Score = 0`), and normalizes all inputs via fixed national Min-Max bounds to produce a transparent `[0, 100]` suitability score with per-ring breakdowns.

**Why this priority**: The legacy buffer tool uses a single circle, fabricates population with a constant `2800` multiplier, and ignores EBI and distance decay. Upgrading to the deterministic 3-Concentric-Ring model delivers defensible, mathematically grounded site recommendations.

**Independent Test**: Can be tested independently via automated unit tests (`tests/unit/site-selection/`) covering the `< 5,000` population exclusion rule (`Score = 0`), ring assignment boundary cases (`1.0km`, `2.0km`, `3.0km`, `> 3.0km`), distance decay math, and Min-Max `[0, 100]` clamping, plus interactively clicking urban vs. sparse rural map points to observe the 3 rings and computed breakdown.

**Acceptance Scenarios**:

1. **Given** the user activates Site Selection Mode and clicks an urban location (e.g., Cầu Giấy, Hanoi or District 1, HCMC) with reachable `3km` population `>= 5,000`, **When** evaluation completes, **Then** the map displays three concentric rings (`0–1km`, `1–2km`, `2–3km`) and the result panel displays the `[0, 100]` composite score, 3km reachable population, ring-by-ring logistics and competitor counts, normalized sub-scores, and actionable findings.
2. **Given** the user clicks a sparse or offshore location where total reachable population within `3km` is strictly below `5,000`, **When** evaluation completes, **Then** the exclusion gate triggers immediately and returns `suitabilityScore = 0` with a clear non-recommended warning explaining the minimum market threshold.
3. **Given** a POI sits at `0.8km`, `1.5km`, `2.6km`, or `3.4km` from the candidate coordinate, **When** ring assignment runs, **Then** each POI is counted in at most one ring (`0–1km`, `1–2km`, or `2–3km`, or excluded beyond `3km`) with its exact ring decay weight applied.

---

### User Story 3 - Interactive Weight Sliders, Business Presets & AI Consultant Sync (Priority: P2)

Inside the Site Selection panel, an analyst can switch between strategic presets (*Balanced Default*, *O2O Showroom / SME Retail*, *Last-Mile Logistics Hub*) or fine-tune individual weight sliders for Population Demand (`w1`), E-Commerce Readiness (`w2`), Logistics Access (`w3`), and Competition Penalty (`w4`). Adjusting any slider or preset recalculates the active site score immediately in real time and keeps the evaluated site summary synchronized so clicking **"Analyze with AI Consultant"** passes the exact updated score, population, and counts into the AI advisor.

**Why this priority**: O2O retail brands and last-mile logistics hubs evaluate the same physical spot differently (e.g., nearby malls penalize a retail store but matter far less for a delivery sorting hub). Live weight tuning and seamless AI handoff turn raw spatial scores into tailored business decisions.

**Independent Test**: Can be tested independently by scoring a location on the map, toggling between presets and dragging weight sliders to observe immediate live score recalculation without re-clicking the map, and then clicking "Analyze with AI Consultant" to confirm the AI dialog's Site Evaluation sub-card reflects the exact updated score and exclusion status.

**Acceptance Scenarios**:

1. **Given** a candidate site has already been scored on the map, **When** the user selects the **O2O Showroom / Retail** preset (`w1=0.35, w2=0.40, w3=0.25, w4=0.25`) or **Last-Mile Logistics Hub** preset (`w1=0.35, w2=0.25, w3=0.40, w4=0.05`) or drags any weight slider, **Then** the composite suitability score and normalized factor bars update instantaneously without requiring another map click.
2. **Given** the user updates weights or evaluates a new point (including a `Score = 0` excluded site), **When** the user clicks **"Analyze with AI Consultant"**, **Then** the AI Consultant receives the latest site coordinates, 3km reachable population, logistics hub count, competitor count, and suitability score automatically in its attached site context.

---

### Edge Cases

- **Candidate point falls outside granular district/ward polygons or in an area with `null` demographic/EBI values**: Fall back cleanly up the administrative hierarchy (`Ward -> District -> Province -> National`) when resolving local density and EBI; if a location lies outside Vietnam landmass/coastal waters (`density` unavailable or `< 5,000` reachable within 3km), trigger the `< 5,000` exclusion gate (`Score = 0`) cleanly without `NaN` or runtime errors.
- **POI deduplication & missing OSM attributes**: OSM ways/nodes frequently duplicate the same mall or post office or omit `addr:street`. The extraction script must compute polygon centroids for OSM ways, deduplicate spatially close identically named/branded facilities, and derive sensible fallback addresses from administrative tags (`ward`/`district`/`city`) while never inventing fake brands.
- **Zero-weight edge case**: If a user drags all positive weight sliders (`w1`, `w2`, `w3`) to `0` or sets a high `w4` competition penalty, the final score must remain safely clamped within `[0, 100]`.
- **Cluster click vs. Site Selection click**: When Site Selection Mode is active, clicking the map evaluates the 3-ring buffer at that coordinate instead of opening a POI popup or zooming a cluster; when Site Selection Mode is off, clicking a cluster zooms in and clicking a POI opens its popup.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST include a reproducible, offline extraction script reading directly from `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` (NEVER calling external Overpass APIs), normalizing, filtering, and deduplicating POIs into `public/data/pois.geojson` prioritizing Hanoi, Ho Chi Minh City, Da Nang, and major urban centers.
- **FR-002**: Every feature in `public/data/pois.geojson` MUST conform strictly to `PoiFeature` and `PoiProperties` (`id`, `name`, `category` in `'warehouse' | 'post_office' | 'logistics_hub' | 'mall' | 'supermarket'`, optional `brand`, `address`, `regionCode`) with valid `[longitude, latitude]` Point coordinates and valid `regionCode` linking to Layer 1.
- **FR-003**: The POI map layer MUST enable native spatial clustering (`clusterMaxZoom`, `clusterRadius`) with count badges and visually distinguish **Logistics Infrastructure** (`warehouse`, `post_office`, `logistics_hub`) from **Retail Competitors** (`mall`, `supermarket`) via distinct color coding and icon/symbol markers.
- **FR-004**: Clicking an unclustered POI (when Site Selection Mode is inactive) MUST display a rich popup containing the POI's name, category label, brand (when present), address, and administrative `regionCode`; clicking a cluster MUST zoom smoothly to expand it.
- **FR-005**: The spatial scoring engine MUST evaluate candidate sites across **3 concentric rings** (`0–1km`, `1–2km`, `2–3km`) around the target `[longitude, latitude]` coordinate, assigning each POI to at most one ring via geodesic distance so no POI is double-counted.
- **FR-006**: The spatial scoring engine MUST compute total reachable population within `3km` using real local population density from Layer 2 (`demographics.json`) and EBI from Layer 3 (`ecommerce.json`), and MUST enforce the exclusion threshold: if total `3km` reachable population `< 5,000`, `suitabilityScore` MUST equal `0`.
- **FR-007**: When `3km` reachable population `>= 5,000`, the scoring engine MUST apply distance decay (`Population`: `1.0 / 0.7 / 0.4`, `Logistics`: `1.0 / 0.6 / 0.3`, `Competition`: `1.0 / 0.5 / 0.2`), normalize all 4 dimensions via fixed national Min-Max bounds clamped to `[0, 100]`, and compute `Score = clamp(0, 100, w1*D_norm + w2*E_norm + w3*L_norm - w4*C_norm)` with default weights `w1 = 0.35, w2 = 0.35, w3 = 0.30, w4 = 0.20`.
- **FR-008**: When a site is evaluated, the map MUST render the 3 concentric buffer rings (`0–1km`, `1–2km`, `2–3km`) visually around the candidate point, and the Site Selection panel MUST display the composite score, per-ring POI/population summary, exclusion status (when triggered), weight sliders (`w1`–`w4`), and scenario presets (*Default*, *O2O Showroom / Retail*, *Last-Mile Logistics*).
- **FR-009**: Adjusting any weight slider or preset MUST recalculate the active site's score immediately in real time and keep the synchronized `lastSiteAnalysis` payload ready for the AI Consultant's `siteAttachment` context.
- **FR-010**: Automated unit tests MUST verify POI schema validity, distance-based exclusive ring assignment, `< 5,000` population exclusion (`Score = 0`), distance decay coefficients, Min-Max `[0, 100]` clamping, and weight/preset score sensitivity.

### Key Entities *(include if feature involves data)*

- **POI Feature**: A geospatial Point (`[longitude, latitude]`) representing a real-world logistics facility (`warehouse`, `post_office`, `logistics_hub`) or retail competitor (`mall`, `supermarket`), identified by `id`, `name`, `category`, optional `brand`, `address`, and `regionCode`.
- **Concentric Ring Breakdown**: Per-ring analytical summary for `0–1km`, `1–2km`, and `2–3km` bands capturing ring radius bounds, ring decay multipliers, estimated ring population, ring logistics count, and ring competitor count.
- **Site Scoring Weights & Preset**: Configurable weight tuple `(w1, w2, w3, w4)` governing population demand, EBI readiness, logistics access, and competition penalty, paired with named business scenario presets.
- **Site Evaluation Result**: Comprehensive output for a candidate point combining `center`, `radiusKm` (`3`), `estimatedPopulation`, `competitorCount`, `logisticsHubCount`, `suitabilityScore` (`0–100`), `isExclusionTriggered`, per-ring breakdown, normalized scores, applied weights, and bilingual recommendations.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: `public/data/pois.geojson` contains **1,000+ deduplicated, schema-valid POIs** extracted deterministically from the local `.osm.pbf` file (with dense coverage across Hanoi, Ho Chi Minh City, Da Nang, and major urban centers) at **< 1.5 MB** file size and **100% `PoiProperties` compliance**.
- **SC-002**: `100%` of automated unit tests for the 3-Concentric-Ring scoring engine pass, verifying exact distance decay, zero double-counting across ring boundaries, `< 5,000` exclusion returning `0`, and Min-Max `[0, 100]` clamping.
- **SC-003**: Clicking any candidate site renders all 3 concentric rings and returns the complete breakdown in **under 100ms** on a standard browser without blocking the 60fps map canvas.
- **SC-004**: Dragging weight sliders or switching scenario presets updates the score **instantaneously (< 50ms)** and propagates seamlessly into the AI Consultant's attached site evaluation context.

## Assumptions

- `/home/hplab/nocow/proj_clones/web/data/layer4/geofabrik_vietnam-261211.osm.pbf` is read-only and stays outside Git; the extraction script reads it directly on the developer/build machine to commit the lightweight `public/data/pois.geojson` fixture.
- If `003-admin-boundaries-search` has not yet landed `provinces.geojson` at runtime, `004`'s spatial lookup and extraction script gracefully support whichever boundary GeoJSON is present under `public/data/boundaries/` (`provinces.geojson`, `districts.geojson`, `wards.geojson`, with fallback to `provinces_sample.geojson` if needed) so both features can be developed and tested in parallel without blocking each other.
- The 3-Concentric-Ring model fixes the evaluation envelope at `3km` (`0–1km`, `1–2km`, `2–3km`) per `tmp/thuat_toan_cham_diem.md`; legacy `[1, 3, 5, 10] km` radius selector buttons in `SiteSelectionTool.tsx` are replaced by the 3-Concentric-Ring breakdown, weight sliders, and scenario presets.
