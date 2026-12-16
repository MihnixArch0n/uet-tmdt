import type { Language } from '@/lib/i18n/translations';
import { loadWardsForProvince } from '@/lib/boundaries';
import { loadSiteScoringDatasets } from '@/lib/siteDataCache';
import { analyzeSiteBuffer, resolveLocationMarketMetrics } from '@/lib/spatial';
import {
  type ConcentricSiteAnalysisResult,
  SITE_EVALUATION_RADIUS_KM,
  type SiteWeights,
} from '@/types/site-selection';

export interface EvaluateSiteOptions {
  weights: SiteWeights;
  locale: Language;
  fallbackPois?: GeoJSON.FeatureCollection | null;
  shouldCancel?: () => boolean;
}

/**
 * Evaluates a candidate `[lng, lat]` location using the 3-Concentric-Ring model,
 * resolving province context and lazy-loading the province's ward boundaries so
 * both direct map clicks and POI popup triggers produce identical ward-level naming.
 */
export async function evaluateSiteAtCoordinates(
  coords: [number, number],
  options: EvaluateSiteOptions
): Promise<ConcentricSiteAnalysisResult | null> {
  const [lng, lat] = coords;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    return null;
  }

  const datasets = await loadSiteScoringDatasets();
  if (options.shouldCancel?.()) return null;

  const provinceMatch = resolveLocationMarketMetrics(
    [lng, lat],
    [],
    [],
    datasets.boundaries
  );

  let boundariesForScoring = datasets.boundaries;
  if (provinceMatch.regionCode && /^\d{2}$/.test(provinceMatch.regionCode)) {
    const provinceWards = await loadWardsForProvince(provinceMatch.regionCode).catch(
      () => null
    );
    if (options.shouldCancel?.()) return null;
    if (provinceWards && provinceWards.features.length > 0) {
      boundariesForScoring = [provinceWards, ...datasets.boundaries];
    }
  }

  return analyzeSiteBuffer(
    [lng, lat],
    SITE_EVALUATION_RADIUS_KM,
    datasets.poisGeoJson ?? options.fallbackPois ?? null,
    {
      demographics: datasets.demographics,
      ecommerce: datasets.ecommerce,
      boundaries: boundariesForScoring,
      weights: options.weights,
      locale: options.locale,
    }
  );
}
