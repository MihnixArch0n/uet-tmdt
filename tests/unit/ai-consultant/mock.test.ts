import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toUIMessageStream, type TextStreamPart, type ToolSet } from 'ai';
import {
  buildMockMetadata,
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
  code: '01',
  name: 'Thành phố Hà Nội',
  level: 'province',
  areaKm2: 3359.84,
  isNationalFallback: false,
  demographics: {
    areaKm2: 3359.84,
    population: 8857530,
    density: 2636.3,
    genderRatio: { male: 49.6, female: 50.4 },
    ageGroups: {
      under18: 22.5,
      genZ: 18.2,
      workingAge: 44.8,
      above45: 14.5,
    },
    urbanizationRate: 49.2,
    provenance: 'official',
    estimatedFields: ['ageGroups'],
  },
  ecommerce: {
    ebiScore: 87.5,
    ebiRank: 2,
    ebiSubIndices: { humanResourcesInfra: 92.4, b2c: 92.6, b2b: 79.9 },
    avgMonthlyIncome: 8374250,
    totalRetailSales: 780610.2,
    monthlyOnlineOrders: 4.9,
    avgOrderValue: 310000,
    topCategories: [
      { category: 'FMCG & Mỹ phẩm', marketShare: 31, growthRate: 29.8 },
    ],
    provenance: 'official',
    estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories'],
  },
  poiSummary: {
    logisticsCount: 14,
    retailCount: 8,
    hasPoiCoverage: true,
    provenance: 'official',
  },
};

const nullRegion: ConsultationRegionContext = {
  code: '00004',
  name: 'Vùng thiếu dữ liệu',
  level: 'ward',
  isNationalFallback: false,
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
    assert.equal(resolveAiMode('MOCK'), 'mock');
    assert.equal(resolveAiMode('production'), 'mock');
    assert.equal(resolveAiMode('live'), 'live');
    assert.equal(resolveAiMode(' LIVE '), 'live');
  });

  it('builds distinct metadata for success vs model_failover', () => {
    const primary = buildMockMetadata('success');
    assert.equal(primary.modelId, 'mock-ai');
    assert.equal(primary.modelLabel, 'Mock AI');
    assert.equal(primary.isFallback, false);
    assert.equal(primary.fallbackFrom, undefined);

    const failover = buildMockMetadata('model_failover');
    assert.equal(failover.modelId, 'mock-ai-lite');
    assert.equal(failover.modelLabel, 'Mock AI Lite');
    assert.equal(failover.isFallback, true);
    assert.equal(failover.fallbackFrom, 'Mock AI Pro');
    assert.equal(failover.attemptIndex, 1);
  });
});

describe('createMockConsultantStream', () => {
  it('streams reasoning + 5-section VI report and integrates with toUIMessageStream', async () => {
    const messages = [makeUserMessage('Phân tích Hà Nội')];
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
      })
    );

    const startChunk = uiChunks.find((c) => c.type === 'start');
    assert.ok(startChunk);
    assert.equal(
      (startChunk as { messageMetadata?: { modelLabel?: string } })
        .messageMetadata?.modelLabel,
      'Mock AI'
    );

    const reasoningText = uiChunks
      .filter((c) => c.type === 'reasoning-delta')
      .map((c) => ('delta' in c ? c.delta : ''))
      .join('');
    assert.ok(reasoningText.includes('Hà Nội'));

    const bodyText = uiChunks
      .filter((c) => c.type === 'text-delta')
      .map((c) => ('delta' in c ? c.delta : ''))
      .join('');
    assert.ok(bodyText.includes('## 1. Tóm tắt điều hành'));
    assert.ok(bodyText.includes('## 5. Khuyến nghị hành động'));
    assert.ok(bodyText.includes('87.5/100'));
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
      })
    );

    const text = parts
      .filter(
        (p): p is Extract<TextStreamPart<ToolSet>, { type: 'text-delta' }> =>
          p.type === 'text-delta'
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
    assert.equal(
      remaining.some((p) => p.type === 'finish'),
      false
    );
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
      if (res.ok) {
        assert.equal(res.data.mockOutcome, mockOutcome);
      }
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
    if (!invalid.ok) {
      assert.equal(invalid.code, 'VALIDATION_ERROR');
    }
  });
});
