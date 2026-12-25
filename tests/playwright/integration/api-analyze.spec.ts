import { expect, test } from '@playwright/test';
import type { ConsultationRegionContext, SiteEvaluationPayload } from '@/types/ai-consultant';

const QUANG_NINH_CONTEXT: ConsultationRegionContext = {
  code: '22',
  name: 'Thành phố Quảng Ninh',
  level: 'province',
  areaKm2: 6231.27,
  demographics: {
    areaKm2: 6231.27,
    population: 1430000,
    density: 229.5,
    households: 390000,
    genderRatio: { male: 50.2, female: 49.8 },
    ageGroups: { under18: 23.0, genZ: 17.0, workingAge: 44.0, above45: 16.0 },
    urbanizationRate: 64.5,
    avgMonthlyIncome: 7500000,
    provenance: 'mock',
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
    totalPois: 220,
    byCategory: {
      retail: 50,
      logistics: 35,
      fnb: 45,
      education: 30,
      healthcare: 25,
      tourism_service: 35,
    },
    logisticsCount: 35,
    retailCount: 50,
    hasPoiCoverage: true,
    officialCount: 40,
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
  center: [107.08, 20.95],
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
        regionContext: QUANG_NINH_CONTEXT,
        siteEvaluation: SAMPLE_SITE,
        messages: [makeUserMessage('Phân tích Quảng Ninh')],
      },
    });
    expect(res.status()).toBe(200);
    const raw = await res.text();
    expect(raw).toContain('Quảng Ninh');
    expect(raw).toContain('Tóm tắt điều hành');
    expect(raw).toContain('72/100');
  });

  test('POST /api/analyze streams 6-layer EN report with null demographics without zero-coercion', async ({
    request,
  }) => {
    const sparse: ConsultationRegionContext = {
      ...QUANG_NINH_CONTEXT,
      code: '06699',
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
    const raw = await res.text();
    expect(raw).toContain('No data');
    expect(raw).toContain('Exclusion Threshold Triggered');
  });

  test('POST /api/analyze validates malformed payloads and rejects legacy levels', async ({
    request,
  }) => {
    const invalidLevel = await request.post('/api/analyze', {
      data: {
        mode: 'report',
        language: 'vi',
        scenario: 'o2o_showroom',
        regionContext: { ...QUANG_NINH_CONTEXT, level: 'district' },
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
        regionContext: QUANG_NINH_CONTEXT,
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
        regionContext: QUANG_NINH_CONTEXT,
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
        regionContext: QUANG_NINH_CONTEXT,
        siteEvaluation: null,
        messages: [makeUserMessage('Service error check')],
      },
    });
    expect(serviceError.status()).toBe(503);
  });
});
