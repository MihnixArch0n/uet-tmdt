import type { UIMessage } from 'ai';
import type {
  AdminLevel,
  EbiSubIndices,
  HotCategory,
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
 * Provenance classification enforcing transparent official vs. estimated vs. missing distinction.
 */
export type DataProvenance = 'official' | 'estimated' | 'missing';

/**
 * Layer 2 demographic indicators with strict null-safety (never coerced to 0).
 */
export interface ConsultationDemographics {
  areaKm2?: number | null;
  population: number | null;
  density: number | null;
  genderRatio: { male: number | null; female: number | null } | null;
  ageGroups: {
    under18: number | null;
    genZ: number | null;
    workingAge: number | null;
    above45: number | null;
  } | null;
  urbanizationRate: number | null;
  provenance: DataProvenance;
  estimatedFields?: string[];
}

/**
 * Layer 3 e-commerce & purchasing power indicators with strict null-safety.
 */
export interface ConsultationEcommerce {
  ebiScore: number | null;
  ebiRank?: number | null;
  ebiSubIndices?: EbiSubIndices | null;
  avgMonthlyIncome: number | null;
  totalRetailSales?: number | null;
  monthlyOnlineOrders: number | null;
  avgOrderValue: number | null;
  topCategories: HotCategory[] | null;
  provenance: DataProvenance;
  estimatedFields?: string[];
}

export type ConsultationEcommerceContext = ConsultationEcommerce;

/**
 * Layer 4 logistics & retail POI coverage summary.
 */
export interface ConsultationPoiSummary {
  logisticsCount: number | null;
  retailCount: number | null;
  hasPoiCoverage: boolean;
  provenance: DataProvenance;
}

/**
 * Assembled 4-layer regional context sent to /api/analyze as quantitative grounding.
 */
export interface ConsultationRegionContext {
  code: string;
  name: string;
  level: AdminLevel;
  parentCode?: string;
  parentProvinceName?: string;
  areaKm2?: number | null;
  unitType?: WardUnitType;
  isWardParentReference?: boolean;
  isNationalFallback: boolean;
  demographics: ConsultationDemographics;
  ecommerce: ConsultationEcommerce;
  poiSummary: ConsultationPoiSummary;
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
  suitabilityScore: number;
  isExclusionTriggered: boolean;
}

/**
 * Client-side 3-Concentric-Ring Site Evaluation context including spatial containment & toggle state.
 */
export interface SiteEvaluationContext extends SiteEvaluationPayload {
  isWithinSelectedRegion: boolean;
  attached: boolean;
}

export interface ConsultantMessageMetadata {
  modelId: string;
  modelLabel: string;
  isFallback: boolean;
  fallbackFrom?: string;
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
