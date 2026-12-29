import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { APICallError, type TextStreamPart, type ToolSet } from 'ai';
import {
  buildGoogleProviderOptions,
  classifyModelError,
  createModelCooldownTracker,
  DEFAULT_GEMINI_MODELS,
  DEFAULT_OPENROUTER_FREE_MODELS,
  getCandidateProvider,
  isFreeOpenRouterModelId,
  probeAndLockModelStream,
  resolveGeminiModelChain,
  resolveLiveModelChain,
  resolveOpenRouterFreeModelChain,
  type ModelAttemptFailure,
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
    tracker.markRateLimited('gemini-3.8-flash', clock, 60_000);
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

describe('isFreeOpenRouterModelId & resolveOpenRouterFreeModelChain', () => {
  it('accepts only :free slugs and openrouter/free (case-insensitive, trimmed)', () => {
    assert.equal(isFreeOpenRouterModelId('nvidia/nemotron-3.5-lightning:free'), true);
    assert.equal(isFreeOpenRouterModelId('  GOOGLE/GEMMA-4-31B-IT:FREE  '), true);
    assert.equal(isFreeOpenRouterModelId('openrouter/free'), true);
    assert.equal(isFreeOpenRouterModelId('  OpenRouter/Free '), true);

    assert.equal(isFreeOpenRouterModelId(''), false);
    assert.equal(isFreeOpenRouterModelId('   '), false);
    assert.equal(isFreeOpenRouterModelId('openai/gpt-4o'), false);
    assert.equal(isFreeOpenRouterModelId('anthropic/claude-3.5-sonnet'), false);
    assert.equal(isFreeOpenRouterModelId('nvidia/nemotron-3.5-lightning'), false);
    assert.equal(isFreeOpenRouterModelId('openrouter/auto'), false);
    assert.equal(isFreeOpenRouterModelId('provider/model-free'), false);
  });

  it('returns the exact 5-model free chain by default with expected reasoning modes and timeouts', () => {
    const chain = resolveOpenRouterFreeModelChain(undefined);
    assert.deepEqual(
      chain.map((m) => m.id),
      [
        'nvidia/nemotron-3.5-lightning:free',
        'google/gemma-4-31b-it:free',
        'z-ai/glm-5.3:free',
        'google/gemma-4-26b-a4b-it:free',
        'openrouter/free',
      ]
    );
    assert.deepEqual(
      chain.map((m) => m.openRouterReasoning),
      ['disabled', 'disabled', 'low', 'disabled', 'default']
    );
    assert.deepEqual(
      chain.map((m) => m.firstChunkMs),
      [8_000, 8_000, 10_000, 8_000, 10_000]
    );
    assert.deepEqual(
      chain.map((m) => m.provider),
      ['openrouter', 'openrouter', 'openrouter', 'openrouter', 'openrouter']
    );
    assert.deepEqual(
      chain.map((m) => m.includeThoughts),
      [false, false, false, false, false]
    );
    assert.equal(
      DEFAULT_OPENROUTER_FREE_MODELS.some(
        (m) => m.id === 'nvidia/nemotron-3-ultra-550b-a55b:free'
      ),
      false
    );
    assert.equal(getCandidateProvider(chain[0]), 'openrouter');
    assert.equal(
      getCandidateProvider({ provider: undefined }),
      'google'
    );
  });

  it('enforces zero-cost guard by stripping paid slugs and invoking onRejected for each', () => {
    const rejected: string[] = [];
    const chain = resolveOpenRouterFreeModelChain(
      'openai/gpt-4o, nvidia/nemotron-3.5-lightning:free, anthropic/claude-3.5-sonnet, nvidia/nemotron-3.5-lightning, openrouter/free',
      (id) => rejected.push(id)
    );

    assert.deepEqual(
      chain.map((m) => m.id),
      ['nvidia/nemotron-3.5-lightning:free', 'openrouter/free']
    );
    assert.deepEqual(rejected, [
      'openai/gpt-4o',
      'anthropic/claude-3.5-sonnet',
      'nvidia/nemotron-3.5-lightning',
    ]);
  });

  it('falls back to DEFAULT_OPENROUTER_FREE_MODELS when env override contains only paid slugs', () => {
    const rejected: string[] = [];
    const chain = resolveOpenRouterFreeModelChain(
      'openai/gpt-4o, anthropic/claude-3.5-sonnet',
      (id) => rejected.push(id)
    );

    assert.deepEqual(rejected, ['openai/gpt-4o', 'anthropic/claude-3.5-sonnet']);
    assert.deepEqual(
      chain.map((m) => m.id),
      DEFAULT_OPENROUTER_FREE_MODELS.map((m) => m.id)
    );
  });

  it('deduplicates repeated IDs, resolves secondary catalog entries, and formats unknown :free slugs', () => {
    const chain = resolveOpenRouterFreeModelChain(
      ' prime-intellect/intellect-4:free , nvidia/nemotron-3.5-super-vl:free , PRIME-INTELLECT/INTELLECT-4:FREE , acme/mega-chat-7b-it:free '
    );

    assert.deepEqual(
      chain.map((m) => m.id),
      [
        'prime-intellect/intellect-4:free',
        'nvidia/nemotron-3.5-super-vl:free',
        'acme/mega-chat-7b-it:free',
      ]
    );

    assert.equal(chain[0].label, 'INTELLECT-4 (OpenRouter)');
    assert.equal(chain[0].openRouterReasoning, 'low');
    assert.equal(chain[0].firstChunkMs, 10_000);

    assert.equal(chain[1].label, 'Nemotron 3.5 Super VL (OpenRouter)');
    assert.equal(chain[1].openRouterReasoning, 'disabled');
    assert.equal(chain[1].firstChunkMs, 8_000);

    assert.equal(chain[2].label, 'Mega Chat 7b IT (OpenRouter)');
    assert.equal(chain[2].provider, 'openrouter');
    assert.equal(chain[2].openRouterReasoning, 'default');
    assert.equal(chain[2].includeThoughts, false);
    assert.equal(chain[2].firstChunkMs, 8_000);
    assert.equal(chain[2].label.endsWith(' (OpenRouter)'), true);
  });
});

describe('resolveLiveModelChain', () => {
  it('concatenates Gemini chain followed by OpenRouter free chain when both keys exist', () => {
    const chain = resolveLiveModelChain({
      hasGoogleKey: true,
      hasOpenRouterKey: true,
    });
    assert.deepEqual(
      chain.map((m) => m.id),
      [
        ...DEFAULT_GEMINI_MODELS.map((m) => m.id),
        ...DEFAULT_OPENROUTER_FREE_MODELS.map((m) => m.id),
      ]
    );
  });

  it('returns Gemini chain only when only Google key is configured', () => {
    const chain = resolveLiveModelChain({
      hasGoogleKey: true,
      hasOpenRouterKey: false,
    });
    assert.deepEqual(
      chain.map((m) => m.id),
      DEFAULT_GEMINI_MODELS.map((m) => m.id)
    );
  });

  it('returns OpenRouter free chain only when only OpenRouter key is configured', () => {
    const rejected: string[] = [];
    const chain = resolveLiveModelChain({
      hasGoogleKey: false,
      hasOpenRouterKey: true,
      openRouterModelsEnv: 'openai/gpt-4o, google/gemma-4-31b-it:free',
      onRejectedOpenRouterModel: (id) => rejected.push(id),
    });
    assert.deepEqual(rejected, ['openai/gpt-4o']);
    assert.deepEqual(
      chain.map((m) => m.id),
      ['google/gemma-4-31b-it:free']
    );
  });

  it('returns an empty array when neither key is configured', () => {
    const chain = resolveLiveModelChain({
      hasGoogleKey: false,
      hasOpenRouterKey: false,
    });
    assert.deepEqual(chain, []);
  });
});

describe('classifyModelError (OpenRouter extensions)', () => {
  it('classifies 402 credit exhaustion as non_retryable and in_flight_budget_exhausted as rate_limited', () => {
    const creditExhausted = classifyModelError(
      makeApiError(402, 'Insufficient credits'),
      false,
      'openrouter'
    );
    assert.equal(creditExhausted.kind, 'non_retryable');
    assert.equal(creditExhausted.statusCode, 402);

    const inFlight = classifyModelError(
      makeApiError(402, 'in_flight_budget_exhausted: please retry shortly'),
      false,
      'openrouter'
    );
    assert.equal(inFlight.kind, 'rate_limited');
    assert.equal(inFlight.statusCode, 402);
    assert.equal(inFlight.cooldownMs, 60_000);
  });

  it('classifies 408 and 502 as transient with 60s cooldown', () => {
    const timeout408 = classifyModelError(
      makeApiError(408, 'Request Timeout'),
      false,
      'openrouter'
    );
    assert.equal(timeout408.kind, 'transient');
    assert.equal(timeout408.statusCode, 408);
    assert.equal(timeout408.cooldownMs, 60_000);

    const badGateway502 = classifyModelError(
      makeApiError(502, 'Bad Gateway'),
      false,
      'openrouter'
    );
    assert.equal(badGateway502.kind, 'transient');
    assert.equal(badGateway502.statusCode, 502);
    assert.equal(badGateway502.cooldownMs, 60_000);
  });

  it('classifies 404 data policy errors as transient with 300s cooldown', () => {
    const dataPolicy404 = classifyModelError(
      makeApiError(404, 'No endpoints found matching your data policy'),
      false,
      'openrouter'
    );
    assert.equal(dataPolicy404.kind, 'transient');
    assert.equal(dataPolicy404.statusCode, 404);
    assert.equal(dataPolicy404.cooldownMs, 300_000);
  });

  it('classifies OpenRouter 400 as transient (300s cooldown) while Google 400 remains non_retryable', () => {
    const orBadRequest = classifyModelError(
      makeApiError(400, 'Reasoning is mandatory for this endpoint'),
      false,
      'openrouter'
    );
    assert.equal(orBadRequest.kind, 'transient');
    assert.equal(orBadRequest.statusCode, 400);
    assert.equal(orBadRequest.cooldownMs, 300_000);

    const googleBadRequest = classifyModelError(
      makeApiError(400, 'INVALID_ARGUMENT'),
      false,
      'google'
    );
    assert.equal(googleBadRequest.kind, 'non_retryable');
    assert.equal(googleBadRequest.statusCode, 400);
  });

  it('parses X-RateLimit-Reset header as Unix epoch milliseconds and seconds in the future', () => {
    const futureMs = Date.now() + 45_000;
    const fromMs = classifyModelError(
      makeApiError(429, 'Rate limit exceeded', {
        'X-RateLimit-Reset': String(futureMs),
      }),
      false,
      'openrouter'
    );
    assert.equal(fromMs.kind, 'rate_limited');
    assert.ok(typeof fromMs.retryAfterMs === 'number');
    assert.ok(fromMs.retryAfterMs > 30_000 && fromMs.retryAfterMs <= 46_000);
    assert.equal(fromMs.cooldownMs, fromMs.retryAfterMs);

    const futureSec = Math.floor(Date.now() / 1000) + 75;
    const fromSec = classifyModelError(
      makeApiError(429, 'Rate limit exceeded', {
        'x-ratelimit-reset': String(futureSec),
      }),
      false,
      'openrouter'
    );
    assert.equal(fromSec.kind, 'rate_limited');
    assert.ok(typeof fromSec.retryAfterMs === 'number');
    assert.ok(fromSec.retryAfterMs > 60_000 && fromSec.retryAfterMs <= 76_000);
    assert.equal(fromSec.cooldownMs, fromSec.retryAfterMs);

    const pastSec = Math.floor(Date.now() / 1000) - 60;
    const fromPast = classifyModelError(
      makeApiError(429, 'Rate limit exceeded', {
        'X-RateLimit-Reset': String(pastSec),
      }),
      false,
      'openrouter'
    );
    assert.equal(fromPast.kind, 'rate_limited');
    assert.equal(fromPast.retryAfterMs, undefined);
    assert.equal(fromPast.cooldownMs, 60_000);
  });
});

describe('probeAndLockModelStream (multi-provider failover)', () => {
  it('fails over from all 5 failing Gemini models to nvidia/nemotron-3.5-lightning:free', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const candidates = resolveLiveModelChain({
      hasGoogleKey: true,
      hasOpenRouterKey: true,
    });
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates,
      cooldownTracker: tracker,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.provider === 'google') {
          const status = attempted.length % 2 === 0 ? 503 : 429;
          return createPartStream([
            { type: 'start' },
            { type: 'error', error: makeApiError(status, `Google ${status}`) },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 'or-1' },
          { type: 'text-delta', id: 'or-1', text: 'OpenRouter answered' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, [
      ...DEFAULT_GEMINI_MODELS.map((m) => m.id),
      'nvidia/nemotron-3.5-lightning:free',
    ]);
    assert.equal(result.candidate.provider, 'openrouter');
    assert.equal(result.metadata.modelId, 'nvidia/nemotron-3.5-lightning:free');
    assert.equal(result.metadata.modelLabel, 'Nemotron 3.5 Lightning (OpenRouter)');
    assert.equal(result.metadata.isFallback, true);
    assert.equal(result.metadata.fallbackFrom, 'Gemini Helium');
  });

  it('skips remaining Google models immediately on 401 API_KEY_INVALID and fails over to OpenRouter', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const candidates = resolveLiveModelChain({
      hasGoogleKey: true,
      hasOpenRouterKey: true,
    });
    const attempted: string[] = [];
    const failures: ModelAttemptFailure[] = [];

    const result = await probeAndLockModelStream({
      candidates,
      cooldownTracker: tracker,
      onAttemptFailed: (f) => failures.push(f),
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.provider === 'google') {
          return createPartStream([
            { type: 'start' },
            { type: 'error', error: makeApiError(401, 'API_KEY_INVALID') },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 'or-2' },
          { type: 'text-delta', id: 'or-2', text: 'Recovered via OpenRouter' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(attempted, [
      'gemini-helium',
      'nvidia/nemotron-3.5-lightning:free',
    ]);
    assert.equal(failures.length, 1);
    assert.equal(failures[0].modelId, 'gemini-helium');
    assert.equal(failures[0].provider, 'google');
    assert.equal(failures[0].kind, 'non_retryable');
    assert.equal(failures[0].statusCode, 401);
    assert.equal(result.metadata.modelId, 'nvidia/nemotron-3.5-lightning:free');
    assert.equal(result.metadata.isFallback, true);
    assert.equal(result.metadata.fallbackFrom, 'Gemini Helium');
  });

  it('skips remaining OpenRouter models immediately on OpenRouter 401 or 402', async () => {
    for (const statusCode of [401, 402] as const) {
      const tracker = createModelCooldownTracker(60_000);
      const candidates = resolveLiveModelChain({
        hasGoogleKey: false,
        hasOpenRouterKey: true,
      });
      const attempted: string[] = [];
      const failures: ModelAttemptFailure[] = [];

      const result = await probeAndLockModelStream({
        candidates,
        cooldownTracker: tracker,
        onAttemptFailed: (f) => failures.push(f),
        createAttemptStream: ({ candidate }) => {
          attempted.push(candidate.id);
          return createPartStream([
            { type: 'start' },
            {
              type: 'error',
              error: makeApiError(
                statusCode,
                statusCode === 401 ? 'Unauthorized' : 'Insufficient credits'
              ),
            },
          ]);
        },
      });

      assert.equal(result.ok, false);
      if (result.ok) return;
      assert.equal(result.aborted, false);
      assert.deepEqual(attempted, ['nvidia/nemotron-3.5-lightning:free']);
      assert.equal(failures.length, 1);
      assert.equal(failures[0].provider, 'openrouter');
      assert.equal(failures[0].kind, 'non_retryable');
      assert.equal(failures[0].statusCode, statusCode);
    }
  });

  it('marks cooldown on OpenRouter per-model 400 and fails over up to openrouter/free', async () => {
    const clock = 9_000_000;
    const tracker = createModelCooldownTracker(60_000);
    const candidates = resolveLiveModelChain({
      hasGoogleKey: false,
      hasOpenRouterKey: true,
    });
    const attempted: string[] = [];

    const result = await probeAndLockModelStream({
      candidates,
      cooldownTracker: tracker,
      now: () => clock,
      createAttemptStream: ({ candidate }) => {
        attempted.push(candidate.id);
        if (candidate.id !== 'openrouter/free') {
          return createPartStream([
            { type: 'start' },
            {
              type: 'error',
              error: makeApiError(400, 'Reasoning parameter rejected by model'),
            },
          ]);
        }
        return createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 'or-router' },
          { type: 'text-delta', id: 'or-router', text: 'Router succeeded' },
        ]);
      },
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.deepEqual(
      attempted,
      DEFAULT_OPENROUTER_FREE_MODELS.map((m) => m.id)
    );
    assert.equal(result.metadata.modelId, 'openrouter/free');
    assert.equal(result.metadata.isFallback, true);
    assert.equal(
      result.metadata.fallbackFrom,
      'Nemotron 3.5 Lightning (OpenRouter)'
    );
    assert.equal(
      tracker.isCoolingDown('nvidia/nemotron-3.5-lightning:free', clock + 299_000),
      true
    );
    assert.equal(
      tracker.isCoolingDown('nvidia/nemotron-3.5-lightning:free', clock + 300_000),
      false
    );
  });

  it('locks primary OpenRouter model with isFallback: false on an OpenRouter-only chain', async () => {
    const tracker = createModelCooldownTracker(60_000);
    const candidates = resolveLiveModelChain({
      hasGoogleKey: false,
      hasOpenRouterKey: true,
    });

    const result = await probeAndLockModelStream({
      candidates,
      cooldownTracker: tracker,
      createAttemptStream: () =>
        createPartStream([
          { type: 'start' },
          { type: 'text-start', id: 'or-primary' },
          { type: 'text-delta', id: 'or-primary', text: 'Direct OpenRouter ok' },
        ]),
    });

    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.candidate.provider, 'openrouter');
    assert.equal(result.metadata.modelId, 'nvidia/nemotron-3.5-lightning:free');
    assert.equal(result.metadata.isFallback, false);
    assert.equal(result.metadata.fallbackFrom, undefined);
    assert.equal(result.metadata.attemptIndex, 0);
  });
});
