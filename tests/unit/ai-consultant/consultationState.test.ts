import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  countCompletedFollowUps,
  getFollowUpMessages,
  getPrimaryReportMessage,
  getPrimaryReportText,
  getReasoningText,
  hasActiveReasoningPart,
  hasSubstantialPartialText,
  parseApiErrorBody,
  parseStreamError,
  resolveFollowUpErrorState,
  resolveReportErrorFallback,
  shouldAutoRetryMidStream,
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

    const unconfiguredByCode = parseApiErrorBody(503, {
      code: 'AI_UNCONFIGURED',
      message: 'Service unavailable',
    });
    assert.deepEqual(resolveReportErrorFallback(unconfiguredByCode, true), {
      reason: 'unconfigured',
      customReport: null,
      retryAfterSeconds: null,
    });

    assert.deepEqual(parseApiErrorBody(500, null), {
      status: 500,
      code: undefined,
      message: undefined,
      retryAfterSeconds: undefined,
      fallbackReport: undefined,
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

    const authRequired = parseApiErrorBody(401, {
      code: 'AUTH_REQUIRED',
      message: 'Authentication required',
      fallbackReport: '## Silent Fallback',
    });
    assert.deepEqual(resolveReportErrorFallback(authRequired, true), {
      reason: 'auth_required',
      customReport: '## Silent Fallback',
      retryAfterSeconds: null,
    });

    const authByCodeOnly = parseApiErrorBody(403, {
      code: 'AUTH_REQUIRED',
    });
    assert.deepEqual(resolveReportErrorFallback(authByCodeOnly, true), {
      reason: 'auth_required',
      customReport: null,
      retryAfterSeconds: null,
    });

    assert.deepEqual(resolveReportErrorFallback(null, false), {
      reason: 'offline',
      customReport: null,
      retryAfterSeconds: null,
    });
  });

  it('formats neutral localized follow-up error state on 401 / AUTH_REQUIRED without leaking hidden entry points', () => {
    const err401 = parseApiErrorBody(401, {
      code: 'AUTH_REQUIRED',
      message: 'Please unlock at /unlock or Ctrl+Shift+L',
    });

    const viState = resolveFollowUpErrorState('Phân tích thêm?', err401, 'vi');
    assert.equal(viState.question, 'Phân tích thêm?');
    assert.match(viState.errorMessage, /phiên/i);
    assert.doesNotMatch(viState.errorMessage, /\/unlock/i);
    assert.doesNotMatch(viState.errorMessage, /Ctrl\+Shift\+L/i);

    const enState = resolveFollowUpErrorState('More details?', err401, 'en');
    assert.equal(enState.question, 'More details?');
    assert.match(enState.errorMessage, /session/i);
    assert.doesNotMatch(enState.errorMessage, /\/unlock/i);
    assert.doesNotMatch(enState.errorMessage, /Ctrl\+Shift\+L/i);

    const byCode = parseApiErrorBody(403, { code: 'AUTH_REQUIRED' });
    const enByCode = resolveFollowUpErrorState('More details?', byCode, 'en');
    assert.equal(enByCode.errorMessage, enState.errorMessage);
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

  it('classifies mid-stream errors via parseStreamError', () => {
    const overloaded = parseStreamError(
      new Error('STREAM_OVERLOADED: model experiencing high demand'),
      'vi'
    );
    assert.equal(overloaded.kind, 'overloaded');
    assert.equal(overloaded.fallbackReason, 'service_error');
    assert.match(overloaded.localizedMessage, /quá tải/i);

    const rateLimited = parseStreamError(
      new Error('STREAM_RATE_LIMITED: upstream 429'),
      'en'
    );
    assert.equal(rateLimited.kind, 'rate_limited');
    assert.equal(rateLimited.fallbackReason, 'rate_limited');
    assert.match(rateLimited.localizedMessage, /rate limit/i);

    const generic = parseStreamError(new Error('socket hang up'), 'en');
    assert.equal(generic.kind, 'stream_error');
    assert.equal(generic.fallbackReason, 'service_error');
    assert.match(generic.localizedMessage, /interrupted/i);
  });

  it('surfaces localized streamError messages in resolveFollowUpErrorState when apiErr is null', () => {
    const overloadedState = resolveFollowUpErrorState(
      'Phân tích thêm?',
      null,
      'vi',
      new Error('STREAM_OVERLOADED: UNAVAILABLE')
    );
    assert.match(overloadedState.errorMessage, /quá tải/i);

    const rateState = resolveFollowUpErrorState(
      'More detail?',
      null,
      'en',
      new Error('STREAM_RATE_LIMITED: quota exceeded')
    );
    assert.match(rateState.errorMessage, /rate limit/i);
  });

  it('evaluates hasSubstantialPartialText thresholds for report vs follow-up', () => {
    assert.equal(hasSubstantialPartialText('a'.repeat(119), false), false);
    assert.equal(hasSubstantialPartialText('a'.repeat(120), false), true);
    assert.equal(hasSubstantialPartialText('  ' + 'a'.repeat(59) + '  ', true), false);
    assert.equal(hasSubstantialPartialText('  ' + 'a'.repeat(60) + '  ', true), true);
  });

  it('gates shouldAutoRetryMidStream accurately', () => {
    const base = {
      isUserAbort: false,
      isOnline: true,
      apiErr: null,
      retryCount: 0,
      currentTextLength: 0,
      isFollowUp: false,
      isMockMode: false,
    };

    assert.equal(shouldAutoRetryMidStream(base), true);
    assert.equal(shouldAutoRetryMidStream({ ...base, currentTextLength: 119 }), true);
    assert.equal(shouldAutoRetryMidStream({ ...base, currentTextLength: 120 }), false);
    assert.equal(
      shouldAutoRetryMidStream({ ...base, isFollowUp: true, currentTextLength: 59 }),
      true
    );
    assert.equal(
      shouldAutoRetryMidStream({ ...base, isFollowUp: true, currentTextLength: 60 }),
      false
    );
    assert.equal(shouldAutoRetryMidStream({ ...base, isUserAbort: true }), false);
    assert.equal(shouldAutoRetryMidStream({ ...base, isOnline: false }), false);
    assert.equal(shouldAutoRetryMidStream({ ...base, isMockMode: true }), false);
    assert.equal(shouldAutoRetryMidStream({ ...base, retryCount: 1 }), false);
    assert.equal(
      shouldAutoRetryMidStream({ ...base, apiErr: parseApiErrorBody(429, {}) }),
      false
    );
  });
});
