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
  it('returns the 5-model Free-Tier chain by default with thinking OFF when env is unset', () => {
    const chain = resolveGeminiModelChain(undefined);
    assert.deepEqual(
      chain.map((m) => m.id),
      [
        'gemini-helium',
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite',
      ]
    );
    assert.deepEqual(
      chain.map((m) => m.thinkingLevel),
      ['minimal', 'low', 'low', 'minimal', 'minimal']
    );
    assert.deepEqual(
      chain.map((m) => m.includeThoughts),
      [false, false, false, false, false]
    );
    assert.deepEqual(
      chain.map((m) => m.firstChunkMs),
      [6_000, 6_000, 6_000, 7_000, 7_000]
    );
  });

  it('parses, trims, deduplicates GEMINI_MODELS, retains catalog entries, and handles gemma-* safely', () => {
    const chain = resolveGeminiModelChain(
      ' gemini-3.6-flash , gemini-3.5-flash-lite , gemini-3.1-flash-lite-preview , gemma-4-26b-a4b-it, gemini-3.6-flash , gemini-custom-next '
    );
    assert.deepEqual(
      chain.map((m) => m.id),
      [
        'gemini-3.6-flash',
        'gemini-3.5-flash-lite',
        'gemini-3.1-flash-lite-preview',
        'gemma-4-26b-a4b-it',
        'gemini-custom-next',
      ]
    );
    assert.equal(chain[0].thinkingLevel, 'minimal');
    assert.equal(chain[0].includeThoughts, false);
    assert.equal(chain[1].thinkingLevel, 'minimal');
    assert.equal(chain[1].firstChunkMs, 6_000);
    assert.equal(chain[2].thinkingLevel, 'minimal');
    assert.equal(chain[2].firstChunkMs, 7_000);
    assert.equal(chain[3].thinkingLevel, undefined);
    assert.equal(buildGoogleProviderOptions(chain[3]), undefined);
    assert.equal(chain[4].thinkingLevel, 'minimal');
    assert.equal(chain[4].includeThoughts, false);
    assert.equal(chain[4].firstChunkMs, 6_000);
    assert.deepEqual(buildGoogleProviderOptions(chain[4]), {
      google: {
        thinkingConfig: {
          thinkingLevel: 'minimal',
          includeThoughts: false,
        },
      },
    });
  });
});

describe('createModelCooldownTracker', () => {
  it('marks 429 cooldown for 60s, skips cooled models, and expires cleanly', () => {
    let clock = 1_000_000;
    const tracker = createModelCooldownTracker(60_000);

    tracker.markRateLimited('gemini-helium', clock);
    assert.equal(tracker.isCoolingDown('gemini-helium', clock), true);

    const orderDuringCooldown = tracker.selectAttemptOrder(
      DEFAULT_GEMINI_MODELS,
      clock + 10_000
    );
    assert.deepEqual(
      orderDuringCooldown.map((m) => m.id),
      [
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3-flash-preview',
        'gemini-3.1-flash-lite',
      ]
    );

    clock += 60_000;
    assert.equal(tracker.isCoolingDown('gemini-helium', clock), false);
    const orderAfterExpiry = tracker.selectAttemptOrder(
      DEFAULT_GEMINI_MODELS,
      clock
    );
    assert.equal(orderAfterExpiry[0].id, 'gemini-helium');
  });

  it('clamps Retry-After to [15s, 300s] and returns single earliest-expiring candidate if all cool down', () => {
    const clock = 2_000_000;
    const tracker = createModelCooldownTracker(60_000);

    tracker.markRateLimited('gemini-helium', clock, 90_000);
    tracker.markRateLimited('gemini-4-hydrogen', clock, 5_000); // clamped to 15_000
    tracker.markCooldown('gemini-3.8-flash', clock, 60_000);
    tracker.markRateLimited('gemini-3-flash-preview', clock, 300_000); // preserved at 300_000
    tracker.markRateLimited('gemini-3.1-flash-lite', clock, 500_000); // clamped to 300_000

    const probeOrder = tracker.selectAttemptOrder(DEFAULT_GEMINI_MODELS, clock + 1_000);
    assert.equal(probeOrder.length, 1);
    assert.equal(probeOrder[0].id, 'gemini-4-hydrogen');

    assert.equal(tracker.isCoolingDown('gemini-3-flash-preview', clock + 299_000), true);
    assert.equal(tracker.isCoolingDown('gemini-3-flash-preview', clock + 300_000), false);
    assert.equal(tracker.isCoolingDown('gemini-3.1-flash-lite', clock + 299_000), true);
    assert.equal(tracker.isCoolingDown('gemini-3.1-flash-lite', clock + 300_000), false);
  });
});

describe('classifyModelError', () => {
  it('distinguishes 429, 503, timeout, 404, non-retryable, and client aborts with cooldownMs', () => {
    const aborted = classifyModelError(new Error('anything'), true);
    assert.equal(aborted.kind, 'aborted');

    const rateLimited = classifyModelError(
      makeApiError(429, 'RESOURCE_EXHAUSTED', { 'retry-after': '25' }),
      false
    );
    assert.equal(rateLimited.kind, 'rate_limited');
    assert.equal(rateLimited.statusCode, 429);
    assert.equal(rateLimited.retryAfterMs, 25_000);
    assert.equal(rateLimited.cooldownMs, 25_000);

    const rateLimitedNoHeader = classifyModelError(
      makeApiError(429, 'Quota exceeded'),
      false
    );
    assert.equal(rateLimitedNoHeader.kind, 'rate_limited');
    assert.equal(rateLimitedNoHeader.cooldownMs, 60_000);

    const unavailable = classifyModelError(
      makeApiError(503, 'Service unavailable'),
      false
    );
    assert.equal(unavailable.kind, 'transient');
    assert.equal(unavailable.cooldownMs, 60_000);

    const highDemand = classifyModelError(
      new Error('This model is currently experiencing high demand'),
      false
    );
    assert.equal(highDemand.kind, 'transient');
    assert.equal(highDemand.cooldownMs, 60_000);

    const timedOut = classifyModelError(
      new Error('Model gemini-helium timed out after 6000ms waiting for first chunk'),
      false
    );
    assert.equal(timedOut.kind, 'transient');
    assert.equal(timedOut.cooldownMs, 60_000);

    const notFound = classifyModelError(
      makeApiError(404, 'Model NOT_FOUND: no longer available'),
      false
    );
    assert.equal(notFound.kind, 'transient');
    assert.equal(notFound.statusCode, 404);
    assert.equal(notFound.cooldownMs, 300_000);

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
    assert.equal(mixedCaseHeader.cooldownMs, 30_000);
  });
});

describe('probeAndLockModelStream', () => {
  it('locks primary model on healthy text-delta stream and replays buffered parts in exact order', async () => {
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

    assert.equal(result.metadata.modelId, 'gemini-helium');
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
        if (candidate.id === 'gemini-helium') {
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
      'gemini-helium',
      'gemini-4-hydrogen',
    ]);
    assert.equal(first.metadata.modelId, 'gemini-4-hydrogen');
    assert.equal(first.metadata.isFallback, true);
    assert.equal(first.metadata.fallbackFrom, 'Gemini Helium');
    assert.equal(tracker.isCoolingDown('gemini-helium', clock), true);

    // Second request 5s later should skip gemini-helium completely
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
          { type: 'text-delta', id: 't2', text: 'Still on 4 Hydrogen' },
        ]);
      },
    });

    assert.equal(second.ok, true);
    if (!second.ok) return;
    assert.deepEqual(attemptedModelsSecondRun, ['gemini-4-hydrogen']);
    assert.equal(second.metadata.isFallback, true);
    assert.equal(second.metadata.fallbackFrom, 'Gemini Helium');
  });

  it('marks 60s cooldown on 503 high demand and skips on next request, while empty stream does not mark cooldown', async () => {
    let clock = 6_000_000;
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.id === 'gemini-helium') {
          return createPartStream([
            { type: 'start' },
            { type: 'error', error: makeApiError(503, 'Experiencing high demand') },
          ]);
        }
        if (candidate.id === 'gemini-4-hydrogen') {
          return createPartStream([{ type: 'start' }]); // empty stream
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't3' },
          { type: 'text-delta', id: 't3', text: '3.8 recovered' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, [
      'gemini-helium',
      'gemini-4-hydrogen',
      'gemini-3.8-flash',
    ]);
    assert.equal(result.metadata.modelId, 'gemini-3.8-flash');
    assert.equal(tracker.isCoolingDown('gemini-helium', clock), true);
    assert.equal(tracker.isCoolingDown('gemini-helium', clock + 59_000), true);
    assert.equal(tracker.isCoolingDown('gemini-4-hydrogen', clock), false);

    // Next request immediately after should skip gemini-helium
    clock += 5_000;
    const secondAttempted: string[] = [];
    const second = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate }) => {
        secondAttempted.push(candidate.id);
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't4' },
          { type: 'text-delta', id: 't4', text: 'Hydrogen ok' },
        ]);
      },
    });
    assert.equal(second.ok, true);
    assert.deepEqual(secondAttempted, ['gemini-4-hydrogen']);

    // Cooldown expires after 60s total from initial 503 failure
    assert.equal(tracker.isCoolingDown('gemini-helium', clock + 55_000), false);
  });

  it('marks 300s cooldown on 404 model not found errors', async () => {
    const clock = 7_000_000;
    const tracker = createModelCooldownTracker(60_000);

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate }) => {
        if (candidate.id === 'gemini-helium') {
          return createPartStream([
            { type: 'start' },
            {
              type: 'error',
              error: makeApiError(404, 'Model is no longer available'),
            },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't-404' },
          { type: 'text-delta', id: 't-404', text: 'Fallback after 404' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.metadata.modelId, 'gemini-4-hydrogen');
    assert.equal(tracker.isCoolingDown('gemini-helium', clock + 299_000), true);
    assert.equal(tracker.isCoolingDown('gemini-helium', clock + 300_000), false);
  });

  it('aborts hanging stream after firstChunkMs, marks cooldown, and fails over', async () => {
    const clock = 8_000_000;
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];
    let primarySignalAborted = false;
    let primaryCancelled = false;

    const fastCandidates = [
      { ...DEFAULT_GEMINI_MODELS[0], firstChunkMs: 40 },
      { ...DEFAULT_GEMINI_MODELS[1], firstChunkMs: 200 },
    ];

    const result = await probeAndLockModelStream({
      candidates: fastCandidates,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate, attemptSignal }) => {
        attempted.push(candidate.id);
        if (candidate.id === 'gemini-helium') {
          attemptSignal.addEventListener('abort', () => {
            primarySignalAborted = true;
          });
          // Intentionally hangs and ignores attemptSignal to verify read race too
          return new ReadableStream<TextStreamPart<ToolSet>>({
            cancel() {
              primaryCancelled = true;
            },
          });
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 't-fast' },
          { type: 'text-delta', id: 't-fast', text: 'Backup responded' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, ['gemini-helium', 'gemini-4-hydrogen']);
    assert.equal(result.metadata.modelId, 'gemini-4-hydrogen');
    assert.equal(primarySignalAborted, true);
    assert.equal(primaryCancelled, true);
    assert.equal(tracker.isCoolingDown('gemini-helium', clock), true);
  });

  it('does NOT lock on empty text-start followed by error and fails over cleanly', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.id === 'gemini-helium') {
          return createPartStream([
            { type: 'start' },
            { type: 'text-start', id: 'empty-1' },
            { type: 'error', error: makeApiError(503, 'Overloaded after text-start') },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 'ok-2' },
          { type: 'text-delta', id: 'ok-2', text: 'Real content' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, ['gemini-helium', 'gemini-4-hydrogen']);
    assert.equal(result.metadata.modelId, 'gemini-4-hydrogen');
    const replayed = await drainParts(result.stream);
    assert.deepEqual(
      replayed.map((p) => p.type),
      ['start', 'text-start', 'text-delta']
    );
    assert.equal(replayed[2].type === 'text-delta' ? replayed[2].text : '', 'Real content');
  });

  it('locks on text-start + non-empty text-delta and replays both chunks', async () => {
    const tracker = createModelCooldownTracker(60_000);

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: () =>
        createPartStream([
          { type: 'text-start', id: 't1' },
          { type: 'text-delta', id: 't1', text: 'Hello Hue' },
          { type: 'text-end', id: 't1' },
        ]),
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    const replayed = await drainParts(result.stream);
    assert.deepEqual(
      replayed.map((p) => p.type),
      ['text-start', 'text-delta', 'text-end']
    );
    assert.equal(replayed[1].type === 'text-delta' ? replayed[1].text : '', 'Hello Hue');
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
    assert.deepEqual(attempted, ['gemini-helium']);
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
    assert.equal(attempted.length, 5);
    assert.equal(result.attempts.length, 5);
  });

  it('fails over when a model emits start/finish parts without any non-empty text delta', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates: DEFAULT_GEMINI_MODELS,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.id === 'gemini-helium') {
          return createPartStream([
            { type: 'start' },
            { type: 'start-step', request: {}, warnings: [] },
            { type: 'reasoning-delta', id: 'r1', text: 'hidden thinking' },
            { type: 'text-start', id: 't0' },
            { type: 'text-delta', id: 't0', text: '' },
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
    assert.deepEqual(attempted, ['gemini-helium', 'gemini-4-hydrogen']);
    assert.equal(result.metadata.modelId, 'gemini-4-hydrogen');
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
