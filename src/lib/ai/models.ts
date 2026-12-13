import type { GoogleLanguageModelOptions } from '@ai-sdk/google';
import { APICallError, type TextStreamPart, type ToolSet } from 'ai';
import type { ConsultantMessageMetadata } from '@/types/ai-consultant';

export interface ModelCandidateConfig {
  id: string;
  label: string;
  thinkingLevel?: 'minimal' | 'low';
  includeThoughts: boolean;
  firstChunkMs: number;
}

export type ModelErrorKind =
  | 'aborted'
  | 'non_retryable'
  | 'rate_limited'
  | 'transient';

export interface ClassifiedModelError {
  kind: ModelErrorKind;
  statusCode?: number;
  retryAfterMs?: number;
  detail: string;
}

export interface ModelCooldownTracker {
  markRateLimited: (
    modelId: string,
    now?: number,
    retryAfterMs?: number
  ) => number;
  isCoolingDown: (modelId: string, now?: number) => boolean;
  selectAttemptOrder: (
    candidates: readonly ModelCandidateConfig[],
    now?: number
  ) => ModelCandidateConfig[];
  clear: () => void;
}

export interface ModelAttemptFailure {
  modelId: string;
  kind: ModelErrorKind;
  statusCode?: number;
  detail: string;
  attemptIndex: number;
}

export type ProbeAndLockResult<TOOLS extends ToolSet = ToolSet> =
  | {
      ok: true;
      candidate: ModelCandidateConfig;
      stream: ReadableStream<TextStreamPart<TOOLS>>;
      metadata: ConsultantMessageMetadata;
      attempts: ModelAttemptFailure[];
    }
  | {
      ok: false;
      aborted: boolean;
      detail: string;
      attempts: ModelAttemptFailure[];
    };

/**
 * Default Google Gemini Free-Tier priority chain (primary -> lighter Flash -> Flash-Lite).
 * Verified against Gemini API model docs:
 * - gemini-4-hydrogen & gemini-3.8-flash support thinkingLevel 'low' (not 'minimal')
 * - gemini-3.5-flash-lite & gemini-3.1-flash-lite support thinkingLevel 'minimal'
 */
export const DEFAULT_GEMINI_MODELS: readonly ModelCandidateConfig[] = [
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    thinkingLevel: 'low',
    includeThoughts: true,
    firstChunkMs: 4_500,
  },
  {
    id: 'gemini-3.8-flash',
    label: 'Gemini 3.8 Flash',
    thinkingLevel: 'low',
    includeThoughts: true,
    firstChunkMs: 4_500,
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    thinkingLevel: 'minimal',
    includeThoughts: false,
    firstChunkMs: 4_000,
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    thinkingLevel: 'minimal',
    includeThoughts: false,
    firstChunkMs: 4_000,
  },
];

const KNOWN_MODEL_CATALOG = new Map<string, ModelCandidateConfig>([
  ...DEFAULT_GEMINI_MODELS.map((model) => [model.id, model] as const),
  [
    'gemini-3.6-flash',
    {
      id: 'gemini-3.6-flash',
      label: 'Gemini 3.6 Flash',
      thinkingLevel: 'minimal',
      includeThoughts: false,
      firstChunkMs: 4_500,
    },
  ],
]);

const DEFAULT_COOLDOWN_MS = 60_000;
const MIN_RETRY_AFTER_MS = 15_000;
const MAX_RETRY_AFTER_MS = 120_000;

const HEALTHY_START_PART_TYPES = new Set<TextStreamPart<ToolSet>['type']>([
  'reasoning-start',
  'reasoning-delta',
  'text-start',
  'text-delta',
]);

function formatModelLabel(modelId: string): string {
  const parts = modelId.split('-').filter(Boolean);
  return parts
    .map((part) => {
      if (part === 'it' || part === 'a4b') return part.toUpperCase();
      if (/^\d+(\.\d+)?$/.test(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join(' ');
}

/**
 * Resolves the active Gemini model priority chain from an optional comma-separated env override.
 */
export function resolveGeminiModelChain(rawEnv?: string): ModelCandidateConfig[] {
  const trimmed = rawEnv?.trim();
  if (!trimmed) {
    return [...DEFAULT_GEMINI_MODELS];
  }

  const seen = new Set<string>();
  const resolved: ModelCandidateConfig[] = [];

  for (const token of trimmed.split(',')) {
    const id = token.trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);

    const known = KNOWN_MODEL_CATALOG.get(id);
    if (known) {
      resolved.push(known);
      continue;
    }

    const isGemma = id.toLowerCase().startsWith('gemma-');
    resolved.push({
      id,
      label: formatModelLabel(id),
      ...(isGemma ? {} : { thinkingLevel: 'low' as const }),
      includeThoughts: !isGemma,
      firstChunkMs: 4_500,
    });
  }

  return resolved.length > 0 ? resolved : [...DEFAULT_GEMINI_MODELS];
}

/**
 * Builds providerOptions.google for a candidate model, omitting thinkingConfig for Gemma models.
 */
export function buildGoogleProviderOptions(
  candidate: ModelCandidateConfig
): { google: GoogleLanguageModelOptions } | undefined {
  if (!candidate.thinkingLevel) {
    return undefined;
  }
  return {
    google: {
      thinkingConfig: {
        thinkingLevel: candidate.thinkingLevel,
        includeThoughts: candidate.includeThoughts,
      },
    } satisfies GoogleLanguageModelOptions,
  };
}

/**
 * Tracks temporary 429 rate-limit cooldowns per model ID in server memory.
 */
export function createModelCooldownTracker(
  defaultCooldownMs = DEFAULT_COOLDOWN_MS
): ModelCooldownTracker {
  const cooldownUntil = new Map<string, number>();

  const isCoolingDown = (modelId: string, now = Date.now()): boolean => {
    const expiresAt = cooldownUntil.get(modelId);
    if (expiresAt === undefined) return false;
    if (now >= expiresAt) {
      cooldownUntil.delete(modelId);
      return false;
    }
    return true;
  };

  const markRateLimited = (
    modelId: string,
    now = Date.now(),
    retryAfterMs?: number
  ): number => {
    const duration =
      typeof retryAfterMs === 'number' &&
      Number.isFinite(retryAfterMs) &&
      retryAfterMs > 0
        ? Math.min(MAX_RETRY_AFTER_MS, Math.max(MIN_RETRY_AFTER_MS, retryAfterMs))
        : defaultCooldownMs;
    const expiresAt = now + duration;
    cooldownUntil.set(modelId, expiresAt);
    return expiresAt;
  };

  const selectAttemptOrder = (
    candidates: readonly ModelCandidateConfig[],
    now = Date.now()
  ): ModelCandidateConfig[] => {
    const ready = candidates.filter((c) => !isCoolingDown(c.id, now));
    if (ready.length > 0) {
      return ready;
    }

    if (candidates.length === 0) {
      return [];
    }

    // All models are cooling down: probe only the single model whose cooldown expires soonest
    let soonestCandidate = candidates[0];
    let soonestExpiry = cooldownUntil.get(soonestCandidate.id) ?? Infinity;
    for (let i = 1; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      const expiry = cooldownUntil.get(candidate.id) ?? Infinity;
      if (expiry < soonestExpiry) {
        soonestCandidate = candidate;
        soonestExpiry = expiry;
      }
    }
    return [soonestCandidate];
  };

  const clear = (): void => {
    cooldownUntil.clear();
  };

  return {
    markRateLimited,
    isCoolingDown,
    selectAttemptOrder,
    clear,
  };
}

function parseRetryAfterMs(
  headers?: Record<string, string>
): number | undefined {
  if (!headers) return undefined;
  const entry = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === 'retry-after'
  );
  const raw = entry?.[1]?.trim();
  if (!raw) return undefined;

  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) {
    return Math.round(seconds * 1000);
  }

  const parsedDate = Date.parse(raw);
  if (!Number.isNaN(parsedDate)) {
    const delta = parsedDate - Date.now();
    return delta > 0 ? delta : undefined;
  }

  return undefined;
}

function extractStatusCode(error: unknown): number | undefined {
  if (APICallError.isInstance(error)) {
    return error.statusCode;
  }
  if (!error || typeof error !== 'object') return undefined;
  const record = error as Record<string, unknown>;
  if (typeof record.statusCode === 'number') return record.statusCode;
  if (typeof record.status === 'number') return record.status;
  if (record.cause && typeof record.cause === 'object') {
    const cause = record.cause as Record<string, unknown>;
    if (typeof cause.statusCode === 'number') return cause.statusCode;
    if (typeof cause.status === 'number') return cause.status;
  }
  return undefined;
}

/**
 * Classifies an upstream AI/network error into abort, non-retryable, 429 rate-limit, or transient failover.
 */
export function classifyModelError(
  error: unknown,
  requestAborted: boolean
): ClassifiedModelError {
  if (requestAborted) {
    return {
      kind: 'aborted',
      detail: 'Request aborted by client',
    };
  }

  const statusCode = extractStatusCode(error);
  const retryAfterMs = APICallError.isInstance(error)
    ? parseRetryAfterMs(error.responseHeaders)
    : undefined;
  const detail =
    error instanceof Error
      ? error.message
      : typeof error === 'string'
      ? error
      : 'Upstream AI error';

  if (
    statusCode === 400 ||
    statusCode === 401 ||
    statusCode === 403 ||
    /API[_ ]KEY[_ ]INVALID|PERMISSION_DENIED|INVALID_ARGUMENT/i.test(detail)
  ) {
    return {
      kind: 'non_retryable',
      statusCode,
      detail,
    };
  }

  if (
    statusCode === 429 ||
    /RESOURCE_EXHAUSTED|rate[- ]?limit|quota|too many requests|\b429\b/i.test(
      detail
    )
  ) {
    return {
      kind: 'rate_limited',
      statusCode,
      retryAfterMs,
      detail,
    };
  }

  return {
    kind: 'transient',
    statusCode,
    detail,
  };
}

function createReplayStream<TOOLS extends ToolSet>(
  buffered: TextStreamPart<TOOLS>[],
  reader: ReadableStreamDefaultReader<TextStreamPart<TOOLS>>
): ReadableStream<TextStreamPart<TOOLS>> {
  let index = 0;

  return new ReadableStream<TextStreamPart<TOOLS>>({
    async pull(controller) {
      if (index < buffered.length) {
        controller.enqueue(buffered[index]);
        index += 1;
        return;
      }

      try {
        const { done, value } = await reader.read();
        if (done) {
          reader.releaseLock();
          controller.close();
          return;
        }
        controller.enqueue(value);
      } catch (err) {
        reader.releaseLock();
        controller.error(err);
      }
    },
    async cancel(reason) {
      try {
        await reader.cancel(reason);
      } catch {
        // ignore downstream cancel errors
      } finally {
        try {
          reader.releaseLock();
        } catch {
          // lock already released
        }
      }
    },
  });
}

/**
 * Probes candidate Gemini streams before emitting HTTP headers.
 * Fails over on pre-first-chunk errors (429/5xx/404/timeout/empty stream) and locks on first content/reasoning signal.
 */
export async function probeAndLockModelStream<TOOLS extends ToolSet = ToolSet>(params: {
  candidates: readonly ModelCandidateConfig[];
  cooldownTracker: ModelCooldownTracker;
  requestSignal?: AbortSignal;
  totalBudgetMs?: number;
  minAttemptRemainingMs?: number;
  now?: () => number;
  onAttemptFailed?: (failure: ModelAttemptFailure) => void;
  createAttemptStream: (args: {
    candidate: ModelCandidateConfig;
    firstChunkMs: number;
    totalMs: number;
  }) => ReadableStream<TextStreamPart<TOOLS>>;
}): Promise<ProbeAndLockResult<TOOLS>> {
  const {
    candidates,
    cooldownTracker,
    requestSignal,
    totalBudgetMs = 28_500,
    minAttemptRemainingMs = 1_500,
    now = Date.now,
    onAttemptFailed,
    createAttemptStream,
  } = params;

  const attempts: ModelAttemptFailure[] = [];

  if (candidates.length === 0) {
    return {
      ok: false,
      aborted: false,
      detail: 'No Gemini models configured',
      attempts,
    };
  }

  const primaryModel = candidates[0];
  const attemptOrder = cooldownTracker.selectAttemptOrder(candidates, now());
  const deadline = now() + totalBudgetMs;
  let lastDetail = 'All Gemini models failed';

  for (let attemptIndex = 0; attemptIndex < attemptOrder.length; attemptIndex += 1) {
    if (requestSignal?.aborted) {
      return {
        ok: false,
        aborted: true,
        detail: 'Request aborted by client',
        attempts,
      };
    }

    const remainingMs = deadline - now();
    if (remainingMs < minAttemptRemainingMs) {
      break;
    }

    const candidate = attemptOrder[attemptIndex];
    const firstChunkMs = Math.min(candidate.firstChunkMs, remainingMs);
    let reader: ReadableStreamDefaultReader<TextStreamPart<TOOLS>> | null = null;
    const onRequestAbort = () => {
      if (reader) {
        void reader.cancel('Client aborted request').catch(() => undefined);
      }
    };
    requestSignal?.addEventListener('abort', onRequestAbort, { once: true });

    try {
      const rawStream = createAttemptStream({
        candidate,
        firstChunkMs,
        totalMs: remainingMs,
      });
      reader = rawStream.getReader();
      const buffered: TextStreamPart<TOOLS>[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          throw new Error('Empty model response stream');
        }

        if (value.type === 'error') {
          await reader.cancel().catch(() => undefined);
          reader = null;
          throw value.error;
        }

        if (value.type === 'abort') {
          await reader.cancel().catch(() => undefined);
          reader = null;
          if (requestSignal?.aborted) {
            return {
              ok: false,
              aborted: true,
              detail: 'Request aborted by client',
              attempts,
            };
          }
          throw new Error('Model attempt aborted or timed out');
        }

        buffered.push(value);

        if (HEALTHY_START_PART_TYPES.has(value.type)) {
          requestSignal?.removeEventListener('abort', onRequestAbort);
          const replayStream = createReplayStream(buffered, reader);
          reader = null;
          const isFallback = candidate.id !== primaryModel.id;
          return {
            ok: true,
            candidate,
            stream: replayStream,
            metadata: {
              modelId: candidate.id,
              modelLabel: candidate.label,
              isFallback,
              ...(isFallback ? { fallbackFrom: primaryModel.label } : {}),
              attemptIndex,
            },
            attempts,
          };
        }
      }
    } catch (error) {
      if (reader) {
        await reader.cancel().catch(() => undefined);
      }

      const classified = classifyModelError(
        error,
        Boolean(requestSignal?.aborted)
      );
      lastDetail = classified.detail;

      const failure: ModelAttemptFailure = {
        modelId: candidate.id,
        kind: classified.kind,
        statusCode: classified.statusCode,
        detail: classified.detail,
        attemptIndex,
      };
      attempts.push(failure);
      onAttemptFailed?.(failure);

      if (classified.kind === 'aborted') {
        return {
          ok: false,
          aborted: true,
          detail: classified.detail,
          attempts,
        };
      }

      if (classified.kind === 'non_retryable') {
        return {
          ok: false,
          aborted: false,
          detail: classified.detail,
          attempts,
        };
      }

      if (classified.kind === 'rate_limited') {
        cooldownTracker.markRateLimited(
          candidate.id,
          now(),
          classified.retryAfterMs
        );
      }
    } finally {
      requestSignal?.removeEventListener('abort', onRequestAbort);
    }
  }

  return {
    ok: false,
    aborted: Boolean(requestSignal?.aborted),
    detail: lastDetail,
    attempts,
  };
}
