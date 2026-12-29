import { createGoogle } from '@ai-sdk/google';
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type ToolSet,
} from 'ai';
import { connection, NextResponse } from 'next/server';
import { verifyAiSessionRequest } from '@/lib/ai/auth';
import { buildFallbackReport } from '@/lib/ai/fallback';
import {
  GUARDRAIL_MODEL_ID,
  buildGuardrailMetadata,
  buildGuardrailRefusalText,
  classifyConsultantInput,
  createGuardrailRefusalStream,
  stripGuardrailTurns,
} from '@/lib/ai/guardrail';
import {
  buildMockMetadata,
  createMockConsultantStream,
  createStalledMockStream,
  resolveAiMode,
} from '@/lib/ai/mock';
import {
  buildGoogleProviderOptions,
  classifyModelError,
  createModelCooldownTracker,
  getCandidateProvider,
  probeAndLockModelStream,
  resolveLiveModelChain,
} from '@/lib/ai/models';
import {
  buildOpenRouterProviderOptions,
  createOpenRouterClient,
} from '@/lib/ai/openrouter';
import { buildConsultantInstructions } from '@/lib/ai/prompts';
import { analyzeRateLimiter, extractClientIp } from '@/lib/ai/rateLimit';
import {
  MAX_ANALYZE_BODY_BYTES,
  extractMessageText,
  validateAnalyzeRequest,
} from '@/lib/ai/schema';
import type {
  AnalyzeMode,
  BusinessScenario,
  ConsultantUIMessage,
  ConsultationRegionContext,
  GuardrailBlockReason,
  MockOutcome,
  SiteComparisonPayload,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type { Language } from '@/lib/i18n/translations';

export const maxDuration = 300;

const CHUNK_TIMEOUT_MS = 20_000;
const PROBE_BUDGET_MS = 50_000;

const modelCooldownTracker = createModelCooldownTracker(60_000);

function buildFallbackJsonResponse(params: {
  status: number;
  code: 'AI_UNAVAILABLE' | 'RATE_LIMITED' | 'AUTH_REQUIRED';
  message: string;
  mode: AnalyzeMode;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
  retryAfterSeconds?: number;
  headers?: Record<string, string>;
}) {
  const fallbackReport =
    params.mode === 'report'
      ? buildFallbackReport({
          language: params.language,
          scenario: params.scenario,
          regionContext: params.regionContext,
          siteEvaluation: params.siteEvaluation,
          comparisonSites: params.comparisonSites,
        })
      : undefined;

  return NextResponse.json(
    {
      code: params.code,
      message: params.message,
      ...(typeof params.retryAfterSeconds === 'number'
        ? { retryAfterSeconds: params.retryAfterSeconds }
        : {}),
      ...(fallbackReport ? { fallbackReport } : {}),
    },
    {
      status: params.status,
      headers: params.headers,
    }
  );
}

function buildGuardrailStreamResponse(params: {
  reason: GuardrailBlockReason;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  messages: ConsultantUIMessage[];
  abortSignal: AbortSignal;
  aiMode: 'mock' | 'live';
}) {
  const metadata = buildGuardrailMetadata(params.language);
  const refusalText = buildGuardrailRefusalText({
    reason: params.reason,
    language: params.language,
    scenario: params.scenario,
    regionContext: params.regionContext,
  });
  const guardrailStream = createGuardrailRefusalStream({
    text: refusalText,
    abortSignal: params.abortSignal,
  });

  const headers: Record<string, string> = {
    'X-AtlasIQ-Guardrail': params.reason,
    'X-AtlasIQ-Model': GUARDRAIL_MODEL_ID,
    'X-AtlasIQ-Fallback': 'false',
  };
  if (params.aiMode === 'mock') {
    headers['X-AtlasIQ-Mode'] = 'mock';
  }

  return createUIMessageStreamResponse({
    stream: toUIMessageStream<ToolSet, ConsultantUIMessage>({
      stream: guardrailStream,
      originalMessages: params.messages,
      sendReasoning: false,
      messageMetadata: ({ part }) => {
        if (part.type === 'start') {
          return metadata;
        }
        return undefined;
      },
      onError: (err) =>
        err instanceof Error ? err.message : 'Guardrail stream error',
    }),
    consumeSseStream: consumeStream,
    headers,
  });
}

export async function GET() {
  await connection();
  const mode = resolveAiMode(process.env.AI_MODE);
  return NextResponse.json(
    { mode },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(req: Request) {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredBytes = Number(contentLengthHeader);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_ANALYZE_BODY_BYTES) {
      return NextResponse.json(
        {
          code: 'VALIDATION_ERROR',
          message: 'Request payload exceeds maximum allowed size.',
        },
        { status: 413 }
      );
    }
  }

  let rawBody: unknown;
  try {
    const rawText = await req.text();
    if (new TextEncoder().encode(rawText).byteLength > MAX_ANALYZE_BODY_BYTES) {
      return NextResponse.json(
        {
          code: 'VALIDATION_ERROR',
          message: 'Request payload exceeds maximum allowed size.',
        },
        { status: 413 }
      );
    }
    rawBody = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      {
        code: 'VALIDATION_ERROR',
        message: 'Invalid JSON request body.',
      },
      { status: 400 }
    );
  }

  const validation = validateAnalyzeRequest(rawBody);
  if (!validation.ok) {
    return NextResponse.json(
      {
        code: validation.code,
        message: validation.message,
      },
      { status: 400 }
    );
  }

  const {
    mode,
    mockOutcome,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites,
    messages,
  } = validation.data;

  const fallbackParams = {
    mode,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites: comparisonSites ?? null,
  };

  const aiMode = resolveAiMode(process.env.AI_MODE);
  const latestUserText = extractMessageText(messages[messages.length - 1]);

  if (aiMode === 'mock') {
    const outcome: MockOutcome = mockOutcome ?? 'success';

    if (outcome === 'service_error') {
      return buildFallbackJsonResponse({
        ...fallbackParams,
        status: 503,
        code: 'AI_UNAVAILABLE',
        message:
          language === 'vi'
            ? 'Dịch vụ AI tạm thời gián đoạn (mô phỏng lỗi 503). Đang trả về báo cáo dự phòng.'
            : 'AI service is temporarily unavailable (simulated 503). Serving deterministic fallback analysis.',
        headers: { 'X-AtlasIQ-Mode': 'mock' },
      });
    }

    if (outcome === 'rate_limited') {
      return buildFallbackJsonResponse({
        ...fallbackParams,
        status: 429,
        code: 'RATE_LIMITED',
        retryAfterSeconds: 45,
        message:
          language === 'vi'
            ? 'Vượt quá giới hạn 5 yêu cầu/phút (mô phỏng 429). Vui lòng thử lại sau 45 giây.'
            : 'Rate limit of 5 requests/minute exceeded (simulated 429). Please wait 45s before retrying.',
        headers: {
          'Retry-After': '45',
          'X-AtlasIQ-Mode': 'mock',
        },
      });
    }

    if (outcome === 'unconfigured') {
      return buildFallbackJsonResponse({
        ...fallbackParams,
        status: 503,
        code: 'AI_UNAVAILABLE',
        message:
          language === 'vi'
            ? 'Khóa API Gemini chưa được cấu hình (mô phỏng). Đang trả về báo cáo dự phòng.'
            : 'Gemini API key is not configured (simulated). Serving deterministic fallback analysis.',
        headers: { 'X-AtlasIQ-Mode': 'mock' },
      });
    }

    if (outcome === 'timeout') {
      const stalledStream = createStalledMockStream(req.signal);
      return createUIMessageStreamResponse({
        stream: toUIMessageStream<ToolSet, ConsultantUIMessage>({
          stream: stalledStream,
          originalMessages: messages,
          sendReasoning: true,
        }),
        consumeSseStream: consumeStream,
        headers: {
          'X-AtlasIQ-Mode': 'mock',
        },
      });
    }

    const guardrailDecision = classifyConsultantInput(latestUserText);
    if (!guardrailDecision.allowed) {
      return buildGuardrailStreamResponse({
        reason: guardrailDecision.reason,
        language,
        scenario,
        regionContext,
        messages,
        abortSignal: req.signal,
        aiMode: 'mock',
      });
    }

    const metadata = buildMockMetadata(outcome);
    const mockStream = createMockConsultantStream({
      mode,
      language,
      scenario,
      regionContext,
      siteEvaluation,
      comparisonSites: comparisonSites ?? null,
      messages,
      abortSignal: req.signal,
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream<ToolSet, ConsultantUIMessage>({
        stream: mockStream,
        originalMessages: messages,
        sendReasoning: true,
        messageMetadata: ({ part }) => {
          if (part.type === 'start') {
            return metadata;
          }
          return undefined;
        },
        onError: (err) =>
          err instanceof Error ? err.message : 'Mock AI stream error',
      }),
      consumeSseStream: consumeStream,
      headers: {
        'X-AtlasIQ-Model': metadata.modelId,
        'X-AtlasIQ-Fallback': String(metadata.isFallback),
        'X-AtlasIQ-Mode': 'mock',
      },
    });
  }

  if (req.signal.aborted) {
    return new Response(null, { status: 499 });
  }

  const authState = verifyAiSessionRequest(req);
  if (authState.authRequired && !authState.authenticated) {
    return buildFallbackJsonResponse({
      ...fallbackParams,
      status: 401,
      code: 'AUTH_REQUIRED',
      message:
        language === 'vi'
          ? 'Vui lòng nhập mật khẩu truy cập AI để sử dụng chế độ trực tiếp.'
          : 'Please enter the AI access password to use live mode.',
      headers: { 'Cache-Control': 'no-store' },
    });
  }

  const liveGuardrailDecision = classifyConsultantInput(latestUserText);
  if (!liveGuardrailDecision.allowed) {
    return buildGuardrailStreamResponse({
      reason: liveGuardrailDecision.reason,
      language,
      scenario,
      regionContext,
      messages,
      abortSignal: req.signal,
      aiMode: 'live',
    });
  }

  const clientIp = extractClientIp(req);
  const rateLimit = analyzeRateLimiter.check(clientIp);
  if (!rateLimit.allowed) {
    return buildFallbackJsonResponse({
      ...fallbackParams,
      status: 429,
      code: 'RATE_LIMITED',
      retryAfterSeconds: rateLimit.retryAfterSeconds,
      message:
        language === 'vi'
          ? `Vượt quá giới hạn 5 yêu cầu/phút. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`
          : `Rate limit of 5 requests/minute exceeded. Please wait ${rateLimit.retryAfterSeconds}s before retrying.`,
      headers: {
        'Retry-After': String(rateLimit.retryAfterSeconds),
      },
    });
  }

  let rateLimitRefunded = false;
  const refundRateLimit = () => {
    if (rateLimitRefunded) return;
    rateLimitRefunded = true;
    analyzeRateLimiter.refund(clientIp, rateLimit.timestamp);
  };

  const googleApiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim() ||
    '';
  const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim() || '';

  if (!googleApiKey && !openRouterApiKey) {
    return buildFallbackJsonResponse({
      ...fallbackParams,
      status: 503,
      code: 'AI_UNAVAILABLE',
      message:
        language === 'vi'
          ? 'Khóa API AI (Gemini / OpenRouter) chưa được cấu hình. Đang trả về báo cáo dự phòng.'
          : 'AI API key (Gemini / OpenRouter) is not configured. Serving deterministic fallback analysis.',
    });
  }

  try {
    const google = googleApiKey ? createGoogle({ apiKey: googleApiKey }) : null;
    const openrouter = openRouterApiKey ? createOpenRouterClient() : null;
    const modelChain = resolveLiveModelChain({
      hasGoogleKey: Boolean(google),
      hasOpenRouterKey: Boolean(openrouter),
      geminiModelsEnv: process.env.GEMINI_MODELS,
      openRouterModelsEnv: process.env.OPENROUTER_MODELS,
      onRejectedOpenRouterModel: (rejectedId) => {
        console.warn(
          `[api/analyze] Ignored non-free OpenRouter model override: ${rejectedId}`
        );
      },
    });
    const instructions = buildConsultantInstructions({
      mode,
      language,
      scenario,
      regionContext,
      siteEvaluation,
      comparisonSites: comparisonSites ?? null,
    });

    const sanitized = stripGuardrailTurns(messages);
    const messagesForModel =
      sanitized.length > 0 ? sanitized : [messages[messages.length - 1]];
    const modelMessages = await convertToModelMessages(messagesForModel);

    const probeResult = await probeAndLockModelStream({
      candidates: modelChain,
      cooldownTracker: modelCooldownTracker,
      requestSignal: req.signal,
      probeBudgetMs: PROBE_BUDGET_MS,
      onAttemptFailed: (info) => {
        console.warn(
          `[api/analyze] Model attempt failed, failing over if possible: ${JSON.stringify(info)}`
        );
      },
      createAttemptStream: ({ candidate, attemptSignal }) => {
        const provider = getCandidateProvider(candidate);
        if (provider === 'openrouter') {
          if (!openrouter) {
            throw new Error('OpenRouter client is not initialized');
          }
          const result = streamText({
            model: openrouter.chat(candidate.id),
            maxRetries: 0,
            instructions,
            messages: modelMessages,
            abortSignal: attemptSignal,
            timeout: {
              chunkMs: CHUNK_TIMEOUT_MS,
            },
            providerOptions: buildOpenRouterProviderOptions(candidate),
            onError: () => {},
          });
          return result.stream;
        }
        if (!google) {
          throw new Error('Google Gemini client is not initialized');
        }
        const result = streamText({
          model: google(candidate.id),
          maxRetries: 0,
          instructions,
          messages: modelMessages,
          abortSignal: attemptSignal,
          timeout: {
            chunkMs: CHUNK_TIMEOUT_MS,
          },
          providerOptions: buildGoogleProviderOptions(candidate),
          onError: () => {},
        });
        return result.stream;
      },
    });

    if (!probeResult.ok) {
      if (probeResult.aborted || req.signal.aborted) {
        return new Response(null, { status: 499 });
      }

      refundRateLimit();

      console.error(
        `[api/analyze] All AI candidates failed: ${JSON.stringify({
          detail: probeResult.detail,
          attempts: probeResult.attempts,
        })}`
      );

      return buildFallbackJsonResponse({
        ...fallbackParams,
        status: 503,
        code: 'AI_UNAVAILABLE',
        message:
          language === 'vi'
            ? 'Dịch vụ AI tạm thời gián đoạn. Đang trả về báo cáo dự phòng.'
            : 'AI service is temporarily unavailable. Serving deterministic fallback analysis.',
      });
    }

    return createUIMessageStreamResponse({
      stream: toUIMessageStream<ToolSet, ConsultantUIMessage>({
        stream: probeResult.stream,
        originalMessages: messages,
        sendReasoning: false,
        messageMetadata: ({ part }) => {
          if (part.type === 'start') {
            return probeResult.metadata;
          }
          return undefined;
        },
        onError: (err) => {
          const provider = getCandidateProvider(probeResult.candidate);
          const classified = classifyModelError(
            err,
            req.signal.aborted,
            provider
          );
          if (
            classified.kind === 'rate_limited' ||
            typeof classified.cooldownMs === 'number' ||
            classified.kind === 'transient'
          ) {
            modelCooldownTracker.markRateLimited(
              probeResult.candidate.id,
              Date.now(),
              classified.cooldownMs ?? classified.retryAfterMs ?? 60_000
            );
          }
          refundRateLimit();
          console.error(
            `[api/analyze] Stream error: ${JSON.stringify({
              modelId: probeResult.candidate.id,
              provider,
              kind: classified.kind,
              statusCode: classified.statusCode,
              detail: classified.detail,
            })}`
          );
          if (classified.kind === 'rate_limited') {
            return 'STREAM_RATE_LIMITED: Upstream model rate limited';
          }
          if (
            classified.statusCode === 503 ||
            /high demand|UNAVAILABLE|overloaded/i.test(classified.detail)
          ) {
            return 'STREAM_OVERLOADED: Upstream model experiencing high demand';
          }
          return 'STREAM_ERROR: Upstream AI stream interrupted';
        },
      }),
      consumeSseStream: consumeStream,
      headers: {
        'X-AtlasIQ-Model': probeResult.metadata.modelId,
        'X-AtlasIQ-Provider': getCandidateProvider(probeResult.candidate),
        'X-AtlasIQ-Fallback': String(probeResult.metadata.isFallback),
      },
    });
  } catch (error) {
    if (req.signal.aborted) {
      return new Response(null, { status: 499 });
    }

    refundRateLimit();

    const errorMessage =
      error instanceof Error ? `${error.name}: ${error.message}` : String(error);
    console.error(`[api/analyze] Unhandled route error: ${errorMessage}`);

    return buildFallbackJsonResponse({
      ...fallbackParams,
      status: 503,
      code: 'AI_UNAVAILABLE',
      message:
        language === 'vi'
          ? 'Dịch vụ AI tạm thời gián đoạn. Đang trả về báo cáo dự phòng.'
          : 'AI service is temporarily unavailable. Serving deterministic fallback analysis.',
    });
  }
}
