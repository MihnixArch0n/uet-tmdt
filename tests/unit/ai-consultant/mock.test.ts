import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toUIMessageStream, type TextStreamPart, type ToolSet } from 'ai';
import {
  buildMockFollowUpText,
  buildMockMetadata,
  buildMockReportText,
  createMockConsultantStream,
  resolveAiMode,
} from '@/lib/ai/mock';
import { validateAnalyzeRequest } from '@/lib/ai/schema';
import type {
  ConsultantUIMessage,
  ConsultationRegionContext,
  MockOutcome,
} from '@/types/ai-consultant';

const sampleRegion: ConsultationRegionContext = {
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

const nullRegion: ConsultationRegionContext = {
  code: '06699',
  name: 'Vùng thiếu dữ liệu',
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
  companySummary: {
    totalCompanies: 0,
    byIndustry: {
      manufacturing: 0,
      trade_retail: 0,
      logistics_port: 0,
      tourism_hospitality: 0,
      tech_services: 0,
      construction_real_estate: 0,
      agriculture_fishery: 0,
    },
    byEmployeeBand: { micro: 0, small: 0, medium: 0, large: 0 },
    provenance: 'missing',
  },
  poiSummary: {
    totalPois: 0,
    byCategory: {
      retail: 0,
      logistics: 0,
      fnb: 0,
      education: 0,
      healthcare: 0,
      tourism_service: 0,
    },
    logisticsCount: 0,
    retailCount: 0,
    hasPoiCoverage: false,
    provenance: 'missing',
  },
  roadSummary: {
    totalSegments: 0,
    totalLengthKm: 0,
    byClass: { arterial: 0, street: 0, alley: 0 },
    provenance: 'missing',
  },
};

function makeUserMessage(text: string, idx = 0): ConsultantUIMessage {
  return {
    id: `msg-${idx}`,
    role: 'user',
    parts: [{ type: 'text', text }],
  };
}

async function drainStream<T>(stream: ReadableStream<T>): Promise<T[]> {
  const reader = stream.getReader();
  const items: T[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    items.push(value);
  }
  return items;
}

describe('resolveAiMode & buildMockMetadata', () => {
  it('defaults to mock unless AI_MODE is explicitly "live"', () => {
    assert.equal(resolveAiMode(undefined), 'mock');
    assert.equal(resolveAiMode(''), 'mock');
    assert.equal(resolveAiMode('mock'), 'mock');
    assert.equal(resolveAiMode('live'), 'live');
    assert.equal(resolveAiMode(' LIVE '), 'live');
  });

  it('builds distinct metadata for success vs model_failover', () => {
    const primary = buildMockMetadata('success');
    assert.equal(primary.modelId, 'mock-ai');
    assert.equal(primary.isFallback, false);

    const failover = buildMockMetadata('model_failover');
    assert.equal(failover.modelId, 'mock-ai-lite');
    assert.equal(failover.isFallback, true);
    assert.equal(failover.attemptIndex, 1);
  });
});

describe('createMockConsultantStream (6-layer)', () => {
  it('streams reasoning + 5-section VI report and integrates with toUIMessageStream', async () => {
    const messages = [makeUserMessage('Phân tích Quảng Ninh')];
    const partStream = createMockConsultantStream({
      mode: 'report',
      language: 'vi',
      scenario: 'o2o_showroom',
      regionContext: sampleRegion,
      siteEvaluation: null,
      messages,
      chunkDelayMs: 0,
    });

    const uiChunks = await drainStream(
      toUIMessageStream<ToolSet, ConsultantUIMessage>({
        stream: partStream,
        originalMessages: messages,
        sendReasoning: true,
        messageMetadata: ({ part }) =>
          part.type === 'start' ? buildMockMetadata('success') : undefined,
      }),
    );

    const reasoningText = uiChunks
      .filter((c) => c.type === 'reasoning-delta')
      .map((c) => ('delta' in c ? c.delta : ''))
      .join('');
    assert.ok(reasoningText.includes('Quảng Ninh'));

    const bodyText = uiChunks
      .filter((c) => c.type === 'text-delta')
      .map((c) => ('delta' in c ? c.delta : ''))
      .join('');
    assert.ok(bodyText.includes('## 1. Tóm tắt điều hành'));
    assert.ok(bodyText.includes('## 5. Khuyến nghị hành động'));
    assert.ok(bodyText.includes('300'));
    assert.ok(uiChunks.some((c) => c.type === 'finish'));
  });

  it('generates contextual EN follow-up replies and preserves null-safety', async () => {
    const messages = [
      makeUserMessage('Generate report', 0),
      {
        id: 'msg-1',
        role: 'assistant' as const,
        parts: [{ type: 'text' as const, text: 'Initial report' }],
      },
      makeUserMessage('How is logistics readiness here?', 2),
    ];

    const parts = await drainStream<TextStreamPart<ToolSet>>(
      createMockConsultantStream({
        mode: 'followup',
        language: 'en',
        scenario: 'last_mile_logistics',
        regionContext: nullRegion,
        siteEvaluation: null,
        messages,
        chunkDelayMs: 0,
      }),
    );

    const text = parts
      .filter(
        (p): p is Extract<TextStreamPart<ToolSet>, { type: 'text-delta' }> =>
          p.type === 'text-delta',
      )
      .map((p) => p.text)
      .join('');

    assert.ok(text.includes('How is logistics readiness here?'));
    assert.ok(text.includes('Vùng thiếu dữ liệu'));
    assert.ok(text.includes('No data'));
  });

  it('stops cleanly when AbortSignal triggers mid-stream', async () => {
    const controller = new AbortController();
    const stream = createMockConsultantStream({
      mode: 'report',
      language: 'vi',
      scenario: 'sme_retail',
      regionContext: sampleRegion,
      siteEvaluation: null,
      messages: [makeUserMessage('Tạo báo cáo')],
      abortSignal: controller.signal,
      chunkDelayMs: 15,
    });

    const reader = stream.getReader();
    const first = await reader.read();
    assert.equal(first.done, false);

    controller.abort();
    const remaining: TextStreamPart<ToolSet>[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      remaining.push(value);
    }
    assert.equal(remaining.some((p) => p.type === 'finish'), false);
  });
});

describe('validateAnalyzeRequest mockOutcome field', () => {
  it('accepts all 6 valid mockOutcome values and rejects invalid ones', () => {
    const outcomes: MockOutcome[] = [
      'success',
      'model_failover',
      'service_error',
      'rate_limited',
      'unconfigured',
      'timeout',
    ];

    for (const mockOutcome of outcomes) {
      const res = validateAnalyzeRequest({
        mode: 'report',
        mockOutcome,
        language: 'vi',
        scenario: 'o2o_showroom',
        regionContext: sampleRegion,
        siteEvaluation: null,
        messages: [makeUserMessage('Generate')],
      });
      assert.equal(res.ok, true);
      if (res.ok) assert.equal(res.data.mockOutcome, mockOutcome);
    }

    const invalid = validateAnalyzeRequest({
      mode: 'report',
      mockOutcome: 'invalid_outcome',
      language: 'vi',
      scenario: 'o2o_showroom',
      regionContext: sampleRegion,
      siteEvaluation: null,
      messages: [makeUserMessage('Generate')],
    });
    assert.equal(invalid.ok, false);
  });
});

describe('mock report & follow-up site comparison', () => {
  it('includes street addresses and Site A vs Site B comparison + winner in VI and EN', () => {
    const siteA = {
      center: [107.5909, 16.4637] as [number, number],
      radiusKm: 3,
      estimatedPopulation: 92000,
      competitorCount: 4,
      logisticsHubCount: 3,
      companyCount: 28,
      roadLengthKm: 31.2,
      roadSegmentsCount: 22,
      businessDensity: 0.99,
      suitabilityScore: 78,
      isExclusionTriggered: false,
      resolvedAddress: '15 Lê Lợi, Huế',
      resolvedRegionName: 'Phường Vĩnh Ninh',
    };
    const siteB = {
      center: [107.6123, 16.4512] as [number, number],
      radiusKm: 3,
      estimatedPopulation: 64000,
      competitorCount: 6,
      logisticsHubCount: 1,
      companyCount: 15,
      roadLengthKm: 19.8,
      roadSegmentsCount: 14,
      businessDensity: 0.53,
      suitabilityScore: 58,
      isExclusionTriggered: false,
      resolvedAddress: '88 Hùng Vương, Huế',
      resolvedRegionName: 'Phường Phú Hội',
    };

    const reportVi = buildMockReportText({
      language: 'vi',
      scenario: 'o2o_showroom',
      regionContext: sampleRegion,
      siteEvaluation: siteA,
      comparisonSites: { siteA, siteB },
    });
    assert.ok(reportVi.includes('15 Lê Lợi, Huế'));
    assert.ok(reportVi.includes('88 Hùng Vương, Huế'));
    assert.ok(reportVi.includes('So sánh ứng viên: Vị trí A vs Vị trí B'));
    assert.ok(reportVi.includes('Khuyến nghị ưu tiên: Vị trí A'));

    const reportEn = buildMockReportText({
      language: 'en',
      scenario: 'sme_retail',
      regionContext: sampleRegion,
      siteEvaluation: siteA,
      comparisonSites: { siteA, siteB },
    });
    assert.ok(reportEn.includes('Candidate Comparison: Site A vs Site B'));
    assert.ok(reportEn.includes('Recommended Winner: Site A'));

    const followUpVi = buildMockFollowUpText({
      language: 'vi',
      scenario: 'o2o_showroom',
      regionContext: sampleRegion,
      siteEvaluation: siteA,
      comparisonSites: { siteA, siteB },
      messages: [makeUserMessage('So sánh hai điểm này?', 0)],
    });
    assert.ok(followUpVi.includes('15 Lê Lợi, Huế'));
    assert.ok(followUpVi.includes('88 Hùng Vương, Huế'));
    assert.ok(followUpVi.includes('Khuyến nghị ưu tiên: Vị trí A'));

    const followUpEn = buildMockFollowUpText({
      language: 'en',
      scenario: 'last_mile_logistics',
      regionContext: sampleRegion,
      siteEvaluation: siteA,
      comparisonSites: {
        siteA: { ...siteA, suitabilityScore: 0, estimatedPopulation: 1500, isExclusionTriggered: true },
        siteB: { ...siteB, suitabilityScore: 0, estimatedPopulation: 1800, isExclusionTriggered: true },
      },
      messages: [makeUserMessage('Which site wins?', 0)],
    });
    assert.ok(followUpEn.includes('Candidate Comparison: Site A vs Site B'));
    assert.ok(followUpEn.includes('BOTH **Site A** and **Site B** are **excluded**'));
  });
});
