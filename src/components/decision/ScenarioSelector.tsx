'use client';

import React from 'react';
import { Store, ShoppingBag, Truck } from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import type { BusinessScenario } from '@/types/ai-consultant';

interface ScenarioSelectorProps {
  value: BusinessScenario;
  onChange: (scenario: BusinessScenario) => void;
  disabled?: boolean;
}

const SCENARIO_OPTIONS: Array<{
  id: BusinessScenario;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'o2o_showroom', icon: Store },
  { id: 'sme_retail', icon: ShoppingBag },
  { id: 'last_mile_logistics', icon: Truck },
];

export function ScenarioSelector({
  value,
  onChange,
  disabled = false,
}: ScenarioSelectorProps) {
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];

  return (
    <section aria-label={copy.scenarioSectionTitle} className="space-y-2">
      <div className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
        {copy.scenarioSectionTitle}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {SCENARIO_OPTIONS.map(({ id, icon: Icon }) => {
          const itemCopy = copy.scenarios[id];
          const isSelected = value === id;

          return (
            <button
              key={id}
              type="button"
              disabled={disabled}
              aria-pressed={isSelected}
              onClick={() => onChange(id)}
              className={`text-left rounded-xl border p-3 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                isSelected
                  ? 'border-indigo-500 bg-indigo-50/80 dark:bg-indigo-950/50 dark:border-indigo-400 shadow-xs ring-1 ring-indigo-500/30'
                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/60 hover:border-zinc-300 dark:hover:border-zinc-700'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 mb-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      isSelected
                        ? 'text-indigo-600 dark:text-indigo-400'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  />
                  <span
                    className={`text-xs font-bold leading-snug ${
                      isSelected
                        ? 'text-indigo-900 dark:text-indigo-100'
                        : 'text-zinc-800 dark:text-zinc-200'
                    }`}
                  >
                    {itemCopy.title}
                  </span>
                </div>
                <span
                  className={`text-[9px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                    isSelected
                      ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                      : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400'
                  }`}
                >
                  {itemCopy.badge}
                </span>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-600 dark:text-zinc-400">
                {itemCopy.description}
              </p>
            </button>
          );
        })}
      </div>
    </section>
  );
}
