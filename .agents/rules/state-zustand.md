# Zustand State Management Guidelines

This rulebook defines state architecture, store subscriptions, and synchronization conventions across the 6-layer Market Research platform (Constitution v3.0.0).

## Central Store Location
- **Primary Store:** `src/store/useMapStore.ts`
- **State Management Engine:** `zustand` (v5+)

---

## 1. Store Architecture & Domains

The store handles 8 lightweight functional domains (zero EBI / Compare / Country drill-down state):

1. **Theme & Localization:**
   - `theme` (`'light' | 'dark'`), `setTheme`, `toggleTheme` (persisted in `localStorage['app_theme']`).
   - `language` (`'vi' | 'en'`), `setLanguage` (persisted in `localStorage['app_lang']`).
   - `hydratePreferences()`: reads `localStorage` safely on client mount to avoid SSR hydration mismatches.
2. **Camera Commands:**
   - `cameraCommand`: `{ id, type: 'flyTo' | 'fitBounds' | 'resetProvince', center?, zoom?, bbox?, pitch?, bearing? } | null`.
   - Actions: `flyTo(center, zoom?, pitch?)`, `fitBounds(bbox)`, `resetProvinceView()`, `clearCameraCommand()`.
3. **6-Layer Visibility & Render Modes:**
   - `layers`: `LayerVisibilityState` with defaults:
     ```ts
     {
       provinceBoundary: true,
       wardBoundaries: true,
       roads: true,
       pois: true,
       wardPopulation: false,
       companies: true,
     }
     ```
   - `toggleLayer(key: LayerKey)`, `setLayer(key: LayerKey, visible: boolean)`.
   - `populationRenderMode`: `'2d' | '3d'`, `setPopulationRenderMode`.
   - `populationMetricMode`: `'density' | 'population'`, `setPopulationMetricMode`.
4. **Selected Entity Inspection (`DetailDrawer`):**
   - `selectedEntity: SelectedEntity | null` (discriminated union for `'province' | 'ward' | 'company' | 'poi' | 'road'`).
   - `setSelectedEntity(entity)`, `clearSelectedEntity()`.
5. **Multi-Criteria Market Research Filters:**
   - `filters: MarketResearchFilters` (`searchQuery`, `wardCode`, `poiCategories`, `companyIndustries`, `employeeBands`, `roadClasses`, `minPopulation`, `minDensity`, `dataSourceFilter`).
   - `setFilters(partial)`, `resetFilters()`.
6. **Lightweight Layer Counts (badges in UI):**
   - `layerCounts: Partial<LayerCounts>`, `setLayerCount(key, count)`.
7. **Spatial Decision & Site Selection:**
   - `isSiteSelectionActive`, `setSiteSelectionActive`.
   - `siteRadiusKm`, `setSiteRadiusKm`.
   - `siteAnalysisResult` (lightweight summary metrics only, no full GeoJSON arrays), `setSiteAnalysisResult`.
8. **AI Strategic Consultant:**
   - `isAiModalOpen`, `setAiModalOpen`.

---

## 2. Component Subscription Rules (Performance Critical)

### Atomic Selectors
Always subscribe using atomic selector functions. **Never** destructure the entire store object at component level.

```tsx
// ✅ CORRECT: Re-renders ONLY when `selectedEntity` changes
const selectedEntity = useMapStore((state) => state.selectedEntity);
const setSelectedEntity = useMapStore((state) => state.setSelectedEntity);

// ❌ WRONG: Re-renders on every filter, layer, or camera change
const { selectedEntity, layers, filters } = useMapStore();
```

---

## 3. State Invariants & Safety Protocols
1. **No Heavy Geometries in State:**
   - Do NOT store GeoJSON `FeatureCollection` objects or polygon/line arrays in Zustand.
   - Store only lightweight IDs, codes, bounding boxes, counts, and selected entity payloads.
2. **SSR Guard on Initial State:**
   - Initialize `theme` and `language` deterministically on SSR; invoke `hydratePreferences()` inside `useEffect` on mount.
3. **Zero Legacy National State:**
   - Do NOT reintroduce `ebiScore`, `compareRegion`, `adminLevel: 'country'`, or `selectedRegion` national drill-down state into the store.
