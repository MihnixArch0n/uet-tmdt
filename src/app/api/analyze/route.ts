import { createGoogle, type GoogleLanguageModelOptions } from '@ai-sdk/google';
import {
  consumeStream,
  convertToModelMessages,
  createUIMessageStreamResponse,
  streamText,
  toUIMessageStream,
} from 'ai';
import { NextResponse } from 'next/server';
import { buildFallbackReport } from '@/lib/ai/fallback';
import { buildConsultantInstructions } from '@/lib/ai/prompts';
import { analyzeRateLimiter, extractClientIp } from '@/lib/ai/rateLimit';
import { validateAnalyzeRequest } from '@/lib/ai/schema';

export const maxDuration = 30;

const FIRST_CHUNK_TIMEOUT_MS = 10_000;
const CHUNK_TIMEOUT_MS = 10_000;
const TOTAL_TIMEOUT_MS = 30_000;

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
    const instructions = buildConsultantInstructions({
      mode,
      language,
      scenario,
      regionContext,
      siteEvaluation,
    });

    const modelMessages = await convertToModelMessages(messages);

    const result = streamText({
      model: google('gemini-4-hydrogen'),
      maxRetries: 0,
      instructions,
      messages: modelMessages,
      abortSignal: req.signal,
      timeout: {
        firstChunkMs: FIRST_CHUNK_TIMEOUT_MS,
        chunkMs: CHUNK_TIMEOUT_MS,
        totalMs: TOTAL_TIMEOUT_MS,
      },
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingLevel: 'low',
            includeThoughts: true,
          },
        } satisfies GoogleLanguageModelOptions,
      },
    });

    return createUIMessageStreamResponse({
      stream: toUIMessageStream({
        stream: result.stream,
        sendReasoning: true,
        onError: (err) =>
          err instanceof Error ? err.message : 'Upstream AI error',
      }),
      consumeSseStream: consumeStream,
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
