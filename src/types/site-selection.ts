import type { PoiCategory } from '@/types/market';

export type SiteSlot = 'A' | 'B';

export type ReverseGeocodeStatus = 'idle' | 'loading' | 'resolved' | 'fallback';

export interface SiteAddressState {
  status: ReverseGeocodeStatus;
  text: string | null;
}

export interface NearestPoiMatch {
  id: string;
  name: string;
  category: PoiCategory;
  coordinates: [number, number];
  distanceKm: number;
  address?: string;
}

export type SiteComparisonMetricKey =
  | 'suitabilityScore'
  | 'estimatedPopulation'
  | 'companyCount'
  | 'businessDensity'
  | 'roadLengthKm'
  | 'logisticsHubCount'
  | 'competitorCount';

export interface SiteComparisonMetricDelta {
  key: SiteComparisonMetricKey;
  valueA: number;
  valueB: number;
  delta: number;
  winner: 'A' | 'B' | 'tie';
  lowerIsBetter?: boolean;
}

export interface SiteComparisonSummary {
  metrics: SiteComparisonMetricDelta[];
  scoreDelta: number;
  overallWinner: 'A' | 'B' | 'tie';
  excludedA: boolean;
  excludedB: boolean;
}

export type SitePresetId =
  | 'default'
  | 'o2o_showroom'
  | 'last_mile_logistics'
  | 'custom';

export interface SiteWeights {
  population: number;       // w1, range [0, 1], default 0.35
  businessDensity: number;  // w2, range [0, 1], default 0.25
  logistics: number;        // w3, range [0, 1], default 0.25
  competition: number;      // w4, range [0, 1], default 0.15 (penalty)
}

export interface RingBreakdown {
  ring: 1 | 2 | 3;
  minKm: number;                  // 0 | 1 | 2
  maxKm: number;                  // 1 | 2 | 3
  areaKm2: number;                // pi | 3*pi | 5*pi
  estimatedPopulation: number;    // area-overlap weighted population in ring
  logisticsCount: number;         // logistics POIs in ring
  competitorCount: number;        // retail POIs in ring
  companyCount: number;           // companies in ring
  roadLengthKm: number;           // road km inside ring
  roadSegmentsCount: number;      // unique road segments intersecting ring
  decayPopulationWeight: number;  // 1.0 | 0.7 | 0.4
  decayBusinessWeight: number;    // 1.0 | 0.7 | 0.4
  decayLogisticsWeight: number;   // 1.0 | 0.6 | 0.3
  decayCompetitionWeight: number; // 1.0 | 0.5 | 0.2
}

export interface NormalizedSiteFactors {
  rawAdjustedPopulation: number;
  rawAdjustedBusiness: number; // decayed companies per km² across the 3km buffer
  rawAdjustedLogistics: number;
  rawAdjustedCompetition: number;
  dNorm: number; // [0, 100]
  bNorm: number; // [0, 100]
  lNorm: number; // [0, 100]
  cNorm: number; // [0, 100]
}

export interface ConcentricSiteAnalysisResult {
  center: [number, number];
  radiusKm: number;
  estimatedPopulation: number;
  competitorCount: number;
  logisticsHubCount: number;
  companyCount: number;
  roadLengthKm: number;
  roadSegmentsCount: number;
  businessDensity: number; // companies per km² across the 3km buffer
  suitabilityScore: number;
  isExclusionTriggered: boolean; // true when estimatedPopulation < 5000
  resolvedRegionCode: string | null;
  resolvedRegionName: string | null;
  resolvedRegionNameEn?: string | null;
  resolvedDensity: number | null;
  rings: [RingBreakdown, RingBreakdown, RingBreakdown];
  normalized: NormalizedSiteFactors;
  weights: SiteWeights;
  recommendations: string[];
  nearestLogistics?: NearestPoiMatch | null;
  nearestCompetitor?: NearestPoiMatch | null;
}

export const MIN_POPULATION_THRESHOLD = 5_000;
export const SITE_EVALUATION_RADIUS_KM = 3;

/**
 * Min-Max normalization bounds calibrated for single-province ward scale (e.g., Thành phố Huế).
 */
export const SITE_SCORING_BOUNDS = {
  population: { min: 5_000, max: 120_000 },
  businessDensity: { min: 0, max: 8 },
  logistics: { min: 0, max: 6 },
  competition: { min: 0, max: 8 },
} as const;

export const RING_CONFIGS: ReadonlyArray<{
  ring: 1 | 2 | 3;
  minKm: number;
  maxKm: number;
  areaKm2: number;
  decayPopulationWeight: number;
  decayBusinessWeight: number;
  decayLogisticsWeight: number;
  decayCompetitionWeight: number;
}> = [
  {
    ring: 1,
    minKm: 0,
    maxKm: 1,
    areaKm2: Math.PI * 1,
    decayPopulationWeight: 1.0,
    decayBusinessWeight: 1.0,
    decayLogisticsWeight: 1.0,
    decayCompetitionWeight: 1.0,
  },
  {
    ring: 2,
    minKm: 1,
    maxKm: 2,
    areaKm2: Math.PI * (4 - 1),
    decayPopulationWeight: 0.7,
    decayBusinessWeight: 0.7,
    decayLogisticsWeight: 0.6,
    decayCompetitionWeight: 0.5,
  },
  {
    ring: 3,
    minKm: 2,
    maxKm: 3,
    areaKm2: Math.PI * (9 - 4),
    decayPopulationWeight: 0.4,
    decayBusinessWeight: 0.4,
    decayLogisticsWeight: 0.3,
    decayCompetitionWeight: 0.2,
  },
];

export const DEFAULT_SITE_WEIGHTS: SiteWeights = {
  population: 0.35,
  businessDensity: 0.25,
  logistics: 0.25,
  competition: 0.15,
};

export const SITE_WEIGHT_PRESETS: Record<
  Exclude<SitePresetId, 'custom'>,
  SiteWeights
> = {
  default: { ...DEFAULT_SITE_WEIGHTS },
  o2o_showroom: {
    population: 0.35,
    businessDensity: 0.30,
    logistics: 0.20,
    competition: 0.20,
  },
  last_mile_logistics: {
    population: 0.30,
    businessDensity: 0.20,
    logistics: 0.45,
    competition: 0.05,
  },
};
