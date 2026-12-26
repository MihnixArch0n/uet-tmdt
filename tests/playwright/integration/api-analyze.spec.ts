import { expect, test } from '@playwright/test';
import type { ConsultationRegionContext, SiteEvaluationPayload } from '@/types/ai-consultant';

const HUE_CONTEXT: ConsultationRegionContext = {
  code: '46',
  name: 'Thành phố Huế',
  level: 'province',
  areaKm2: 4947.11,
  demographics: {
    areaKm2: 4947.11,
    population: 1190336,
    density: 240.6,
    households: 342455,
    genderRatio: { male: 49.8, female: 50.2 },
    ageGroups: { under18: 23.8, genZ: 13.6, workingAge: 34.2, above45: 28.4 },
    urbanizationRate: 68.3,
    avgMonthlyIncome: 5696620,
    provenance: 'official',
  },
  companySummary: {
    totalCompanies: 300,
    byIndustry: {
      manufacturing: 40,
      trade_retail: 70,
      logistics_port: 50,
      tourism_hospitality: 60,
      tech_services: 30,
      construction_real_estate: 30,
      agriculture_fishery: 20,
    },
    byEmployeeBand: { micro: 120, small: 110, medium: 50, large: 20 },
    provenance: 'mock',
  },
  poiSummary: {
    totalPois: 227,
    byCategory: {
      retail: 66,
      logistics: 41,
      fnb: 30,
      education: 30,
      healthcare: 30,
      tourism_service: 30,
    },
    logisticsCount: 41,
    retailCount: 66,
    hasPoiCoverage: true,
    officialCount: 47,
    mockCount: 180,
    provenance: 'official',
  },
  roadSummary: {
    totalSegments: 260,
    totalLengthKm: 412.5,
    byClass: { arterial: 60, street: 120, alley: 80 },
    provenance: 'mock',
  },
};

const SAMPLE_SITE: SiteEvaluationPayload = {
  center: [107.59, 16.46],
  radiusKm: 3,
  estimatedPopulation: 85000,
  competitorCount: 3,
  logisticsHubCount: 2,
  companyCount: 18,
  roadLengthKm: 24.5,
  roadSegmentsCount: 16,
  businessDensity: 0.64,
  suitabilityScore: 72,
  isExclusionTriggered: false,
};

function makeUserMessage(text: string, idx = 0) {
  return { id: `msg-${idx}`, role: 'user', parts: [{ type: 'text', text }] };
}

function extractSseText(raw: string): string {
  const deltas: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data: ')) continue;
    const data = line.slice(6).trim();
    if (!data || data === '[DONE]') continue;
    try {
      const parsed = JSON.parse(data) as { type?: unknown; delta?: unknown };
      if (parsed.type === 'text-delta' && typeof parsed.delta === 'string') {
        deltas.push(parsed.delta);
      }
    } catch {
      // Ignore non-JSON SSE control frames
    }
  }
  return deltas.join('');
}

test.describe('API /api/analyze integration (6-layer mock mode)', () => {
  test('GET /api/analyze returns mock runtime status', async ({ request }) => {
    const res = await request.get('/api/analyze');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as { mode?: string };
    expect(body.mode).toBe('mock');
  });

  test('POST /api/analyze streams 6-layer VI report in mock mode', async ({ request }) => {
    const res = await request.post('/api/analyze', {
      data: {
        mode: 'report',
        mockOutcome: 'success',
        language: 'vi',
        scenario: 'o2o_showroom',
        regionContext: HUE_CONTEXT,
        siteEvaluation: SAMPLE_SITE,
        messages: [makeUserMessage('Phân tích Huế')],
      },
    });
    expect(res.status()).toBe(200);
    const text = extractSseText(await res.text());
    expect(text).toContain('Huế');
    expect(text).toContain('Tóm tắt điều hành');
    expect(text).toContain('72/100');
  });

  test('POST /api/analyze streams 6-layer EN report with null demographics without zero-coercion', async ({
    request,
  }) => {
    const sparse: ConsultationRegionContext = {
      ...HUE_CONTEXT,
      code: '20056',
      name: 'Sparse Ward',
      level: 'ward',
      demographics: {
        population: null,
        density: null,
        households: null,
        genderRatio: null,
        ageGroups: null,
        urbanizationRate: null,
        avgMonthlyIncome: null,
        provenance: 'missing',
      },
    };
    const res = await request.post('/api/analyze', {
      data: {
        mode: 'report',
        mockOutcome: 'success',
        language: 'en',
        scenario: 'last_mile_logistics',
        regionContext: sparse,
        siteEvaluation: {
          ...SAMPLE_SITE,
          estimatedPopulation: 900,
          suitabilityScore: 0,
          isExclusionTriggered: true,
        },
        messages: [makeUserMessage('Analyze sparse ward')],
      },
    });
    expect(res.status()).toBe(200);
    const text = extractSseText(await res.text());
    expect(text).toContain('No data');
    expect(text).toContain('Exclusion Threshold Triggered');
  });

  test('POST /api/analyze validates malformed payloads and rejects legacy levels', async ({
    request,
  }) => {
    const invalidLevel = await request.post('/api/analyze', {
      data: {
        mode: 'report',
        language: 'vi',
        scenario: 'o2o_showroom',
        regionContext: { ...HUE_CONTEXT, level: 'district' },
        siteEvaluation: null,
        messages: [makeUserMessage('Test')],
      },
    });
    expect(invalidLevel.status()).toBe(400);

    const emptyMsg = await request.post('/api/analyze', {
      data: {
        mode: 'followup',
        language: 'en',
        scenario: 'sme_retail',
        regionContext: HUE_CONTEXT,
        siteEvaluation: null,
        messages: [makeUserMessage('   ')],
      },
    });
    expect(emptyMsg.status()).toBe(400);
  });

  test('POST /api/analyze simulates rate_limited (429) and service_error (503) mock outcomes', async ({
    request,
  }) => {
    const rateLimited = await request.post('/api/analyze', {
      data: {
        mode: 'report',
        mockOutcome: 'rate_limited',
        language: 'vi',
        scenario: 'o2o_showroom',
        regionContext: HUE_CONTEXT,
        siteEvaluation: null,
        messages: [makeUserMessage('Rate limit check')],
      },
    });
    expect(rateLimited.status()).toBe(429);

    const serviceError = await request.post('/api/analyze', {
      data: {
        mode: 'report',
        mockOutcome: 'service_error',
        language: 'en',
        scenario: 'o2o_showroom',
        regionContext: HUE_CONTEXT,
        siteEvaluation: null,
        messages: [makeUserMessage('Service error check')],
      },
    });
    expect(serviceError.status()).toBe(503);
  });
});
