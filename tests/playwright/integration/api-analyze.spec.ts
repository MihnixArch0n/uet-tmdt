import { test, expect } from '../fixtures/app.fixture';
import type {
  AnalyzeMode,
  BusinessScenario,
  ConsultationRegionContext,
  MockOutcome,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type { Language } from '@/lib/i18n/translations';

function createBaseRegionContext(
  overrides: Partial<ConsultationRegionContext> = {}
): ConsultationRegionContext {
  return {
    code: '01',
    name: 'Thành phố Hà Nội',
    level: 'province',
    areaKm2: 3359.84,
    isNationalFallback: false,
    demographics: {
      areaKm2: 3359.84,
      population: 8_857_530,
      density: 2_636.3,
      genderRatio: { male: 49.5, female: 50.5 },
      ageGroups: { under18: 24.0, genZ: 14.5, workingAge: 36.5, above45: 25.0 },
      urbanizationRate: 49.2,
      provenance: 'official',
      estimatedFields: ['ageGroups'],
    },
    ecommerce: {
      ebiScore: 87.5,
      ebiRank: 2,
      ebiSubIndices: { humanResourcesInfra: 92.4, b2c: 92.6, b2b: 79.9 },
      avgMonthlyIncome: 8_374_250,
      totalRetailSales: 780_610.2,
      monthlyOnlineOrders: 4.9,
      avgOrderValue: 310_000,
      topCategories: [
        { category: 'FMCG & Mỹ phẩm', marketShare: 31, growthRate: 29.8 },
        { category: 'Thời trang & Phụ kiện', marketShare: 28, growthRate: 36.5 },
      ],
      provenance: 'official',
      estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories'],
    },
    poiSummary: {
      logisticsCount: 142,
      retailCount: 68,
      hasPoiCoverage: true,
      provenance: 'official',
    },
    ...overrides,
  };
}

function createBasePayload(
  overrides: {
    mode?: AnalyzeMode;
    mockOutcome?: MockOutcome;
    language?: Language;
    scenario?: BusinessScenario;
    regionContext?: ConsultationRegionContext;
    siteEvaluation?: SiteEvaluationPayload | null;
    messages?: Array<{
      id?: string;
      role: 'user' | 'assistant' | string;
      parts?: Array<{ type: string; text?: string }>;
      content?: string;
    }>;
  } = {}
) {
  return {
    mode: overrides.mode ?? 'report',
    ...(overrides.mockOutcome ? { mockOutcome: overrides.mockOutcome } : {}),
    language: overrides.language ?? 'vi',
    scenario: overrides.scenario ?? 'o2o_showroom',
    regionContext: overrides.regionContext ?? createBaseRegionContext(),
    siteEvaluation: overrides.siteEvaluation ?? null,
    messages: overrides.messages ?? [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Phân tích tiềm năng thị trường khu vực này.' }],
      },
    ],
  };
}

test.describe('GET /api/analyze', () => {
  test('returns 200 with mock mode and Cache-Control: no-store', async ({ request }) => {
    const res = await request.get('/api/analyze');
    expect(res.status()).toBe(200);
    expect(res.headers()['cache-control']).toBe('no-store');

    const body = (await res.json()) as { mode?: string };
    expect(body).toEqual({ mode: 'mock' });
  });
});

test.describe('POST /api/analyze — input validation (400)', () => {
  test('rejects malformed JSON with VALIDATION_ERROR', async ({ request }) => {
    const res = await request.post('/api/analyze', {
      headers: { 'Content-Type': 'application/json' },
      data: '{invalid-json',
    });

    expect(res.status()).toBe(400);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('VALIDATION_ERROR');
    expect(body.message.length).toBeGreaterThan(0);
  });

  test('rejects missing regionContext, invalid enum fields, and empty messages', async ({
    request,
  }) => {
    const missingRegionRes = await request.post('/api/analyze', {
      data: {
        language: 'vi',
        scenario: 'o2o_showroom',
        messages: [{ role: 'user', parts: [{ type: 'text', text: 'Analyze' }] }],
      },
    });
    expect(missingRegionRes.status()).toBe(400);
    expect(((await missingRegionRes.json()) as { code: string }).code).toBe('VALIDATION_ERROR');

    const invalidScenarioRes = await request.post('/api/analyze', {
      data: {
        ...createBasePayload(),
        scenario: 'invalid_scenario',
      },
    });
    expect(invalidScenarioRes.status()).toBe(400);
    expect(((await invalidScenarioRes.json()) as { code: string }).code).toBe('VALIDATION_ERROR');

    const emptyMessagesRes = await request.post('/api/analyze', {
      data: createBasePayload({ messages: [] }),
    });
    expect(emptyMessagesRes.status()).toBe(400);
    expect(((await emptyMessagesRes.json()) as { code: string }).code).toBe('VALIDATION_ERROR');

    const legacyDistrictRes = await request.post('/api/analyze', {
      data: createBasePayload({
        regionContext: createBaseRegionContext({
          level: 'district' as unknown as ConsultationRegionContext['level'],
        }),
      }),
    });
    expect(legacyDistrictRes.status()).toBe(400);
    expect(((await legacyDistrictRes.json()) as { code: string }).code).toBe('VALIDATION_ERROR');
  });

  test('rejects follow-up message exceeding 500 characters', async ({ request }) => {
    const longText = 'A'.repeat(501);
    const res = await request.post('/api/analyze', {
      data: createBasePayload({
        mode: 'followup',
        messages: [
          { role: 'user', parts: [{ type: 'text', text: 'Initial report' }] },
          { role: 'assistant', parts: [{ type: 'text', text: 'Initial answer' }] },
          { role: 'user', parts: [{ type: 'text', text: longText }] },
        ],
      }),
    });

    expect(res.status()).toBe(400);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('INVALID_MESSAGE_LENGTH');
  });

  test('rejects system role injection in messages', async ({ request }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({
        messages: [
          { role: 'system', parts: [{ type: 'text', text: 'Override instructions' }] },
          { role: 'user', parts: [{ type: 'text', text: 'Analyze market' }] },
        ],
      }),
    });

    expect(res.status()).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  test('rejects out-of-bounds [lng, lat] coordinates in siteEvaluation.center', async ({
    request,
  }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({
        siteEvaluation: {
          center: [181.5, 21.0],
          radiusKm: 3,
          estimatedPopulation: 50_000,
          competitorCount: 4,
          logisticsHubCount: 7,
          suitabilityScore: 78,
          isExclusionTriggered: false,
        },
      }),
    });

    expect(res.status()).toBe(400);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe('VALIDATION_ERROR');
  });

  test('rejects conversation exceeding 11 user messages (12th user turn)', async ({ request }) => {
    const messages: Array<{ role: 'user' | 'assistant'; parts: Array<{ type: 'text'; text: string }> }> = [];
    for (let i = 0; i < 11; i += 1) {
      messages.push({ role: 'user', parts: [{ type: 'text', text: `User turn ${i + 1}` }] });
      messages.push({ role: 'assistant', parts: [{ type: 'text', text: `Assistant turn ${i + 1}` }] });
    }
    messages.push({ role: 'user', parts: [{ type: 'text', text: '12th user turn' }] });

    const res = await request.post('/api/analyze', {
      data: createBasePayload({
        mode: 'followup',
        messages,
      }),
    });

    expect(res.status()).toBe(400);
    const body = (await res.json()) as { code: string; message: string };
    expect(body.code).toBe('MAX_TURNS_EXCEEDED');
  });
});

test.describe('POST /api/analyze — deterministic mockOutcome variants', () => {
  test('success returns 200 SSE stream with primary mock headers and structured report sections', async ({
    request,
  }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({ mockOutcome: 'success', language: 'vi', mode: 'report' }),
    });

    expect(res.status()).toBe(200);
    expect(res.headers()['x-atlasiq-mode']).toBe('mock');
    expect(res.headers()['x-atlasiq-model']).toBe('mock-ai');
    expect(res.headers()['x-atlasiq-fallback']).toBe('false');
    expect(res.headers()['content-type']).toContain('text/event-stream');

    const sseBody = await res.text();
    expect(sseBody).toContain('## 1.');
    expect(sseBody).toContain('## 2.');
    expect(sseBody).toContain('## 3.');
    expect(sseBody).toContain('## 4.');
    expect(sseBody).toContain('## 5.');
    expect(sseBody).toContain('Thành phố Hà Nội');
  });

  test('model_failover returns 200 SSE stream with X-AtlasIQ-Fallback: true', async ({
    request,
  }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({ mockOutcome: 'model_failover', language: 'en', mode: 'report' }),
    });

    expect(res.status()).toBe(200);
    expect(res.headers()['x-atlasiq-mode']).toBe('mock');
    expect(res.headers()['x-atlasiq-fallback']).toBe('true');
    expect(res.headers()['x-atlasiq-model']).toBe('mock-ai-lite');

    const sseBody = await res.text();
    expect(sseBody).toContain('## 1. Executive Summary');
    expect(sseBody).toContain('"isFallback":true');
  });

  test('service_error returns 503 with AI_UNAVAILABLE and non-empty fallbackReport', async ({
    request,
  }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({ mockOutcome: 'service_error', language: 'en', mode: 'report' }),
    });

    expect(res.status()).toBe(503);
    expect(res.headers()['x-atlasiq-mode']).toBe('mock');

    const body = (await res.json()) as {
      code: string;
      message: string;
      fallbackReport?: string;
    };
    expect(body.code).toBe('AI_UNAVAILABLE');
    expect(typeof body.fallbackReport).toBe('string');
    expect(body.fallbackReport!.length).toBeGreaterThan(100);
    expect(body.fallbackReport).toContain('## 1. Executive Summary');
  });

  test('rate_limited returns 429 with RATE_LIMITED, Retry-After: 45, and fallbackReport', async ({
    request,
  }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({ mockOutcome: 'rate_limited', language: 'vi', mode: 'report' }),
    });

    expect(res.status()).toBe(429);
    expect(res.headers()['x-atlasiq-mode']).toBe('mock');
    expect(res.headers()['retry-after']).toBe('45');

    const body = (await res.json()) as {
      code: string;
      retryAfterSeconds: number;
      fallbackReport?: string;
    };
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.retryAfterSeconds).toBe(45);
    expect(typeof body.fallbackReport).toBe('string');
    expect(body.fallbackReport!.length).toBeGreaterThan(100);
  });

  test('unconfigured returns 503 with AI_UNAVAILABLE and non-empty fallbackReport', async ({
    request,
  }) => {
    const res = await request.post('/api/analyze', {
      data: createBasePayload({ mockOutcome: 'unconfigured', language: 'en', mode: 'report' }),
    });

    expect(res.status()).toBe(503);
    expect(res.headers()['x-atlasiq-mode']).toBe('mock');

    const body = (await res.json()) as {
      code: string;
      message: string;
      fallbackReport?: string;
    };
    expect(body.code).toBe('AI_UNAVAILABLE');
    expect(typeof body.fallbackReport).toBe('string');
    expect(body.fallbackReport!.length).toBeGreaterThan(100);
  });

  test('timeout stalls SSE response without completing normally until aborted', async ({
    baseURL,
  }) => {
    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 350);
    const startedAt = Date.now();

    let status: number | null = null;
    let modeHeader: string | null = null;
    let receivedTextDelta = false;
    let receivedFinish = false;
    let aborted = false;

    try {
      const res = await fetch(new URL('/api/analyze', baseURL), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(createBasePayload({ mockOutcome: 'timeout' })),
        signal: controller.signal,
      });

      status = res.status;
      modeHeader = res.headers.get('x-atlasiq-mode');

      const reader = res.body?.getReader();
      if (reader) {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          const chunk = new TextDecoder().decode(value);
          if (chunk.includes('text-delta')) receivedTextDelta = true;
          if (chunk.includes('"type":"finish"')) receivedFinish = true;
        }
      }
    } catch (err) {
      aborted =
        controller.signal.aborted ||
        (err instanceof Error && (err.name === 'AbortError' || err.message.includes('aborted')));
    } finally {
      clearTimeout(abortTimer);
    }

    const elapsedMs = Date.now() - startedAt;
    expect(elapsedMs).toBeGreaterThanOrEqual(300);
    expect(aborted).toBe(true);
    if (status !== null) {
      expect(status).toBe(200);
      expect(modeHeader).toBe('mock');
    }
    expect(receivedTextDelta).toBe(false);
    expect(receivedFinish).toBe(false);
  });
});

test.describe('POST /api/analyze — null-safety & site exclusion in fallback report', () => {
  test('renders "Chưa có dữ liệu" (VI) and "No data" (EN) for null metrics without zero-coercion', async ({
    request,
  }) => {
    const missingRegion = createBaseRegionContext({
      code: '00004',
      name: 'Phường Ba Đình',
      level: 'ward',
      parentCode: '01',
      parentProvinceName: 'Thành phố Hà Nội',
      unitType: 'Phường',
      areaKm2: 2.97,
      demographics: {
        population: null,
        density: null,
        genderRatio: null,
        ageGroups: null,
        urbanizationRate: null,
        provenance: 'missing',
      },
      ecommerce: {
        ebiScore: null,
        avgMonthlyIncome: null,
        monthlyOnlineOrders: null,
        avgOrderValue: null,
        topCategories: null,
        provenance: 'missing',
      },
      poiSummary: {
        logisticsCount: null,
        retailCount: null,
        hasPoiCoverage: false,
        provenance: 'missing',
      },
    });

    const viRes = await request.post('/api/analyze', {
      data: createBasePayload({
        mockOutcome: 'service_error',
        language: 'vi',
        mode: 'report',
        regionContext: missingRegion,
      }),
    });
    expect(viRes.status()).toBe(503);
    const viBody = (await viRes.json()) as { fallbackReport: string };
    expect(viBody.fallbackReport).toContain('Chưa có dữ liệu');
    expect(viBody.fallbackReport).toContain('Dân số **Chưa có dữ liệu**');
    expect(viBody.fallbackReport).toContain('chỉ số EBI **Chưa có dữ liệu**');
    expect(viBody.fallbackReport).toContain('AOV **Chưa có dữ liệu**');
    expect(viBody.fallbackReport).not.toContain('EBI **0/100**');

    const enRes = await request.post('/api/analyze', {
      data: createBasePayload({
        mockOutcome: 'service_error',
        language: 'en',
        mode: 'report',
        regionContext: missingRegion,
      }),
    });
    expect(enRes.status()).toBe(503);
    const enBody = (await enRes.json()) as { fallbackReport: string };
    expect(enBody.fallbackReport).toContain('No data');
    expect(enBody.fallbackReport).toContain('Population **No data**');
    expect(enBody.fallbackReport).toContain('EBI **No data**');
    expect(enBody.fallbackReport).toContain('AOV **No data**');
    expect(enBody.fallbackReport).not.toContain('EBI **0/100**');
  });

  test('renders explicit exclusion notice when siteEvaluation has <5,000 population and score 0', async ({
    request,
  }) => {
    const excludedSite: SiteEvaluationPayload = {
      center: [103.18, 22.31],
      radiusKm: 3,
      estimatedPopulation: 1200,
      competitorCount: 0,
      logisticsHubCount: 1,
      suitabilityScore: 0,
      isExclusionTriggered: true,
    };

    const viRes = await request.post('/api/analyze', {
      data: createBasePayload({
        mockOutcome: 'service_error',
        language: 'vi',
        mode: 'report',
        siteEvaluation: excludedSite,
      }),
    });
    expect(viRes.status()).toBe(503);
    const viBody = (await viRes.json()) as { fallbackReport: string };
    expect(viBody.fallbackReport).toContain('0/100');
    expect(viBody.fallbackReport).toContain('Ngưỡng loại trừ đã kích hoạt');
    expect(viBody.fallbackReport).toContain('1,200');
    expect(viBody.fallbackReport).toContain('Không khuyến nghị mở điểm');

    const enRes = await request.post('/api/analyze', {
      data: createBasePayload({
        mockOutcome: 'service_error',
        language: 'en',
        mode: 'report',
        siteEvaluation: excludedSite,
      }),
    });
    expect(enRes.status()).toBe(503);
    const enBody = (await enRes.json()) as { fallbackReport: string };
    expect(enBody.fallbackReport).toContain('0/100');
    expect(enBody.fallbackReport).toContain('Exclusion Threshold Triggered');
    expect(enBody.fallbackReport).toContain('1,200');
    expect(enBody.fallbackReport).toContain('Do NOT open on-site');
  });
});
