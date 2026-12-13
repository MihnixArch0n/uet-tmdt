import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  countCompletedFollowUps,
  getFollowUpMessages,
  getPrimaryReportMessage,
  getPrimaryReportText,
  getReasoningText,
  hasActiveReasoningPart,
  parseApiErrorBody,
  resolveFollowUpErrorState,
  resolveReportErrorFallback,
} from '@/lib/ai/consultationState';
import type { ConsultantUIMessage } from '@/types/ai-consultant';

function msg(
  id: string,
  role: 'user' | 'assistant',
  parts: ConsultantUIMessage['parts']
): ConsultantUIMessage {
  return { id, role, parts };
}

describe('consultationState message helpers', () => {
  it('extracts primary report and follow-up messages based on primary assistant position', () => {
    const messages: ConsultantUIMessage[] = [
      msg('u0', 'user', [{ type: 'text', text: 'Generate report' }]),
      msg('a0', 'assistant', [
        { type: 'reasoning', text: 'Step 1\nStep 2' },
        { type: 'text', text: '## 1. Executive Summary' },
      ]),
      msg('u1', 'user', [{ type: 'text', text: 'Rent costs?' }]),
      msg('a1', 'assistant', [{ type: 'text', text: 'Around 25M/month' }]),
    ];

    assert.equal(getPrimaryReportMessage(messages)?.id, 'a0');
    assert.equal(getPrimaryReportText(messages), '## 1. Executive Summary');
    assert.equal(getReasoningText(messages[1]), 'Step 1\nStep 2');
    assert.deepEqual(
      getFollowUpMessages(messages).map((m) => m.id),
      ['u1', 'a1']
    );
    assert.equal(countCompletedFollowUps(messages), 1);
  });

  it('detects active reasoning before text arrives', () => {
    const reasoningOnly: ConsultantUIMessage[] = [
      msg('u0', 'user', [{ type: 'text', text: 'Analyze' }]),
      msg('a0', 'assistant', [{ type: 'reasoning', text: 'Thinking...' }]),
    ];
    assert.equal(hasActiveReasoningPart(reasoningOnly), true);

    const withText: ConsultantUIMessage[] = [
      msg('u0', 'user', [{ type: 'text', text: 'Analyze' }]),
      msg('a0', 'assistant', [
        { type: 'reasoning', text: 'Thinking...' },
        { type: 'text', text: 'Done' },
      ]),
    ];
    assert.equal(hasActiveReasoningPart(withText), false);
  });
});

describe('consultationState error resolution helpers', () => {
  it('parses API error payloads and maps report fallback reasons', () => {
    const rateLimited = parseApiErrorBody(429, {
      code: 'RATE_LIMITED',
      message: 'Too many requests',
      retryAfterSeconds: 45,
      fallbackReport: '## Fallback',
    });
    assert.deepEqual(resolveReportErrorFallback(rateLimited, true), {
      reason: 'rate_limited',
      customReport: '## Fallback',
      retryAfterSeconds: 45,
    });

    const unconfigured = parseApiErrorBody(503, {
      code: 'AI_UNAVAILABLE',
      message: 'Gemini API key is not configured.',
    });
    assert.deepEqual(resolveReportErrorFallback(unconfigured, true), {
      reason: 'unconfigured',
      customReport: null,
      retryAfterSeconds: null,
    });

    assert.deepEqual(resolveReportErrorFallback(null, false), {
      reason: 'offline',
      customReport: null,
      retryAfterSeconds: null,
    });
  });

  it('formats localized follow-up error state for 429 and custom messages', () => {
    const err429 = parseApiErrorBody(429, { retryAfterSeconds: 30 });
    const viState = resolveFollowUpErrorState('Câu hỏi?', err429, 'vi');
    assert.equal(viState.question, 'Câu hỏi?');
    assert.equal(viState.retryAfterSeconds, 30);
    assert.match(viState.errorMessage, /30 giây/);

    const customErr = parseApiErrorBody(503, { message: 'Custom failure' });
    const enState = resolveFollowUpErrorState('Question?', customErr, 'en');
    assert.equal(enState.errorMessage, 'Custom failure');
  });
});
