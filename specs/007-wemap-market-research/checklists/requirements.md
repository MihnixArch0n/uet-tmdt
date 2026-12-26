# Requirements Quality Checklist: 007-wemap-market-research

- [x] Zero `[NEEDS CLARIFICATION]` markers remain in `spec.md`.
- [x] Constitution v3.0.0 alignment verified across all 6 core principles.
- [x] WeMap GL JS SDK migration (`wemap-gl-js`) and removal of `maplibre-gl` / `react-map-gl` explicitly specified.
- [x] Graceful tokenless fallback (`NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` unset) with zero HTTP 401 requirement captured.
- [x] `style.load` re-hydration requirement captured for `WeStyleSelector` and light/dark theme switching.
- [x] All 6 layers + `search_index.json` documented with explicit `dataSource: 'official' | 'mock'` tagging.
- [x] Active province configuration (`ACTIVE_PROVINCE` = Thành phố Huế `"46"`, 40 wards/communes) parameterized for reuse.
- [x] Legacy EBI, Compare Mode, and Country->Province->Ward drill-down explicitly deprecated.
- [x] 3-Concentric-Ring scoring updated for `businessDensity` (companies) and `roadLengthKm` (roads).
- [x] Bilingual (`vi` / `en`) i18n coverage requirement captured.
- [x] Acceptance criteria and quality gates (`lint`, `test`, `build`, data parity, polygon containment) are testable and measurable.
