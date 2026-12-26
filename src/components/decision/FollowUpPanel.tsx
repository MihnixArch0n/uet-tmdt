'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  Check,
  Lock,
  MessageSquarePlus,
  RefreshCw,
  Send,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import { MAX_FOLLOWUP_LENGTH, MAX_FOLLOWUP_TURNS } from '@/lib/ai/schema';
import type {
  BusinessScenario,
  FailedFollowUpState,
} from '@/types/ai-consultant';

interface FollowUpPanelProps {
  scenario: BusinessScenario;
  followUpCount: number;
  isFallbackMode: boolean;
  isGenerating: boolean;
  lastFailedFollowUp: FailedFollowUpState | null;
  onSubmitQuestion: (question: string) => void;
  onRetryFailed: () => void;
  askedQuestions?: string[];
}

export function FollowUpPanel({
  scenario,
  followUpCount,
  isFallbackMode,
  isGenerating,
  lastFailedFollowUp,
  onSubmitQuestion,
  onRetryFailed,
  askedQuestions = [],
}: FollowUpPanelProps) {
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];
  const [draft, setDraft] = useState('');

  if (isFallbackMode) {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-100/70 dark:bg-zinc-900/60 px-3.5 py-2.5 flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
        <Lock className="w-4 h-4 text-zinc-400 shrink-0" />
        <span>{copy.fallbackFollowUpDisabled}</span>
      </div>
    );
  }

  const trimmed = draft.trim();
  const isTooLong = trimmed.length > MAX_FOLLOWUP_LENGTH;
  const remainingTurns = Math.max(0, MAX_FOLLOWUP_TURNS - followUpCount);
  const limitReached = remainingTurns <= 0;
  const canSubmit =
    !isGenerating && !limitReached && trimmed.length > 0 && !isTooLong;

  const suggestedQuestions = copy.suggestedQuestions[scenario];
  const askedSet = new Set(askedQuestions.map((q) => q.trim()));
  const askedLabel = language === 'vi' ? 'Đã hỏi' : 'Asked';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmitQuestion(trimmed);
    setDraft('');
  };

  return (
    <section
      aria-label={copy.followUpTitle}
      className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 p-3.5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200">
          <MessageSquarePlus className="w-4 h-4 text-indigo-500 shrink-0" />
          <span>{copy.followUpTitle}</span>
        </div>
        <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {limitReached
            ? copy.followUpLimitReached
            : copy.followUpRemaining.replace('{count}', String(remainingTurns))}
        </span>
      </div>

      <div className="space-y-1.5">
        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
          {copy.suggestedQuestionsTitle}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {suggestedQuestions.map((question) => {
            const isAsked = askedSet.has(question.trim());
            return (
              <button
                key={question}
                type="button"
                disabled={isGenerating || limitReached || isAsked}
                onClick={() => onSubmitQuestion(question)}
                className={`inline-flex items-center gap-1.5 text-left text-[11px] px-2.5 py-1.5 rounded-lg border transition-colors ${
                  isAsked
                    ? 'border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 opacity-80 cursor-not-allowed'
                    : 'border-indigo-200/80 dark:border-indigo-800/60 bg-indigo-50/60 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100/80 dark:hover:bg-indigo-900/40 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer'
                }`}
              >
                {isAsked && (
                  <Check
                    className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0"
                    aria-hidden="true"
                  />
                )}
                <span>{question}</span>
                {isAsked && (
                  <span className="text-[10px] font-semibold opacity-80 shrink-0">
                    ({askedLabel})
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {lastFailedFollowUp && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-300/80 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
          <div className="flex items-start gap-2 flex-1 min-w-[200px]">
            <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="font-medium break-words">
                {lastFailedFollowUp.errorMessage}
              </p>
              <p className="text-[11px] opacity-80 truncate max-w-full">
                “{lastFailedFollowUp.question}”
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isGenerating || limitReached}
            onClick={onRetryFailed}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold text-[11px] cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>{copy.followUpRetry}</span>
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-1.5">
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            disabled={isGenerating || limitReached}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={
              limitReached ? copy.followUpLimitReached : copy.followUpPlaceholder
            }
            aria-label={copy.followUpPlaceholder}
            aria-invalid={isTooLong}
            className={`flex-1 px-3 py-2 rounded-xl text-xs bg-zinc-50 dark:bg-zinc-800/80 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 border focus:outline-none transition-colors disabled:opacity-60 ${
              isTooLong
                ? 'border-rose-500 focus:border-rose-500'
                : 'border-zinc-200 dark:border-zinc-700 focus:border-indigo-500'
            }`}
          />
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer transition-colors shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{copy.followUpSend}</span>
          </button>
        </div>

        <div className="flex items-center justify-between text-[11px]">
          <span
            aria-hidden={!isTooLong}
            className={
              isTooLong
                ? 'text-rose-600 dark:text-rose-400 font-medium'
                : 'text-transparent select-none'
            }
          >
            {isTooLong
              ? copy.followUpTooLong.replace('{length}', String(trimmed.length))
              : '\u00A0'}
          </span>
          <span
            className={`tabular-nums ${
              isTooLong
                ? 'text-rose-600 dark:text-rose-400 font-semibold'
                : 'text-zinc-400 dark:text-zinc-500'
            }`}
          >
            {trimmed.length}/{MAX_FOLLOWUP_LENGTH}
          </span>
        </div>
      </form>
    </section>
  );
}
