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
  buildMockMetadata,
  createMockConsultantStream,
  createStalledMockStream,
  resolveAiMode,
} from '@/lib/ai/mock';
import {
  buildGoogleProviderOptions,
  createModelCooldownTracker,
  probeAndLockModelStream,
  resolveGeminiModelChain,
} from '@/lib/ai/models';
import { buildConsultantInstructions } from '@/lib/ai/prompts';
import { analyzeRateLimiter, extractClientIp } from '@/lib/ai/rateLimit';
import { validateAnalyzeRequest } from '@/lib/ai/schema';
import type { ConsultantUIMessage, MockOutcome } from '@/types/ai-consultant';

export const maxDuration = 30;

const CHUNK_TIMEOUT_MS = 10_000;
const TOTAL_BUDGET_MS = 28_500;

const geminiCooldownTracker = createModelCooldownTracker(60_000);

export async function GET() {
  const mode = resolveAiMode(process.env.AI_MODE);
  return NextResponse.json(
    { mode },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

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

  const {
    mode,
    mockOutcome,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    messages,
  } = validation.data;

  const maybeFallbackReport = () =>
    mode === 'report'
      ? buildFallbackReport({
          language,
          scenario,
          regionContext,
          siteEvaluation,
        })
      : undefined;

  const aiMode = resolveAiMode(process.env.AI_MODE);
  if (aiMode === 'mock') {
    const outcome: MockOutcome = mockOutcome ?? 'success';

    if (outcome === 'service_error') {
      const fallbackReport = maybeFallbackReport();
      return NextResponse.json(
        {
          code: 'AI_UNAVAILABLE',
          message:
            language === 'vi'
              ? 'Dịch vụ AI tạm thời gián đoạn (mô phỏng lỗi 503). Đang trả về báo cáo dự phòng.'
              : 'AI service is temporarily unavailable (simulated 503). Serving deterministic fallback analysis.',
          ...(fallbackReport ? { fallbackReport } : {}),
        },
        {
          status: 503,
          headers: { 'X-AtlasIQ-Mode': 'mock' },
        }
      );
    }

    if (outcome === 'rate_limited') {
      const fallbackReport = maybeFallbackReport();
      return NextResponse.json(
        {
          code: 'RATE_LIMITED',
          message:
            language === 'vi'
              ? 'Vượt quá giới hạn 5 yêu cầu/phút (mô phỏng 429). Vui lòng thử lại sau 45 giây.'
              : 'Rate limit of 5 requests/minute exceeded (simulated 429). Please wait 45s before retrying.',
          retryAfterSeconds: 45,
          ...(fallbackReport ? { fallbackReport } : {}),
        },
        {
          status: 429,
          headers: {
            'Retry-After': '45',
            'X-AtlasIQ-Mode': 'mock',
          },
        }
      );
    }

    if (outcome === 'unconfigured') {
      const fallbackReport = maybeFallbackReport();
      return NextResponse.json(
        {
          code: 'AI_UNAVAILABLE',
          message:
            language === 'vi'
              ? 'Khóa API Gemini chưa được cấu hình (mô phỏng). Đang trả về báo cáo dự phòng.'
              : 'Gemini API key is not configured (simulated). Serving deterministic fallback analysis.',
          ...(fallbackReport ? { fallbackReport } : {}),
        },
        {
          status: 503,
          headers: { 'X-AtlasIQ-Mode': 'mock' },
        }
      );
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

    const metadata = buildMockMetadata(outcome);
    const mockStream = createMockConsultantStream({
      mode,
      language,
      scenario,
      regionContext,
      siteEvaluation,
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
