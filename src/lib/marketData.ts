import type { MarketSearchEntry } from '@/types/boundaries';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_EMPLOYEE_BANDS,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
  type CompanyCollection,
  type CompanyEmployeeBand,
  type CompanyIndustry,
  type MarketResearchFilters,
  type PoiCategory,
  type PoiCollection,
  type ProvinceBoundaryCollection,
  type ProvinceSummaryMetrics,
  type RoadClass,
  type RoadCollection,
  type WardBoundaryCollection,
  type WardDemographicMetric,
  type WardSummaryMetrics,
} from '@/types/market';

export interface AllMarketDatasets {
  province: ProvinceBoundaryCollection;
  wards: WardBoundaryCollection;
  roads: RoadCollection;
  pois: PoiCollection;
  wardDemographics: WardDemographicMetric[];
  companies: CompanyCollection;
  searchIndex: MarketSearchEntry[];
}

const cache = new Map<string, Promise<unknown>>();

function fetchJsonCached<T>(url: string): Promise<T> {
  const existing = cache.get(url);
  if (existing) return existing as Promise<T>;

  const promise = fetch(url).then((res) => {
    if (!res.ok) {
      cache.delete(url);
      throw new Error(`Failed to load ${url}: HTTP ${res.status}`);
    }
    return res.json() as Promise<T>;
  });

  cache.set(url, promise);
  return promise;
}

export function clearMarketDataCache(): void {
  cache.clear();
}

export function loadProvinceBoundary(): Promise<ProvinceBoundaryCollection> {
  return fetchJsonCached<ProvinceBoundaryCollection>('/data/province.geojson');
}

export function loadWardBoundaries(): Promise<WardBoundaryCollection> {
  return fetchJsonCached<WardBoundaryCollection>('/data/wards.geojson');
}

export function loadRoads(): Promise<RoadCollection> {
  return fetchJsonCached<RoadCollection>('/data/roads.geojson');
}

export function loadPois(): Promise<PoiCollection> {
  return fetchJsonCached<PoiCollection>('/data/pois.geojson');
}

export function loadWardDemographics(): Promise<WardDemographicMetric[]> {
  return fetchJsonCached<WardDemographicMetric[]>('/data/ward_demographics.json');
}

export function loadCompanies(): Promise<CompanyCollection> {
  return fetchJsonCached<CompanyCollection>('/data/companies.geojson');
}

export function loadSearchIndex(): Promise<MarketSearchEntry[]> {
  return fetchJsonCached<MarketSearchEntry[]>('/data/search_index.json');
}

export async function loadAllMarketDatasets(): Promise<AllMarketDatasets> {
  const [province, wards, roads, pois, wardDemographics, companies, searchIndex] =
    await Promise.all([
      loadProvinceBoundary(),
      loadWardBoundaries(),
      loadRoads(),
      loadPois(),
      loadWardDemographics(),
      loadCompanies(),
      loadSearchIndex(),
    ]);

  return { province, wards, roads, pois, wardDemographics, companies, searchIndex };
}

// ── Text Normalization ──────────────────────────────────────────────────────
export function normalizeQuery(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// ── Pure Filter Helpers ─────────────────────────────────────────────────────
export function getMatchingWardCodes(
  wards: WardBoundaryCollection,
  demographics: WardDemographicMetric[],
  filters: MarketResearchFilters,
): Set<string> {
  const demoMap = buildDemographicIndex(demographics);
  const queryNorm = normalizeQuery(filters.searchQuery || '');
  const matched = new Set<string>();

  for (const wf of wards.features) {
    const code = wf.properties.code;
    if (filters.wardCode && code !== filters.wardCode) continue;

    const demo = demoMap.get(code);
    if (
      filters.minPopulation !== null &&
      (demo?.population === null || demo?.population === undefined || demo.population < filters.minPopulation)
    ) {
      continue;
    }
    if (
      filters.minDensity !== null &&
      (demo?.density === null || demo?.density === undefined || demo.density < filters.minDensity)
    ) {
      continue;
    }
    if (
      filters.dataSourceFilter !== 'all' &&
      demo &&
      demo.dataSource !== filters.dataSourceFilter &&
      wf.properties.dataSource !== filters.dataSourceFilter
    ) {
      continue;
    }
    if (queryNorm) {
      const hay = normalizeQuery(`${wf.properties.name} ${wf.properties.nameEn ?? ''}`);
      if (!hay.includes(queryNorm) && !filters.wardCode) {
        // When searchQuery is present, still include wards matching by code/name; callers may apply looser match
        continue;
      }
    }

    matched.add(code);
  }

  return matched;
}

export function filterRoads(
  roads: RoadCollection,
  filters: MarketResearchFilters,
): RoadCollection {
  const queryNorm = normalizeQuery(filters.searchQuery || '');
  const features = roads.features.filter((f) => {
    const p = f.properties;
    if (filters.wardCode && p.wardCode !== filters.wardCode) return false;
    if (filters.roadClasses.length > 0 && !filters.roadClasses.includes(p.roadClass)) return false;
    if (filters.dataSourceFilter !== 'all' && p.dataSource !== filters.dataSourceFilter) return false;
    if (queryNorm) {
      const hay = normalizeQuery(`${p.name} ${p.wardName}`);
      if (!hay.includes(queryNorm)) return false;
    }
    return true;
  });

  return { type: 'FeatureCollection', features };
}

export function filterPois(
  pois: PoiCollection,
  filters: MarketResearchFilters,
): PoiCollection {
  const queryNorm = normalizeQuery(filters.searchQuery || '');
  const features = pois.features.filter((f) => {
    const p = f.properties;
    if (filters.wardCode && p.wardCode !== filters.wardCode) return false;
    if (filters.poiCategories.length > 0 && !filters.poiCategories.includes(p.category)) return false;
    if (filters.dataSourceFilter !== 'all' && p.dataSource !== filters.dataSourceFilter) return false;
    if (queryNorm) {
      const hay = normalizeQuery(`${p.name} ${p.brand ?? ''} ${p.wardName} ${p.subCategory}`);
      if (!hay.includes(queryNorm)) return false;
    }
    return true;
  });

  return { type: 'FeatureCollection', features };
}

export function filterCompanies(
  companies: CompanyCollection,
  filters: MarketResearchFilters,
): CompanyCollection {
  const queryNorm = normalizeQuery(filters.searchQuery || '');
  const features = companies.features.filter((f) => {
    const p = f.properties;
    if (filters.wardCode && p.wardCode !== filters.wardCode) return false;
    if (
      filters.companyIndustries.length > 0 &&
      !filters.companyIndustries.includes(p.industry)
    ) {
      return false;
    }
    if (
      filters.employeeBands.length > 0 &&
      (!p.employeeBand || !filters.employeeBands.includes(p.employeeBand))
    ) {
      return false;
    }
    if (filters.dataSourceFilter !== 'all' && p.dataSource !== filters.dataSourceFilter) return false;
    if (queryNorm) {
      const hay = normalizeQuery(`${p.name} ${p.taxCode} ${p.wardName}`);
      if (!hay.includes(queryNorm)) return false;
    }
    return true;
  });

  return { type: 'FeatureCollection', features };
}

// ── Index Builders ──────────────────────────────────────────────────────────
export function buildDemographicIndex(
  demographics: WardDemographicMetric[],
): Map<string, WardDemographicMetric> {
  const map = new Map<string, WardDemographicMetric>();
  for (const item of demographics) {
    map.set(item.code, item);
  }
  return map;
}

export function buildWardIndex(
  wards: WardBoundaryCollection,
): Map<string, WardBoundaryCollection['features'][number]> {
  const map = new Map<string, WardBoundaryCollection['features'][number]>();
  for (const wf of wards.features) {
    map.set(wf.properties.code, wf);
  }
  return map;
}

function emptyRoadCounts(): Record<RoadClass, number> {
  return ALL_ROAD_CLASSES.reduce(
    (acc, key) => {
      acc[key] = 0;
      return acc;
    },
    {} as Record<RoadClass, number>,
  );
}

function emptyPoiCounts(): Record<PoiCategory, number> {
  return ALL_POI_CATEGORIES.reduce(
    (acc, key) => {
      acc[key] = 0;
      return acc;
    },
    {} as Record<PoiCategory, number>,
  );
}

function emptyIndustryCounts(): Record<CompanyIndustry, number> {
  return ALL_COMPANY_INDUSTRIES.reduce(
    (acc, key) => {
      acc[key] = 0;
      return acc;
    },
    {} as Record<CompanyIndustry, number>,
  );
}

function emptyBandCounts(): Record<CompanyEmployeeBand, number> {
  return ALL_EMPLOYEE_BANDS.reduce(
    (acc, key) => {
      acc[key] = 0;
      return acc;
    },
    {} as Record<CompanyEmployeeBand, number>,
  );
}

// ── Summary Aggregators ─────────────────────────────────────────────────────
export function computeProvinceSummary(
  datasets: Pick<
    AllMarketDatasets,
    'province' | 'wards' | 'roads' | 'pois' | 'wardDemographics' | 'companies'
  >,
): ProvinceSummaryMetrics {
  const provFeature = datasets.province.features[0];
  const provCode = provFeature?.properties.code ?? '';
  const demoIndex = buildDemographicIndex(datasets.wardDemographics);
  const provDemo = demoIndex.get(provCode) ?? null;

  const roadCountsByClass = emptyRoadCounts();
  let totalRoadLengthKm = 0;
  for (const r of datasets.roads.features) {
    roadCountsByClass[r.properties.roadClass] =
      (roadCountsByClass[r.properties.roadClass] ?? 0) + 1;
    totalRoadLengthKm += r.properties.lengthKm ?? 0;
  }

  const poiCountsByCategory = emptyPoiCounts();
  let officialPoiCount = 0;
  let mockPoiCount = 0;
  for (const p of datasets.pois.features) {
    poiCountsByCategory[p.properties.category] =
      (poiCountsByCategory[p.properties.category] ?? 0) + 1;
    if (p.properties.dataSource === 'official') officialPoiCount++;
    else mockPoiCount++;
  }

  const companyCountsByIndustry = emptyIndustryCounts();
  const companyCountsByBand = emptyBandCounts();
  for (const c of datasets.companies.features) {
    companyCountsByIndustry[c.properties.industry] =
      (companyCountsByIndustry[c.properties.industry] ?? 0) + 1;
    const band = c.properties.employeeBand;
    if (band) {
      companyCountsByBand[band] = (companyCountsByBand[band] ?? 0) + 1;
    }
  }

  const topWardsByPopulation = datasets.wardDemographics
    .filter((d) => d.level === 'ward' && typeof d.population === 'number')
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0))
    .slice(0, 8)
    .map((d) => ({
      code: d.code,
      name: d.name,
      population: d.population ?? 0,
      density: d.density ?? 0,
    }));

  const topWardsByDensity = datasets.wardDemographics
    .filter((d) => d.level === 'ward' && typeof d.density === 'number')
    .sort((a, b) => (b.density ?? 0) - (a.density ?? 0))
    .slice(0, 8)
    .map((d) => ({
      code: d.code,
      name: d.name,
      population: d.population ?? 0,
      density: d.density ?? 0,
    }));

  return {
    code: provCode,
    name: provFeature?.properties.name ?? '',
    areaKm2: provFeature?.properties.areaKm2 ?? 0,
    wardCount: datasets.wards.features.length,
    demographics: provDemo,
    totalRoads: datasets.roads.features.length,
    totalRoadLengthKm: Number(totalRoadLengthKm.toFixed(1)),
    roadCountsByClass,
    totalPois: datasets.pois.features.length,
    officialPoiCount,
    mockPoiCount,
    poiCountsByCategory,
    totalCompanies: datasets.companies.features.length,
    companyCountsByIndustry,
    companyCountsByBand,
    topWardsByPopulation,
    topWardsByDensity,
  };
}

export function computeWardSummary(
  wardCode: string,
  datasets: Pick<
    AllMarketDatasets,
    'wards' | 'roads' | 'pois' | 'wardDemographics' | 'companies'
  >,
): WardSummaryMetrics | null {
  const wf = datasets.wards.features.find((w) => w.properties.code === wardCode);
  if (!wf) return null;

  const demoIndex = buildDemographicIndex(datasets.wardDemographics);
  const demo = demoIndex.get(wardCode) ?? null;

  const roadCountsByClass = emptyRoadCounts();
  let roadCount = 0;
  let roadLengthKm = 0;
  for (const r of datasets.roads.features) {
    if (r.properties.wardCode !== wardCode) continue;
    roadCount++;
    roadLengthKm += r.properties.lengthKm ?? 0;
    roadCountsByClass[r.properties.roadClass] =
      (roadCountsByClass[r.properties.roadClass] ?? 0) + 1;
  }

  const poiCountsByCategory = emptyPoiCounts();
  let poiCount = 0;
  for (const p of datasets.pois.features) {
    if (p.properties.wardCode !== wardCode) continue;
    poiCount++;
    poiCountsByCategory[p.properties.category] =
      (poiCountsByCategory[p.properties.category] ?? 0) + 1;
  }

  const companyCountsByIndustry = emptyIndustryCounts();
  const companyCountsByBand = emptyBandCounts();
  let companyCount = 0;
  for (const c of datasets.companies.features) {
    if (c.properties.wardCode !== wardCode) continue;
    companyCount++;
    companyCountsByIndustry[c.properties.industry] =
      (companyCountsByIndustry[c.properties.industry] ?? 0) + 1;
    const band = c.properties.employeeBand;
    if (band) {
      companyCountsByBand[band] = (companyCountsByBand[band] ?? 0) + 1;
    }
  }

  return {
    code: wf.properties.code,
    name: wf.properties.name,
    unitType: wf.properties.unitType,
    areaKm2: wf.properties.areaKm2,
    demographics: demo,
    roadCount,
    roadLengthKm: Number(roadLengthKm.toFixed(2)),
    roadCountsByClass,
    poiCount,
    poiCountsByCategory,
    companyCount,
    companyCountsByIndustry,
    companyCountsByBand,
  };
}
