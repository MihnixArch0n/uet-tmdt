'use client';

import React from 'react';
import { FlaskConical, X } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import type { MockOutcome } from '@/types/ai-consultant';

interface MockControlsPanelProps {
  outcome: MockOutcome;
  onChange: (next: MockOutcome) => void;
  onHide: () => void;
  disabled?: boolean;
}

const OUTCOME_ORDER: readonly MockOutcome[] = [
  'success',
  'model_failover',
  'service_error',
  'rate_limited',
  'unconfigured',
  'timeout',
];

export function MockControlsPanel({
  outcome,
  onChange,
  onHide,
  disabled = false,
}: MockControlsPanelProps) {
  const { language } = useTranslation();
  const mc = AI_DIALOG_COPY[language].mockControls;

  return (
    <div
      data-testid="mock-controls-panel"
      className="rounded-xl border border-amber-300/90 dark:border-amber-700/70 bg-amber-50/90 dark:bg-amber-950/35 px-3.5 py-3 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold tracking-wide bg-amber-200/80 dark:bg-amber-900/70 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-700">
            <FlaskConical className="w-3 h-3" />
            <span>{mc.badge}</span>
          </span>
          <span className="text-xs font-semibold text-amber-950 dark:text-amber-100">
            {mc.title}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[10px] font-mono text-amber-800/80 dark:text-amber-300/80 hidden sm:inline">
            {mc.shortcutHint}
          </span>
          <button
            type="button"
            onClick={onHide}
            disabled={disabled}
            title={mc.hide}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-medium text-amber-900 dark:text-amber-200 hover:bg-amber-200/60 dark:hover:bg-amber-900/50 disabled:opacity-50 cursor-pointer transition-colors"
          >
            <X className="w-3.5 h-3.5" />
            <span>{mc.hide}</span>
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {OUTCOME_ORDER.map((item) => {
          const isSelected = outcome === item;
          const isSuccessLike = item === 'success' || item === 'model_failover';
          return (
            <button
              key={item}
              type="button"
              disabled={disabled}
              onClick={() => onChange(item)}
              aria-pressed={isSelected}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                isSelected
                  ? isSuccessLike
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-rose-600 text-white border-rose-600 shadow-xs'
                  : 'bg-white/90 dark:bg-zinc-900/90 text-zinc-700 dark:text-zinc-200 border-amber-300/80 dark:border-zinc-700 hover:bg-amber-100/70 dark:hover:bg-zinc-800'
              }`}
            >
              {mc.outcomes[item]}
            </button>
          );
        })}
      </div>

      <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
        {mc.appliesToBothHint}
      </p>
    </div>
  );
}
