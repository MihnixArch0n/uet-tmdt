import type { DemographicMetric, EcommerceMetric } from '@/types/market';

export interface SiteScoringDatasets {
  poisGeoJson: GeoJSON.FeatureCollection | null;
  demographics: DemographicMetric[];
  ecommerce: EcommerceMetric[];
  boundaries: GeoJSON.FeatureCollection[]; // Ordered finest-first: [wards, districts, provinces]
}

let cachedPois: GeoJSON.FeatureCollection | null = null;
let cachedDemographics: DemographicMetric[] | null = null;
let cachedDemographicsIndex: Record<string, DemographicMetric> | null = null;
let cachedEcommerce: EcommerceMetric[] | null = null;
let cachedBoundaries: GeoJSON.FeatureCollection[] | null = null;

let inFlightPois: Promise<GeoJSON.FeatureCollection | null> | null = null;
let inFlightDemographics: Promise<DemographicMetric[]> | null = null;
let inFlightEcommerce: Promise<EcommerceMetric[]> | null = null;
let inFlightBoundaries: Promise<GeoJSON.FeatureCollection[]> | null = null;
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
  if (inFlightPois) return inFlightPois;

  inFlightPois = fetchJsonSafe<GeoJSON.FeatureCollection>('/data/pois.geojson')
    .then((data) => {
      if (data && Array.isArray(data.features)) {
        cachedPois = data;
        return cachedPois;
      }
      return null;
    })
    .finally(() => {
      inFlightPois = null;
    });

  return inFlightPois;
}

export async function loadCachedDemographicsList(): Promise<DemographicMetric[]> {
  if (cachedDemographics) return cachedDemographics;
  if (inFlightDemographics) return inFlightDemographics;

  inFlightDemographics = fetchJsonSafe<DemographicMetric[]>('/data/demographics.json')
    .then((data) => {
      if (Array.isArray(data)) {
        cachedDemographics = data;
        return cachedDemographics;
      }
      return [];
    })
    .finally(() => {
      inFlightDemographics = null;
    });

  return inFlightDemographics;
}

export async function loadDemographicsIndex(): Promise<
  Record<string, DemographicMetric>
> {
  if (cachedDemographicsIndex) return cachedDemographicsIndex;
  const rows = await loadCachedDemographicsList();
  const idx: Record<string, DemographicMetric> = {};
  for (const row of rows) {
    if (row?.code) idx[row.code] = row;
  }
  if (rows.length > 0) {
    cachedDemographicsIndex = idx;
  }
  return idx;
}

export async function loadCachedEcommerceList(): Promise<EcommerceMetric[]> {
  if (cachedEcommerce) return cachedEcommerce;
  if (inFlightEcommerce) return inFlightEcommerce;

  inFlightEcommerce = fetchJsonSafe<EcommerceMetric[]>('/data/ecommerce.json')
    .then((data) => {
      if (Array.isArray(data)) {
        cachedEcommerce = data;
        return cachedEcommerce;
      }
      return [];
    })
    .finally(() => {
      inFlightEcommerce = null;
    });

  return inFlightEcommerce;
}

/**
 * Loads available Layer 1 boundary GeoJSONs ordered finest-first:
 * wards -> districts -> provinces (with fallback to provinces_sample.geojson).
 */
export async function loadCachedBoundaryHierarchy(): Promise<
  GeoJSON.FeatureCollection[]
> {
  if (cachedBoundaries) return cachedBoundaries;
  if (inFlightBoundaries) return inFlightBoundaries;

  inFlightBoundaries = (async () => {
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
  })().finally(() => {
    inFlightBoundaries = null;
  });

  return inFlightBoundaries;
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
  cachedDemographicsIndex = null;
  cachedEcommerce = null;
  cachedBoundaries = null;
  inFlightPois = null;
  inFlightDemographics = null;
  inFlightEcommerce = null;
  inFlightBoundaries = null;
  inFlightDatasets = null;
}
