import type { SiteAnalysisResult } from '@/types/market';

export type SitePresetId =
  | 'default'
  | 'o2o_showroom'
  | 'last_mile_logistics'
  | 'custom';

export interface SiteWeights {
  population: number;   // w1, range [0, 1], default 0.35
  ebi: number;          // w2, range [0, 1], default 0.35
  logistics: number;    // w3, range [0, 1], default 0.30
  competition: number;  // w4, range [0, 1], default 0.20 (penalty)
}

export interface RingBreakdown {
  ring: 1 | 2 | 3;
  minKm: number;                  // 0 | 1 | 2
  maxKm: number;                  // 1 | 2 | 3
  areaKm2: number;                // pi | 3*pi | 5*pi
  estimatedPopulation: number;    // raw population in ring
  logisticsCount: number;         // un-decayed logistics POIs in ring
  competitorCount: number;        // un-decayed retail POIs in ring
  decayPopulationWeight: number;  // 1.0 | 0.7 | 0.4
  decayLogisticsWeight: number;   // 1.0 | 0.6 | 0.3
  decayCompetitionWeight: number; // 1.0 | 0.5 | 0.2
}

export interface NormalizedSiteFactors {
  rawAdjustedPopulation: number;
  rawEbiScore: number;
  rawAdjustedLogistics: number;
  rawAdjustedCompetition: number;
  dNorm: number; // [0, 100]
  eNorm: number; // [0, 100]
  lNorm: number; // [0, 100]
  cNorm: number; // [0, 100]
}

export interface ConcentricSiteAnalysisResult extends SiteAnalysisResult {
  isExclusionTriggered: boolean; // true when estimatedPopulation < 5000
  resolvedRegionCode: string | null;
  resolvedRegionName: string | null;
  resolvedRegionNameEn?: string | null;
  resolvedDensity: number | null;
  resolvedEbiScore: number | null;
  rings: [RingBreakdown, RingBreakdown, RingBreakdown];
  normalized: NormalizedSiteFactors;
  weights: SiteWeights;
}

export const MIN_POPULATION_THRESHOLD = 5_000;
export const SITE_EVALUATION_RADIUS_KM = 3;

export const SITE_SCORING_BOUNDS = {
  population: { min: 5_000, max: 500_000 },
  ebi: { min: 0, max: 100 },
  logistics: { min: 0, max: 25 },
  competition: { min: 0, max: 20 },
} as const;

export const RING_CONFIGS: ReadonlyArray<{
  ring: 1 | 2 | 3;
  minKm: number;
  maxKm: number;
  areaKm2: number;
  decayPopulationWeight: number;
  decayLogisticsWeight: number;
  decayCompetitionWeight: number;
}> = [
  {
    ring: 1,
    minKm: 0,
    maxKm: 1,
    areaKm2: Math.PI * 1,
    decayPopulationWeight: 1.0,
    decayLogisticsWeight: 1.0,
    decayCompetitionWeight: 1.0,
  },
  {
    ring: 2,
    minKm: 1,
    maxKm: 2,
    areaKm2: Math.PI * (4 - 1),
    decayPopulationWeight: 0.7,
    decayLogisticsWeight: 0.6,
    decayCompetitionWeight: 0.5,
  },
  {
    ring: 3,
    minKm: 2,
    maxKm: 3,
    areaKm2: Math.PI * (9 - 4),
    decayPopulationWeight: 0.4,
    decayLogisticsWeight: 0.3,
    decayCompetitionWeight: 0.2,
  },
];

export const DEFAULT_SITE_WEIGHTS: SiteWeights = {
  population: 0.35,
  ebi: 0.35,
  logistics: 0.30,
  competition: 0.20,
};

export const SITE_WEIGHT_PRESETS: Record<
  Exclude<SitePresetId, 'custom'>,
  SiteWeights
> = {
  default: { ...DEFAULT_SITE_WEIGHTS },
  o2o_showroom: {
    population: 0.35,
    ebi: 0.40,
    logistics: 0.25,
    competition: 0.25,
  },
  last_mile_logistics: {
    population: 0.35,
    ebi: 0.25,
    logistics: 0.40,
    competition: 0.05,
  },
};
