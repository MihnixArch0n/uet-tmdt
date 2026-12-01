import { createGoogle } from '@ai-sdk/google';
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
  type ToolSet,
} from 'ai';
import { NextResponse } from 'next/server';
import { buildFallbackReport } from '@/lib/ai/fallback';
import {
  buildGoogleProviderOptions,
  createModelCooldownTracker,
  probeAndLockModelStream,
  resolveGeminiModelChain,
} from '@/lib/ai/models';
import { buildConsultantInstructions } from '@/lib/ai/prompts';
import { analyzeRateLimiter, extractClientIp } from '@/lib/ai/rateLimit';
import { validateAnalyzeRequest } from '@/lib/ai/schema';
import type { ConsultantUIMessage } from '@/types/ai-consultant';

export const maxDuration = 30;

const CHUNK_TIMEOUT_MS = 10_000;
const TOTAL_BUDGET_MS = 28_500;

const geminiCooldownTracker = createModelCooldownTracker(60_000);

export async function POST(req: Request) {
  let rawBody: unknown;
  try {
    rawBody = await req.json();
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

  const { mode, language, scenario, regionContext, siteEvaluation, messages } =
    validation.data;

  const clientIp = extractClientIp(req);
  const rateLimit = analyzeRateLimiter.check(clientIp);
  if (!rateLimit.allowed) {
    const fallbackReport =
      mode === 'report'
        ? buildFallbackReport({
            language,
            scenario,
            regionContext,
            siteEvaluation,
          })
        : undefined;

    return NextResponse.json(
      {
        code: 'RATE_LIMITED',
        message:
          language === 'vi'
            ? `Vượt quá giới hạn 5 yêu cầu/phút. Vui lòng thử lại sau ${rateLimit.retryAfterSeconds} giây.`
            : `Rate limit of 5 requests/minute exceeded. Please wait ${rateLimit.retryAfterSeconds}s before retrying.`,
        retryAfterSeconds: rateLimit.retryAfterSeconds,
        ...(fallbackReport ? { fallbackReport } : {}),
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(rateLimit.retryAfterSeconds),
        },
      }
    );
  }

  const apiKey =
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim() ||
    process.env.GEMINI_API_KEY?.trim();

  if (!apiKey) {
    const fallbackReport =
      mode === 'report'
        ? buildFallbackReport({
            language,
            scenario,
            regionContext,
            siteEvaluation,
          })
        : undefined;

    return NextResponse.json(
      {
        code: 'AI_UNAVAILABLE',
        message:
          language === 'vi'
            ? 'Khóa API Gemini chưa được cấu hình. Đang trả về báo cáo dự phòng.'
            : 'Gemini API key is not configured. Serving deterministic fallback analysis.',
        ...(fallbackReport ? { fallbackReport } : {}),
      },
      { status: 503 }
    );
  }

  try {
    const google = createGoogle({ apiKey });
    const modelChain = resolveGeminiModelChain(process.env.GEMINI_MODELS);
    const instructions = buildConsultantInstructions({
      mode,
      language,
      scenario,
      regionContext,
      siteEvaluation,
    });

    const modelMessages = await convertToModelMessages(messages);

    const probeResult = await probeAndLockModelStream({
      candidates: modelChain,
      cooldownTracker: geminiCooldownTracker,
      requestSignal: req.signal,
      totalBudgetMs: TOTAL_BUDGET_MS,
      onAttemptFailed: (info) => {
        console.warn('[api/analyze] Model attempt failed, failing over if possible:', info);
      },
      createAttemptStream: ({ candidate, firstChunkMs, totalMs }) => {
        const result = streamText({
          model: google(candidate.id),
          maxRetries: 0,
          instructions,
          messages: modelMessages,
          abortSignal: req.signal,
          timeout: {
            firstChunkMs,
            chunkMs: CHUNK_TIMEOUT_MS,
            totalMs,
          },
          providerOptions: buildGoogleProviderOptions(candidate),
        });
        return result.stream;
      },
    });

    if (!probeResult.ok) {
      if (probeResult.aborted || req.signal.aborted) {
        return new Response(null, { status: 499 });
      }

      const fallbackReport =
        mode === 'report'
          ? buildFallbackReport({
              language,
              scenario,
              regionContext,
              siteEvaluation,
            })
          : undefined;

      return NextResponse.json(
        {
          code: 'AI_UNAVAILABLE',
          message:
            language === 'vi'
              ? `Dịch vụ AI tạm thời gián đoạn (${probeResult.detail}). Đang trả về báo cáo dự phòng.`
              : `AI service is temporarily unavailable (${probeResult.detail}). Serving deterministic fallback analysis.`,
          ...(fallbackReport ? { fallbackReport } : {}),
        },
        { status: 503 }
      );
    }

    return createUIMessageStreamResponse({
      stream: toUIMessageStream<ToolSet, ConsultantUIMessage>({
        stream: probeResult.stream,
        originalMessages: messages,
        sendReasoning: true,
        messageMetadata: ({ part }) => {
          if (part.type === 'start') {
            return probeResult.metadata;
          }
          return undefined;
        },
        onError: (err) =>
          err instanceof Error ? err.message : 'Upstream AI error',
      }),
      consumeSseStream: consumeStream,
      headers: {
        'X-AtlasIQ-Model': probeResult.metadata.modelId,
        'X-AtlasIQ-Fallback': String(probeResult.metadata.isFallback),
      },
    });
  } catch (error) {
    if (req.signal.aborted) {
      return new Response(null, { status: 499 });
    }

    const fallbackReport =
      mode === 'report'
        ? buildFallbackReport({
            language,
            scenario,
            regionContext,
            siteEvaluation,
          })
        : undefined;

    const detail = error instanceof Error ? error.message : 'Upstream AI error';
    return NextResponse.json(
      {
        code: 'AI_UNAVAILABLE',
        message:
          language === 'vi'
            ? `Dịch vụ AI tạm thời gián đoạn (${detail}). Đang trả về báo cáo dự phòng.`
            : `AI service is temporarily unavailable (${detail}). Serving deterministic fallback analysis.`,
        ...(fallbackReport ? { fallbackReport } : {}),
      },
      { status: 503 }
    );
  }
}
