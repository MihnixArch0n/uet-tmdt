import type { Language } from '@/lib/i18n/translations';
import { loadSiteScoringDatasets } from '@/lib/siteDataCache';
import { analyzeSiteBuffer } from '@/lib/spatial';
import type { PoiCollection } from '@/types/market';
import {
  type ConcentricSiteAnalysisResult,
  SITE_EVALUATION_RADIUS_KM,
  type SiteWeights,
} from '@/types/site-selection';

export interface EvaluateSiteOptions {
  weights: SiteWeights;
  locale: Language;
  fallbackPois?: PoiCollection | null;
  shouldCancel?: () => boolean;
}

/**
 * Evaluates a candidate `[lng, lat]` location using the 3-Concentric-Ring model
 * over all 6 active layers (wards, demographics, roads, POIs, companies).
 */
export async function evaluateSiteAtCoordinates(
  coords: [number, number],
  options: EvaluateSiteOptions,
): Promise<ConcentricSiteAnalysisResult | null> {
  const [lng, lat] = coords;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) {
    return null;
  }

  const datasets = await loadSiteScoringDatasets();
  if (options.shouldCancel?.()) return null;

  return analyzeSiteBuffer(
    [lng, lat],
    SITE_EVALUATION_RADIUS_KM,
    datasets.poisGeoJson ?? options.fallbackPois ?? null,
    {
      poisGeoJson: datasets.poisGeoJson ?? options.fallbackPois ?? null,
      companiesGeoJson: datasets.companiesGeoJson,
      roadsGeoJson: datasets.roadsGeoJson,
      demographics: datasets.demographics,
      boundaries: datasets.boundaries,
      weights: options.weights,
      locale: options.locale,
    },
  );
}
