import { z } from 'zod';
import type {
  AnalyzeMode,
  BusinessScenario,
  ConsultantMessageMetadata,
  ConsultantUIMessage,
  ConsultationRegionContext,
  MockOutcome,
  SiteComparisonPayload,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type { Language } from '@/lib/i18n/translations';

export const MAX_FOLLOWUP_TURNS = 10;
export const MAX_USER_MESSAGES = MAX_FOLLOWUP_TURNS + 1;
export const MAX_TOTAL_MESSAGES = MAX_USER_MESSAGES * 2 + 2;
export const MAX_FOLLOWUP_LENGTH = 500;
export const MAX_ASSISTANT_MESSAGE_LENGTH = 16_000;
export const MAX_ANALYZE_BODY_BYTES = 512 * 1024;

export const businessScenarioSchema = z.enum([
  'o2o_showroom',
  'sme_retail',
  'last_mile_logistics',
]);

export const dataProvenanceSchema = z.enum(['official', 'mock', 'missing']);

export const adminScopeLevelSchema = z.enum(['province', 'ward']);

export const wardUnitTypeSchema = z.enum(['Phường', 'Xã', 'Đặc khu']);

const nonNegativeInt = z.number().finite().int().nonnegative();

export const consultationDemographicsSchema = z.object({
  areaKm2: z.number().finite().nonnegative().nullable().optional(),
  population: z.number().finite().nonnegative().nullable(),
  density: z.number().finite().nonnegative().nullable(),
  households: z.number().finite().nonnegative().nullable(),
  genderRatio: z
    .object({
      male: z.number().finite().min(0).max(100).nullable(),
      female: z.number().finite().min(0).max(100).nullable(),
    })
    .nullable(),
  ageGroups: z
    .object({
      under18: z.number().finite().min(0).max(100).nullable(),
      genZ: z.number().finite().min(0).max(100).nullable(),
      workingAge: z.number().finite().min(0).max(100).nullable(),
      above45: z.number().finite().min(0).max(100).nullable(),
    })
    .nullable(),
  urbanizationRate: z.number().finite().min(0).max(100).nullable(),
  avgMonthlyIncome: z.number().finite().nonnegative().nullable(),
  provenance: dataProvenanceSchema,
});

export const consultationCompanySummarySchema = z.object({
  totalCompanies: nonNegativeInt,
  byIndustry: z.object({
    manufacturing: nonNegativeInt,
    trade_retail: nonNegativeInt,
    logistics_port: nonNegativeInt,
    tourism_hospitality: nonNegativeInt,
    tech_services: nonNegativeInt,
    construction_real_estate: nonNegativeInt,
    agriculture_fishery: nonNegativeInt,
  }),
  byEmployeeBand: z.object({
    micro: nonNegativeInt,
    small: nonNegativeInt,
    medium: nonNegativeInt,
    large: nonNegativeInt,
  }),
  provenance: dataProvenanceSchema,
});

export const consultationPoiSummarySchema = z.object({
  totalPois: nonNegativeInt,
  byCategory: z.object({
    retail: nonNegativeInt,
    logistics: nonNegativeInt,
    fnb: nonNegativeInt,
    education: nonNegativeInt,
    healthcare: nonNegativeInt,
    tourism_service: nonNegativeInt,
  }),
  logisticsCount: nonNegativeInt,
  retailCount: nonNegativeInt,
  hasPoiCoverage: z.boolean(),
  officialCount: nonNegativeInt.optional(),
  mockCount: nonNegativeInt.optional(),
  provenance: dataProvenanceSchema,
});

export const consultationRoadSummarySchema = z.object({
  totalSegments: nonNegativeInt,
  totalLengthKm: z.number().finite().nonnegative(),
  byClass: z.object({
    arterial: nonNegativeInt,
    street: nonNegativeInt,
    alley: nonNegativeInt,
  }),
  provenance: dataProvenanceSchema,
});

export const regionContextSchema = z.object({
  code: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(160),
  level: adminScopeLevelSchema,
  areaKm2: z.number().finite().nonnegative().nullable().optional(),
  unitType: wardUnitTypeSchema.optional(),
  parentProvinceName: z.string().trim().min(1).max(160).optional(),
  demographics: consultationDemographicsSchema,
  companySummary: consultationCompanySummarySchema,
  poiSummary: consultationPoiSummarySchema,
  roadSummary: consultationRoadSummarySchema,
});

export const siteEvaluationSchema = z.object({
  center: z.tuple([
    z.number().finite().min(-180).max(180),
    z.number().finite().min(-90).max(90),
  ]),
  radiusKm: z.number().finite().positive().max(100),
  estimatedPopulation: z.number().finite().nonnegative(),
  competitorCount: nonNegativeInt,
  logisticsHubCount: nonNegativeInt,
  companyCount: nonNegativeInt,
  roadLengthKm: z.number().finite().nonnegative(),
  roadSegmentsCount: nonNegativeInt,
  businessDensity: z.number().finite().nonnegative(),
  suitabilityScore: z.number().finite().min(0).max(100),
  isExclusionTriggered: z.boolean(),
  resolvedAddress: z.string().trim().max(300).nullable().optional(),
  resolvedRegionName: z.string().trim().max(160).nullable().optional(),
});

export const comparisonSitesSchema = z.object({
  siteA: siteEvaluationSchema,
  siteB: siteEvaluationSchema,
});

const uiMessagePartSchema = z.object({
  type: z.enum(['text', 'reasoning', 'step-start']),
  text: z.string().max(MAX_ASSISTANT_MESSAGE_LENGTH).optional(),
  state: z.enum(['streaming', 'done']).optional(),
});

export const uiMessageInputSchema = z.object({
  id: z.string().max(128).optional(),
  role: z.enum(['user', 'assistant']),
  parts: z.array(uiMessagePartSchema).max(64).optional(),
  content: z.string().max(MAX_ASSISTANT_MESSAGE_LENGTH).optional(),
  metadata: z.unknown().optional(),
});

export const analyzeRequestSchema = z.object({
  mode: z.enum(['report', 'followup']).optional(),
  mockOutcome: z
    .enum([
      'success',
      'model_failover',
      'service_error',
      'rate_limited',
      'unconfigured',
      'timeout',
    ])
    .optional(),
  language: z.enum(['vi', 'en']),
  scenario: businessScenarioSchema,
  regionContext: regionContextSchema,
  siteEvaluation: siteEvaluationSchema.nullable().optional(),
  comparisonSites: comparisonSitesSchema.nullable().optional(),
  messages: z.array(uiMessageInputSchema).min(1).max(MAX_TOTAL_MESSAGES),
});

export interface ValidatedAnalyzeRequest {
  mode: AnalyzeMode;
  mockOutcome?: MockOutcome;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
  messages: ConsultantUIMessage[];
}

export type AnalyzeValidationResult =
  | { ok: true; data: ValidatedAnalyzeRequest }
  | {
      ok: false;
      code: 'VALIDATION_ERROR' | 'MAX_TURNS_EXCEEDED' | 'INVALID_MESSAGE_LENGTH';
      message: string;
    };

/**
 * Extracts concatenated text from an AI SDK UIMessage (supports parts[] and legacy content string).
 */
export function extractMessageText(message: {
  parts?: Array<{ type: string; text?: string }>;
  content?: string;
}): string {
  if (Array.isArray(message.parts) && message.parts.length > 0) {
    return message.parts
      .filter((part) => part.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text ?? '')
      .join('');
  }
  return typeof message.content === 'string' ? message.content : '';
}

const consultantMetadataSchema = z.object({
  modelId: z.string().max(128),
  modelLabel: z.string().max(128),
  isFallback: z.boolean(),
  fallbackFrom: z.string().max(128).optional(),
  attemptIndex: z.number().int().nonnegative().max(100),
});

function sanitizeMessageMetadata(
  raw: unknown,
): ConsultantMessageMetadata | undefined {
  const parsed = consultantMetadataSchema.safeParse(raw);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Validates and normalizes POST /api/analyze request payloads.
 */
export function validateAnalyzeRequest(raw: unknown): AnalyzeValidationResult {
  const parsed = analyzeRequestSchema.safeParse(raw);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    const path = firstIssue?.path?.join('.') || 'body';
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: `Invalid request payload at "${path}": ${firstIssue?.message ?? 'validation failed'}`,
    };
  }

  const {
    mockOutcome,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites,
    messages,
  } = parsed.data;
  const userMessages = messages.filter((msg) => msg.role === 'user');

  if (userMessages.length === 0) {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'At least one user message is required.',
    };
  }

  if (userMessages.length > MAX_USER_MESSAGES) {
    return {
      ok: false,
      code: 'MAX_TURNS_EXCEEDED',
      message: `Maximum of ${MAX_FOLLOWUP_TURNS} follow-up turns per session exceeded.`,
    };
  }

  const mode: AnalyzeMode =
    parsed.data.mode ?? (userMessages.length <= 1 ? 'report' : 'followup');

  const latestMessage = messages[messages.length - 1];
  if (latestMessage?.role !== 'user') {
    return {
      ok: false,
      code: 'VALIDATION_ERROR',
      message: 'The latest message in the conversation must belong to the user.',
    };
  }

  for (const msg of messages) {
    const rawText = extractMessageText(msg);
    if (msg.role === 'user') {
      const trimmed = rawText.trim();
      if (
        trimmed.length === 0 ||
        trimmed.length > MAX_FOLLOWUP_LENGTH ||
        rawText.length > MAX_FOLLOWUP_LENGTH * 4
      ) {
        return {
          ok: false,
          code: 'INVALID_MESSAGE_LENGTH',
          message: `Message length must be between 1 and ${MAX_FOLLOWUP_LENGTH} characters.`,
        };
      }
    } else if (rawText.length > MAX_ASSISTANT_MESSAGE_LENGTH) {
      return {
        ok: false,
        code: 'INVALID_MESSAGE_LENGTH',
        message: `Assistant message length must not exceed ${MAX_ASSISTANT_MESSAGE_LENGTH} characters.`,
      };
    }
  }

  const normalizedMessages: ConsultantUIMessage[] = messages.map((msg, idx) => {
    const rawText = extractMessageText(msg);
    const cleanText = msg.role === 'user' ? rawText.trim() : rawText;
    const parts: ConsultantUIMessage['parts'] = [
      { type: 'text', text: cleanText },
    ];
    const safeMetadata = sanitizeMessageMetadata(msg.metadata);

    return {
      id: msg.id ?? `msg-${idx}`,
      role: msg.role,
      parts,
      ...(safeMetadata ? { metadata: safeMetadata } : {}),
    };
  });

  return {
    ok: true,
    data: {
      mode,
      ...(mockOutcome ? { mockOutcome } : {}),
      language,
      scenario,
      regionContext,
      siteEvaluation: siteEvaluation ?? null,
      comparisonSites: comparisonSites ?? null,
      messages: normalizedMessages,
    },
  };
}
