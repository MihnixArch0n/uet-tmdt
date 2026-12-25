import {
  clearMarketDataCache,
  loadAllMarketDatasets,
  loadCompanies,
  loadPois,
  loadProvinceBoundary,
  loadRoads,
  loadWardBoundaries,
  loadWardDemographics,
} from '@/lib/marketData';
import type {
  CompanyCollection,
  PoiCollection,
  ProvinceBoundaryCollection,
  RoadCollection,
  WardBoundaryCollection,
  WardDemographicMetric,
} from '@/types/market';

export type SiteBoundaryCollection =
  | WardBoundaryCollection
  | ProvinceBoundaryCollection;

export interface SiteScoringDatasets {
  poisGeoJson: PoiCollection | null;
  companiesGeoJson: CompanyCollection | null;
  roadsGeoJson: RoadCollection | null;
  demographics: WardDemographicMetric[];
  wardsGeoJson: WardBoundaryCollection | null;
  provinceGeoJson: ProvinceBoundaryCollection | null;
  boundaries: SiteBoundaryCollection[]; // Ordered finest-first: [wards, province]
}

export async function loadCachedPois(): Promise<PoiCollection | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  return loadPois().catch(() => null);
}

export async function loadCachedCompanies(): Promise<CompanyCollection | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  return loadCompanies().catch(() => null);
}

export async function loadCachedRoads(): Promise<RoadCollection | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  return loadRoads().catch(() => null);
}

export async function loadCachedDemographicsList(): Promise<WardDemographicMetric[]> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return [];
  return loadWardDemographics().catch(() => []);
}

export async function loadDemographicsIndex(): Promise<
  Record<string, WardDemographicMetric>
> {
  const rows = await loadCachedDemographicsList();
  const idx: Record<string, WardDemographicMetric> = {};
  for (const row of rows) {
    if (row?.code) idx[row.code] = row;
  }
  return idx;
}

export async function loadCachedBoundaryHierarchy(): Promise<
  SiteBoundaryCollection[]
> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return [];
  const [wards, province] = await Promise.all([
    loadWardBoundaries().catch(() => null),
    loadProvinceBoundary().catch(() => null),
  ]);
  return [wards, province].filter(
    (col): col is SiteBoundaryCollection =>
      Boolean(col && Array.isArray(col.features) && col.features.length > 0),
  );
}

/**
 * Loads and caches all 6 data layers needed for client-side 3-Concentric-Ring scoring
 * by reusing the centralized loader in `src/lib/marketData.ts`.
 * Never stores heavy GeoJSON payloads inside Zustand.
 */
export async function loadSiteScoringDatasets(): Promise<SiteScoringDatasets> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return {
      poisGeoJson: null,
      companiesGeoJson: null,
      roadsGeoJson: null,
      demographics: [],
      wardsGeoJson: null,
      provinceGeoJson: null,
      boundaries: [],
    };
  }

  try {
    const all = await loadAllMarketDatasets();
    const boundaries: SiteBoundaryCollection[] = [
      all.wards,
      all.province,
    ].filter(
      (col): col is SiteBoundaryCollection =>
        Boolean(col && Array.isArray(col.features) && col.features.length > 0),
    );

    return {
      poisGeoJson: all.pois,
      companiesGeoJson: all.companies,
      roadsGeoJson: all.roads,
      demographics: all.wardDemographics,
      wardsGeoJson: all.wards,
      provinceGeoJson: all.province,
      boundaries,
    };
  } catch {
    return {
      poisGeoJson: null,
      companiesGeoJson: null,
      roadsGeoJson: null,
      demographics: [],
      wardsGeoJson: null,
      provinceGeoJson: null,
      boundaries: [],
    };
  }
}

export function clearSiteDataCache(): void {
  clearMarketDataCache();
}
