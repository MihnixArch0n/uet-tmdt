import type { DemographicMetric, EcommerceMetric } from '@/types/market';

export interface SiteScoringDatasets {
  poisGeoJson: GeoJSON.FeatureCollection | null;
  demographics: DemographicMetric[];
  ecommerce: EcommerceMetric[];
  boundaries: GeoJSON.FeatureCollection[]; // Ordered finest-first: [wards, districts, provinces]
}

let cachedPois: GeoJSON.FeatureCollection | null = null;
let cachedDemographics: DemographicMetric[] | null = null;
let cachedEcommerce: EcommerceMetric[] | null = null;
let cachedBoundaries: GeoJSON.FeatureCollection[] | null = null;
let inFlightDatasets: Promise<SiteScoringDatasets> | null = null;

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadCachedPois(): Promise<GeoJSON.FeatureCollection | null> {
  if (cachedPois) return cachedPois;
  const data = await fetchJsonSafe<GeoJSON.FeatureCollection>('/data/pois.geojson');
  if (data && Array.isArray(data.features)) {
    cachedPois = data;
    return cachedPois;
  }
  return null;
}

export async function loadCachedDemographicsList(): Promise<DemographicMetric[]> {
  if (cachedDemographics) return cachedDemographics;
  const data = await fetchJsonSafe<DemographicMetric[]>('/data/demographics.json');
  if (Array.isArray(data)) {
    cachedDemographics = data;
    return cachedDemographics;
  }
  return [];
}

export async function loadCachedEcommerceList(): Promise<EcommerceMetric[]> {
  if (cachedEcommerce) return cachedEcommerce;
  const data = await fetchJsonSafe<EcommerceMetric[]>('/data/ecommerce.json');
  if (Array.isArray(data)) {
    cachedEcommerce = data;
    return cachedEcommerce;
  }
  return [];
}

/**
 * Loads available Layer 1 boundary GeoJSONs ordered finest-first:
 * wards -> districts -> provinces (with fallback to provinces_sample.geojson).
 */
export async function loadCachedBoundaryHierarchy(): Promise<
  GeoJSON.FeatureCollection[]
> {
  if (cachedBoundaries) return cachedBoundaries;

  const [wards, districts, provinces] = await Promise.all([
    fetchJsonSafe<GeoJSON.FeatureCollection>('/data/boundaries/wards.geojson'),
    fetchJsonSafe<GeoJSON.FeatureCollection>('/data/boundaries/districts.geojson'),
    fetchJsonSafe<GeoJSON.FeatureCollection>('/data/boundaries/provinces.geojson'),
  ]);

  let resolvedProvinces = provinces;
  if (!resolvedProvinces || !Array.isArray(resolvedProvinces.features)) {
    resolvedProvinces = await fetchJsonSafe<GeoJSON.FeatureCollection>(
      '/data/boundaries/provinces_sample.geojson'
    );
  }

  const ordered = [wards, districts, resolvedProvinces].filter(
    (col): col is GeoJSON.FeatureCollection =>
      Boolean(col && Array.isArray(col.features) && col.features.length > 0)
  );

  if (ordered.length > 0) {
    cachedBoundaries = ordered;
  }
  return ordered;
}

/**
 * Loads and caches all 4 data layers needed for client-side 3-Concentric-Ring scoring.
 * Never stores heavy GeoJSON payloads inside Zustand.
 */
export async function loadSiteScoringDatasets(): Promise<SiteScoringDatasets> {
  if (
    cachedPois &&
    cachedDemographics &&
    cachedEcommerce &&
    cachedBoundaries
  ) {
    return {
      poisGeoJson: cachedPois,
      demographics: cachedDemographics,
      ecommerce: cachedEcommerce,
      boundaries: cachedBoundaries,
    };
  }

  if (!inFlightDatasets) {
    inFlightDatasets = Promise.all([
      loadCachedPois(),
      loadCachedDemographicsList(),
      loadCachedEcommerceList(),
      loadCachedBoundaryHierarchy(),
    ])
      .then(([poisGeoJson, demographics, ecommerce, boundaries]) => ({
        poisGeoJson,
        demographics,
        ecommerce,
        boundaries,
      }))
      .finally(() => {
        inFlightDatasets = null;
      });
  }

  return inFlightDatasets;
}

export function clearSiteDataCache(): void {
  cachedPois = null;
  cachedDemographics = null;
  cachedEcommerce = null;
  cachedBoundaries = null;
  inFlightDatasets = null;
}
