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

/**
 * Parses a structured JSON error payload returned by POST /api/analyze.
 */
export function parseApiErrorBody(
  status: number,
  parsed: Record<string, unknown>
): ParsedApiErrorPayload {
  return {
    status,
    code: typeof parsed.code === 'string' ? parsed.code : undefined,
    message: typeof parsed.message === 'string' ? parsed.message : undefined,
    retryAfterSeconds:
      typeof parsed.retryAfterSeconds === 'number' &&
      Number.isFinite(parsed.retryAfterSeconds)
        ? parsed.retryAfterSeconds
        : undefined,
    fallbackReport:
      typeof parsed.fallbackReport === 'string'
        ? parsed.fallbackReport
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
          parsed = (await response.clone().json()) as Record<string, unknown>;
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
  language: Language
): FailedFollowUpState {
  let errorMessage =
    language === 'vi'
      ? 'Không thể gửi câu hỏi nối tiếp. Dữ liệu báo cáo trước đó vẫn được giữ nguyên.'
      : 'Unable to complete follow-up question. Prior conversation turns remain preserved.';

  if (apiErr?.status === 429) {
    const waitSec = apiErr.retryAfterSeconds ?? 60;
    errorMessage =
      language === 'vi'
        ? `Vượt quá giới hạn 5 yêu cầu/phút. Vui lòng chờ ${waitSec} giây rồi thử lại.`
        : `Rate limit exceeded (5 req/min). Please wait ${waitSec}s and retry.`;
  } else if (apiErr?.message) {
    errorMessage = apiErr.message;
  }

  return {
    question,
    errorMessage,
    retryAfterSeconds: apiErr?.retryAfterSeconds,
  };
}
