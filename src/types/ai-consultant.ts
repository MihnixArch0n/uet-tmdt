import type { UIMessage } from 'ai';
import type {
  CompanyEmployeeBand,
  CompanyIndustry,
  PoiCategory,
  RoadClass,
  WardUnitType,
} from '@/types/market';

/**
 * Target business scenario governing AI consultation framing and suggested follow-ups.
 */
export type BusinessScenario =
  | 'o2o_showroom'
  | 'sme_retail'
  | 'last_mile_logistics';

/**
 * Provenance classification enforcing transparent official vs. mock vs. missing distinction.
 */
export type DataProvenance = 'official' | 'mock' | 'missing';

/**
 * Layer 5 ward/province demographic indicators with strict null-safety (never coerced to 0).
 */
export interface ConsultationDemographics {
  areaKm2?: number | null;
  population: number | null;
  density: number | null;
  households: number | null;
  genderRatio: { male: number | null; female: number | null } | null;
  ageGroups: {
    age0To14: number | null;
    age15To64: number | null;
    age65Plus: number | null;
  } | null;
  urbanizationRate: number | null;
  avgMonthlyIncome: number | null;
  provenance: DataProvenance;
}

/**
 * Layer 6 business ecosystem summary (companies by industry & employee band).
 */
export interface ConsultationCompanySummary {
  totalCompanies: number;
  byIndustry: Record<CompanyIndustry, number>;
  byEmployeeBand: Record<CompanyEmployeeBand, number>;
  provenance: DataProvenance;
}

/**
 * Layer 4 POI coverage summary across all 6 market categories.
 */
export interface ConsultationPoiSummary {
  totalPois: number;
  byCategory: Record<PoiCategory, number>;
  logisticsCount: number;
  retailCount: number;
  hasPoiCoverage: boolean;
  officialCount?: number;
  mockCount?: number;
  provenance: DataProvenance;
}

/**
 * Layer 3 road network summary.
 */
export interface ConsultationRoadSummary {
  totalSegments: number;
  totalLengthKm: number;
  byClass: Record<RoadClass, number>;
  provenance: DataProvenance;
}

/**
 * Assembled 6-layer single-province context sent to /api/analyze as quantitative grounding.
 */
export interface ConsultationRegionContext {
  code: string;
  name: string;
  level: 'province' | 'ward';
  areaKm2?: number | null;
  unitType?: WardUnitType;
  parentProvinceName?: string;
  demographics: ConsultationDemographics;
  companySummary: ConsultationCompanySummary;
  poiSummary: ConsultationPoiSummary;
  roadSummary: ConsultationRoadSummary;
}

/**
 * Payload shape for 3-Concentric-Ring Site Evaluation sent to /api/analyze when attached.
 */
export interface SiteEvaluationPayload {
  center: [number, number];
  radiusKm: number;
  estimatedPopulation: number;
  competitorCount: number;
  logisticsHubCount: number;
  companyCount: number;
  roadLengthKm: number;
  roadSegmentsCount: number;
  businessDensity: number;
  suitabilityScore: number;
  isExclusionTriggered: boolean;
  resolvedAddress?: string | null;
  resolvedRegionName?: string | null;
}

export interface SiteComparisonPayload {
  siteA: SiteEvaluationPayload;
  siteB: SiteEvaluationPayload;
}

/**
 * Client-side 3-Concentric-Ring Site Evaluation context including spatial containment & toggle state.
 */
export interface SiteEvaluationContext extends SiteEvaluationPayload {
  isWithinSelectedRegion: boolean;
  attached: boolean;
}

export type GuardrailBlockReason = 'off_topic' | 'prompt_injection';

export interface ConsultantMessageMetadata {
  modelId: string;
  modelLabel: string;
  isFallback: boolean;
  fallbackFrom?: string;
  isGuardrail?: boolean;
  attemptIndex: number;
}

export type ConsultantUIMessage = UIMessage<ConsultantMessageMetadata>;

export type AnalyzeMode = 'report' | 'followup';

export type AiServerMode = 'mock' | 'live';

export type MockOutcome =
  | 'success'
  | 'model_failover'
  | 'service_error'
  | 'rate_limited'
  | 'unconfigured'
  | 'timeout';

export type SessionKey = string;

export type ConsultationStatus =
  | 'idle'
  | 'streaming'
  | 'completed'
  | 'stopped'
  | 'fallback'
  | 'error';

export type FallbackReason =
  | 'auth_required'
  | 'offline'
  | 'unconfigured'
  | 'timeout'
  | 'rate_limited'
  | 'service_error';

export interface FailedFollowUpState {
  question: string;
  errorMessage: string;
  retryAfterSeconds?: number;
}

/**
 * Temporary browser-session consultation state keyed by (region, scenario, language, siteEvaluation).
 */
export interface ConsultationSession {
  key: SessionKey;
  status: ConsultationStatus;
  messages: ConsultantUIMessage[];
  fallbackReport: string | null;
  fallbackReason: FallbackReason | null;
  retryAfterSeconds: number | null;
  followUpCount: number;
  lastFailedFollowUp: FailedFollowUpState | null;
  interruptedNotice?: string | null;
  updatedAt: number;
}

/**
 * Server in-memory sliding-window rate-limit bucket per client IP.
 */
export interface RateLimitBucket {
  ipKey: string;
  timestamps: number[];
  limit: number;
  windowMs: number;
}
