import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { APICallError, type TextStreamPart, type ToolSet } from 'ai';
import {
  buildGoogleProviderOptions,
  classifyModelError,
  createModelCooldownTracker,
  DEFAULT_GEMINI_MODELS,
  probeAndLockModelStream,
  resolveGeminiModelChain,
} from '@/lib/ai/models';

function createPartStream(
  parts: TextStreamPart<ToolSet>[]
): ReadableStream<TextStreamPart<ToolSet>> {
  return new ReadableStream<TextStreamPart<ToolSet>>({
    start(controller) {
      for (const part of parts) {
        controller.enqueue(part);
      }
      controller.close();
    },
  });
}

async function drainParts(
  stream: ReadableStream<TextStreamPart<ToolSet>>
): Promise<TextStreamPart<ToolSet>[]> {
  const reader = stream.getReader();
  const collected: TextStreamPart<ToolSet>[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    collected.push(value);
  }
  return collected;
}

function makeApiError(
  statusCode: number,
  message: string,
  responseHeaders?: Record<string, string>
): APICallError {
  return new APICallError({
    message,
    url: 'https://generativelanguage.googleapis.com/v1beta/models/test:streamGenerateContent',
    requestBodyValues: {},
    statusCode,
    responseHeaders,
  });
}

describe('resolveGeminiModelChain & buildGoogleProviderOptions', () => {
  it('returns the 4-model Free-Tier chain by default when env is unset', () => {
    const chain = resolveGeminiModelChain(undefined);
    assert.deepEqual(
      chain.map((m) => m.id),
      [
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite',
      ]
    );
    assert.equal(chain[0].thinkingLevel, 'low');
    assert.equal(chain[1].thinkingLevel, 'low');
    assert.equal(chain[2].thinkingLevel, 'minimal');
    assert.equal(chain[3].thinkingLevel, 'minimal');
  });

  it('parses, trims, deduplicates GEMINI_MODELS and handles gemma-* safely', () => {
    const chain = resolveGeminiModelChain(
      ' gemini-3.6-flash , gemma-4-26b-a4b-it, gemini-3.6-flash , gemini-custom-next '
    );
    assert.deepEqual(
      chain.map((m) => m.id),
      ['gemini-3.6-flash', 'gemma-4-26b-a4b-it', 'gemini-custom-next']
    );
    assert.equal(chain[0].thinkingLevel, 'minimal');
    assert.equal(chain[1].thinkingLevel, undefined);
    assert.equal(buildGoogleProviderOptions(chain[1]), undefined);
    assert.equal(chain[2].thinkingLevel, 'low');
    assert.deepEqual(buildGoogleProviderOptions(chain[2]), {
      google: {
        thinkingConfig: {
          thinkingLevel: 'low',
          includeThoughts: true,
        },
      },
    });
  });
});

describe('createModelCooldownTracker', () => {
  it('marks 429 cooldown for 60s, skips cooled models, and expires cleanly', () => {
    let clock = 1_000_000;
    const tracker = createModelCooldownTracker(60_000);

    tracker.markRateLimited('gemini-4-hydrogen', clock);
    assert.equal(tracker.isCoolingDown('gemini-4-hydrogen', clock), true);

    const orderDuringCooldown = tracker.selectAttemptOrder(
      DEFAULT_GEMINI_MODELS,
      clock + 10_000
    );
    assert.deepEqual(
      orderDuringCooldown.map((m) => m.id),
      ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']
    );

    clock += 60_000;
    assert.equal(tracker.isCoolingDown('gemini-4-hydrogen', clock), false);
    const orderAfterExpiry = tracker.selectAttemptOrder(
      DEFAULT_GEMINI_MODELS,
      clock
    );
    assert.equal(orderAfterExpiry[0].id, 'gemini-4-hydrogen');
  });

  it('clamps Retry-After and returns single earliest-expiring candidate if all cool down', () => {
    const clock = 2_000_000;
    const tracker = createModelCooldownTracker(60_000);

    tracker.markRateLimited('gemini-4-hydrogen', clock, 90_000);
    tracker.markRateLimited('gemini-3.8-flash', clock, 5_000); // clamped to 15_000
    tracker.markRateLimited('gemini-3.5-flash-lite', clock, 60_000);
    tracker.markRateLimited('gemini-3.1-flash-lite', clock, 300_000); // clamped to 120_000

    const probeOrder = tracker.selectAttemptOrder(DEFAULT_GEMINI_MODELS, clock + 1_000);
    assert.equal(probeOrder.length, 1);
    assert.equal(probeOrder[0].id, 'gemini-3.8-flash');
  });
});

describe('classifyModelError', () => {
  it('distinguishes 429, transient, non-retryable, and client aborts', () => {
    const aborted = classifyModelError(new Error('anything'), true);
    assert.equal(aborted.kind, 'aborted');

    const rateLimited = classifyModelError(
      makeApiError(429, 'RESOURCE_EXHAUSTED', { 'retry-after': '25' }),
      false
    );
    assert.equal(rateLimited.kind, 'rate_limited');
    assert.equal(rateLimited.statusCode, 429);
    assert.equal(rateLimited.retryAfterMs, 25_000);

    const unavailable = classifyModelError(
      makeApiError(503, 'Service unavailable'),
      false
    );
    assert.equal(unavailable.kind, 'transient');

    const badKey = classifyModelError(
      makeApiError(401, 'API_KEY_INVALID'),
      false
    );
    assert.equal(badKey.kind, 'non_retryable');

    const mixedCaseHeader = classifyModelError(
      makeApiError(429, 'Quota exceeded', { 'Retry-After': ' 30 ' }),
      false
    );
    assert.equal(mixedCaseHeader.kind, 'rate_limited');
    assert.equal(mixedCaseHeader.retryAfterMs, 30_000);
  });
});

describe('probeAndLockModelStream', () => {
  it('locks primary model on healthy stream and replays buffered parts in exact order', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: () =>
        createPartStream([
          { type: 'start' },
          { type: 'start-step', request: {}, warnings: [] },
          { type: 'text-start', id: 'txt-1' },
          { type: 'text-delta', id: 'txt-1', text: 'Xin chào' },
          { type: 'text-end', id: 'txt-1' },
          {
            type: 'finish',
            finishReason: 'stop',
            rawFinishReason: 'STOP',
            totalUsage: {
              inputTokens: 10,
              outputTokens: 5,
              totalTokens: 15,
              inputTokenDetails: {
                noCacheTokens: 10,
                cacheReadTokens: 0,
                cacheWriteTokens: 0,
              },
              outputTokenDetails: {
                textTokens: 5,
                reasoningTokens: 0,
              },
            },
          },
        ]),
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;

    assert.equal(result.metadata.modelId, 'gemini-4-hydrogen');
    assert.equal(result.metadata.isFallback, false);
    assert.equal(result.metadata.fallbackFrom, undefined);
    assert.equal(result.metadata.attemptIndex, 0);

    const replayed = await drainParts(result.stream);
    assert.deepEqual(
      replayed.map((p) => p.type),
      ['start', 'start-step', 'text-start', 'text-delta', 'text-end', 'finish']
    );
  });

  it('fails over on 429 error chunk, sets cooldown, and skips cooled model on next call', async () => {
    let clock = 5_000_000;
    const tracker = createModelCooldownTracker(60_000);
    const attemptedModelsFirstRun: string[] = [];

    const first = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate }) => {
        attemptedModelsFirstRun.push(candidate.id);
        if (candidate.id === 'gemini-4-hydrogen') {
          return createPartStream([
            { type: 'start' },
            { type: 'start-step', request: {}, warnings: [] },
            {
              type: 'error',
              error: makeApiError(429, 'Quota exceeded'),
            },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', text: 'Fallback ok' },
        ]);
      },
    });

    assert.equal(first.ok, true);
    if (!first.ok) return;
    assert.deepEqual(attemptedModelsFirstRun, [
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
    ]);
    assert.equal(first.metadata.modelId, 'gemini-3.8-flash');
    assert.equal(first.metadata.isFallback, true);
    assert.equal(first.metadata.fallbackFrom, 'Gemini 4 Hydrogen');
    assert.equal(tracker.isCoolingDown('gemini-4-hydrogen', clock), true);

    // Second request 5s later should skip gemini-4-hydrogen completely
    clock += 5_000;
    const attemptedModelsSecondRun: string[] = [];
    const second = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate }) => {
        attemptedModelsSecondRun.push(candidate.id);
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't2' },
          { type: 'text-delta', id: 't2', text: 'Still on 3.8 Flash' },
        ]);
      },
    });

    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.deepEqual(attemptedModelsSecondRun, ['gemini-3.8-flash']);
    assert.equal(second.metadata.isFallback, true);
    assert.equal(second.metadata.fallbackFrom, 'Gemini 4 Hydrogen');
  });

  it('fails over on 503 and empty stream without marking 429 cooldown', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.id === 'gemini-4-hydrogen') {
          return createPartStream([
            { type: 'start' },
            { type: 'error', error: makeApiError(503, 'Service unavailable') },
          ]);
        }
        if (candidate.id === 'gemini-3.8-flash') {
          return createPartStream([{ type: 'start' }]); // empty stream
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't3' },
          { type: 'text-delta', id: 't3', text: 'Lite recovered' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, [
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
      'gemini-3.5-flash-lite',
    ]);
    assert.equal(result.metadata.modelId, 'gemini-3.5-flash-lite');
    assert.equal(tracker.isCoolingDown('gemini-4-hydrogen'), false);
    assert.equal(tracker.isCoolingDown('gemini-3.8-flash'), false);
  });

  it('stops immediately on 401/403 non-retryable errors without trying backup models', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        return createPartStream([
          { type: 'start' },
          { type: 'error', error: makeApiError(401, 'API_KEY_INVALID') },
        ]);
      },
    });

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.aborted, false);
    assert.deepEqual(attempted, ['gemini-4-hydrogen']);
  });

  it('stops immediately when requestSignal is aborted', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const controller = new AbortController();
    controller.abort();

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      requestSignal: controller.signal,
      createAttemptStream: () => {
        throw new Error('Should not be invoked after abort');
      },
    });

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.aborted, true);
  });

  it('returns ok: false when every model in the chain fails', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        return createPartStream([
          { type: 'start' },
          { type: 'error', error: makeApiError(503, 'Down') },
        ]);
      },
    });

    assert.equal(result.ok, false);
    if (result.ok) return;
    assert.equal(result.aborted, false);
    assert.equal(attempted.length, 4);
    assert.equal(result.attempts.length, 4);
  });

  it('fails over when a model emits start/finish parts without any text or reasoning deltas', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.id === 'gemini-4-hydrogen') {
          return createPartStream([
            { type: 'start' },
            { type: 'start-step', request: {}, warnings: [] },
            {
              type: 'finish-step',
              finishReason: 'stop',
              rawFinishReason: 'STOP',
              usage: {
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0,
                inputTokenDetails: {
                  noCacheTokens: 0,
                  cacheReadTokens: 0,
                  cacheWriteTokens: 0,
                },
                outputTokenDetails: {
                  textTokens: 0,
                  reasoningTokens: 0,
                },
              },
            } as TextStreamPart<ToolSet>,
            {
              type: 'finish',
              finishReason: 'stop',
              rawFinishReason: 'STOP',
              totalUsage: {
                inputTokens: 0,
                outputTokens: 0,
                totalTokens: 0,
                inputTokenDetails: {
                  noCacheTokens: 0,
                  cacheReadTokens: 0,
                  cacheWriteTokens: 0,
                },
                outputTokenDetails: {
                  textTokens: 0,
                  reasoningTokens: 0,
                },
              },
            },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't-ok' },
          { type: 'text-delta', id: 't-ok', text: 'Recovered content' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, ['gemini-4-hydrogen', 'gemini-3.8-flash']);
    assert.equal(result.metadata.modelId, 'gemini-3.8-flash');
  });

  it('cancels stalled probing stream immediately when requestSignal aborts mid-probe', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const controller = new AbortController();
    let cancelled = false;

    const pendingPromise = probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      requestSignal: controller.signal,
      createAttemptStream: () =>
        new ReadableStream<TextStreamPart<ToolSet>>({
          cancel() {
            cancelled = true;
          },
        }),
    });

    setTimeout(() => controller.abort(), 15);
    const result = await pendingPromise;

    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.equal(result.aborted, true);
    }
    assert.equal(cancelled, true);
  });
});
