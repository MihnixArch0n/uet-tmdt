import { DefaultChatTransport } from 'ai';
import type { Language } from '@/lib/i18n/translations';
import { extractMessageText, MAX_FOLLOWUP_TURNS } from '@/lib/ai/schema';
import type {
  ConsultantUIMessage,
  FailedFollowUpState,
  FallbackReason,
} from '@/types/ai-consultant';

export interface ParsedApiErrorPayload {
  status: number;
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
  fallbackReport?: string;
}

export interface ParsedStreamError {
  kind: 'overloaded' | 'rate_limited' | 'stream_error';
  fallbackReason: FallbackReason;
  localizedMessage: string;
}

const STREAM_OVERLOADED_RE = /high demand|UNAVAILABLE|overloaded/i;
const STREAM_RATE_LIMITED_RE = /rate[- ]?limit|429/i;

/**
 * Classifies a mid-stream SSE/SDK error into a structured, localized descriptor.
 */
export function parseStreamError(
  error: unknown,
  language: Language
): ParsedStreamError {
  const raw = error instanceof Error ? error.message : String(error ?? '');

  if (raw.includes('STREAM_OVERLOADED:') || STREAM_OVERLOADED_RE.test(raw)) {
    return {
      kind: 'overloaded',
      fallbackReason: 'service_error',
      localizedMessage:
        language === 'vi'
          ? 'Model AI đang quá tải tạm thời. Vui lòng thử lại sau ít giây.'
          : 'AI model is temporarily overloaded. Please retry in a few seconds.',
    };
  }

  if (
    raw.includes('STREAM_RATE_LIMITED:') ||
    STREAM_RATE_LIMITED_RE.test(raw)
  ) {
    return {
      kind: 'rate_limited',
      fallbackReason: 'rate_limited',
      localizedMessage:
        language === 'vi'
          ? 'Vượt quá giới hạn tần suất từ dịch vụ AI. Vui lòng thử lại sau ít giây.'
          : 'AI service rate limit exceeded. Please retry in a few seconds.',
    };
  }

  return {
    kind: 'stream_error',
    fallbackReason: 'service_error',
    localizedMessage:
      language === 'vi'
        ? 'Kết nối tới dịch vụ AI bị gián đoạn giữa chừng. Vui lòng thử lại.'
        : 'Connection to the AI service was interrupted mid-stream. Please retry.',
  };
}

/**
 * Returns true when a mid-stream failure has produced enough text to preserve instead of discarding.
 */
export function hasSubstantialPartialText(
  text: string,
  isFollowUp: boolean
): boolean {
  return text.trim().length >= (isFollowUp ? 60 : 120);
}

/**
 * Determines whether a failed stream should trigger a single automatic retry.
 */
export function shouldAutoRetryMidStream(params: {
  isUserAbort: boolean;
  isOnline: boolean;
  apiErr: ParsedApiErrorPayload | null;
  retryCount: number;
  currentTextLength: number;
  isFollowUp: boolean;
  isMockMode: boolean;
}): boolean {
  const threshold = params.isFollowUp ? 60 : 120;
  return (
    !params.isUserAbort &&
    params.isOnline &&
    !params.isMockMode &&
    params.apiErr === null &&
    params.retryCount < 1 &&
    params.currentTextLength < threshold
  );
}

/**
 * Parses a structured JSON error payload returned by POST /api/analyze.
 */
export function parseApiErrorBody(
  status: number,
  parsed: unknown
): ParsedApiErrorPayload {
  const record =
    parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  return {
    status,
    code: typeof record.code === 'string' ? record.code : undefined,
    message: typeof record.message === 'string' ? record.message : undefined,
    retryAfterSeconds:
      typeof record.retryAfterSeconds === 'number' &&
      Number.isFinite(record.retryAfterSeconds)
        ? record.retryAfterSeconds
        : undefined,
    fallbackReport:
      typeof record.fallbackReport === 'string'
        ? record.fallbackReport
        : undefined,
  };
}

/**
 * Creates a DefaultChatTransport for /api/analyze that captures structured API error payloads.
 */
export function createAnalyzeTransport() {
  let lastError: ParsedApiErrorPayload | null = null;

  const transport = new DefaultChatTransport<ConsultantUIMessage>({
    api: '/api/analyze',
    fetch: async (input, init) => {
      lastError = null;
      const response = await fetch(input, init);
      if (!response.ok) {
        let parsed: Record<string, unknown> = {};
        try {
          const raw: unknown = await response.clone().json();
          if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
            parsed = raw as Record<string, unknown>;
          }
        } catch {
          // ignore non-json error body
        }
        lastError = parseApiErrorBody(response.status, parsed);
      }
      return response;
    },
  });

  return {
    transport,
    getLastError: () => lastError,
    clearLastError: () => {
      lastError = null;
    },
  };
}

/**
 * Returns the first assistant message (the primary strategic report), if present.
 */
export function getPrimaryReportMessage(
  messages: ConsultantUIMessage[]
): ConsultantUIMessage | undefined {
  return messages.find((m) => m.role === 'assistant');
}

/**
 * Extracts text from the primary strategic report assistant message.
 */
export function getPrimaryReportText(messages: ConsultantUIMessage[]): string {
  const firstAssistant = getPrimaryReportMessage(messages);
  if (!firstAssistant) return '';
  return extractMessageText(firstAssistant);
}

/**
 * Returns messages belonging to follow-up Q&A turns (everything after the primary report).
 */
export function getFollowUpMessages(
  messages: ConsultantUIMessage[]
): ConsultantUIMessage[] {
  const primaryIdx = messages.findIndex((m) => m.role === 'assistant');
  if (primaryIdx === -1) return [];
  return messages.slice(primaryIdx + 1);
}

/**
 * Extracts concatenated reasoning text from an assistant UIMessage.
 */
export function getReasoningText(message: ConsultantUIMessage): string {
  if (!Array.isArray(message.parts)) return '';
  return message.parts
    .filter(
      (p) => p.type === 'reasoning' && 'text' in p && typeof p.text === 'string'
    )
    .map((p) => ('text' in p && typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();
}

/**
 * Returns true while the latest assistant turn has started reasoning but has not emitted text yet.
 */
export function hasActiveReasoningPart(messages: ConsultantUIMessage[]): boolean {
  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant');
  if (!lastAssistant || !Array.isArray(lastAssistant.parts)) return false;
  const hasReasoning = lastAssistant.parts.some((p) => p.type === 'reasoning');
  const hasText = lastAssistant.parts.some(
    (p) => p.type === 'text' && typeof p.text === 'string' && p.text.length > 0
  );
  return hasReasoning && !hasText;
}

/**
 * Counts completed follow-up turns (user turns after the initial report trigger), capped at MAX_FOLLOWUP_TURNS.
 */
export function countCompletedFollowUps(
  messages: ConsultantUIMessage[]
): number {
  const userCount = messages.filter((m) => m.role === 'user').length;
  return Math.min(MAX_FOLLOWUP_TURNS, Math.max(0, userCount - 1));
}

/**
 * Maps a report-generation API error or offline state to deterministic fallback parameters.
 */
export function resolveReportErrorFallback(
  apiErr: ParsedApiErrorPayload | null,
  isOnline: boolean
): {
  reason: FallbackReason;
  customReport: string | null;
  retryAfterSeconds: number | null;
} {
  if (apiErr?.status === 401 || apiErr?.code === 'AUTH_REQUIRED') {
    return {
      reason: 'auth_required',
      customReport: apiErr?.fallbackReport ?? null,
      retryAfterSeconds: null,
    };
  }
  if (apiErr?.status === 429) {
    return {
      reason: 'rate_limited',
      customReport: apiErr.fallbackReport ?? null,
      retryAfterSeconds: apiErr.retryAfterSeconds ?? 60,
    };
  }
  if (apiErr?.status === 503) {
    const lowerMsg = apiErr.message?.toLowerCase() ?? '';
    const isUnconfigured =
      apiErr.code === 'AI_UNCONFIGURED' ||
      lowerMsg.includes('not configured') ||
      lowerMsg.includes('chưa được cấu hình');
    return {
      reason: isUnconfigured ? 'unconfigured' : 'service_error',
      customReport: apiErr.fallbackReport ?? null,
      retryAfterSeconds: null,
    };
  }
  if (!isOnline) {
    return {
      reason: 'offline',
      customReport: null,
      retryAfterSeconds: null,
    };
  }
  return {
    reason: 'service_error',
    customReport: null,
    retryAfterSeconds: null,
  };
}

/**
 * Maps a failed follow-up API error into a localized FailedFollowUpState while preserving prior turns.
 */
export function resolveFollowUpErrorState(
  question: string,
  apiErr: ParsedApiErrorPayload | null,
  language: Language,
  streamError?: unknown
): FailedFollowUpState {
  let errorMessage =
    language === 'vi'
      ? 'Không thể gửi câu hỏi nối tiếp. Dữ liệu báo cáo trước đó vẫn được giữ nguyên.'
      : 'Unable to complete follow-up question. Prior conversation turns remain preserved.';

  if (apiErr?.status === 401 || apiErr?.code === 'AUTH_REQUIRED') {
    errorMessage =
      language === 'vi'
        ? 'Phiên truy cập AI Live đã hết hạn. Vui lòng thử lại sau khi làm mới phiên.'
        : 'Live AI session has expired. Please refresh your session and retry.';
  } else if (apiErr?.status === 429) {
    const waitSec = apiErr.retryAfterSeconds ?? 60;
    errorMessage =
      language === 'vi'
        ? `Vượt quá giới hạn 5 yêu cầu/phút. Vui lòng chờ ${waitSec} giây rồi thử lại.`
        : `Rate limit exceeded (5 req/min). Please wait ${waitSec}s and retry.`;
  } else if (apiErr?.message) {
    errorMessage = apiErr.message;
  } else if (streamError !== undefined && streamError !== null) {
    errorMessage = parseStreamError(streamError, language).localizedMessage;
  }

  return {
    question,
    errorMessage,
    retryAfterSeconds: apiErr?.retryAfterSeconds,
  };
}
