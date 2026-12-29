import {
  clearMarketDataCache,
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

/**
 * Loads and caches only the 6 GIS layers needed for client-side 3-Concentric-Ring
 * scoring (without fetching `search_index.json`), reusing `src/lib/marketData.ts`.
 * Fails fast if required ward boundaries or demographics fail to load or are empty;
 * optional layers degrade gracefully to `null`.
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

  const [
    wardsResult,
    demographicsResult,
    poisResult,
    companiesResult,
    roadsResult,
    provinceResult,
  ] = await Promise.allSettled([
    loadWardBoundaries(),
    loadWardDemographics(),
    loadPois(),
    loadCompanies(),
    loadRoads(),
    loadProvinceBoundary(),
  ]);

  if (wardsResult.status === 'rejected') {
    const reason =
      wardsResult.reason instanceof Error
        ? wardsResult.reason.message
        : String(wardsResult.reason);
    throw new Error(`Failed to load required ward boundaries: ${reason}`);
  }
  const wards = wardsResult.value;
  if (!wards || !Array.isArray(wards.features) || wards.features.length === 0) {
    throw new Error('Failed to load required ward boundaries: dataset is empty');
  }

  if (demographicsResult.status === 'rejected') {
    const reason =
      demographicsResult.reason instanceof Error
        ? demographicsResult.reason.message
        : String(demographicsResult.reason);
    throw new Error(`Failed to load required ward demographics: ${reason}`);
  }
  const demographics = demographicsResult.value;
  if (!Array.isArray(demographics) || demographics.length === 0) {
    throw new Error('Failed to load required ward demographics: dataset is empty');
  }

  const poisGeoJson = poisResult.status === 'fulfilled' ? poisResult.value : null;
  const companiesGeoJson =
    companiesResult.status === 'fulfilled' ? companiesResult.value : null;
  const roadsGeoJson = roadsResult.status === 'fulfilled' ? roadsResult.value : null;
  const provinceGeoJson =
    provinceResult.status === 'fulfilled' ? provinceResult.value : null;

  const boundaries: SiteBoundaryCollection[] = [wards, provinceGeoJson].filter(
    (col): col is SiteBoundaryCollection =>
      Boolean(col && Array.isArray(col.features) && col.features.length > 0),
  );

  return {
    poisGeoJson,
    companiesGeoJson,
    roadsGeoJson,
    demographics,
    wardsGeoJson: wards,
    provinceGeoJson,
    boundaries,
  };
}

export function clearSiteDataCache(): void {
  clearMarketDataCache();
}
