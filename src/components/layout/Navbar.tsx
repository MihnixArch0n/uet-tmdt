'use client';

import React, { useEffect } from 'react';
import { SearchBar } from '../search/SearchBar';
import { MarketFilterPanel } from '../filters/MarketFilterPanel';
import { SiteSelectionTool } from '../decision/SiteSelectionTool';
import { Map, Sparkles, SunMedium, Moon, GitCompare } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';

export function Navbar() {
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const theme = useMapStore((s) => s.theme);
  const toggleTheme = useMapStore((s) => s.toggleTheme);
  const isCompareMode = useMapStore((s) => s.isCompareMode);
  const setCompareMode = useMapStore((s) => s.setCompareMode);
  const { t, language, setLanguage } = useTranslation();
  const hydratePreferences = useMapStore((state) => state.hydratePreferences);

  useEffect(() => {
    hydratePreferences();
  }, [hydratePreferences]);

  return (
    <header className="h-16 px-4 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 lg:gap-4 z-30 relative shrink-0 shadow-sm transition-colors">
      {/* Brand logo & Project title */}
      <div className="flex items-center gap-2.5 min-w-0 shrink">
        <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 shrink-0">
          <Map className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-100 flex items-center gap-2 min-w-0">
            <span className="truncate">{t.nav.title}</span>
            <span className="hidden 2xl:inline-flex whitespace-nowrap shrink-0 text-[10px] bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800">
              {t.nav.badge}
            </span>
          </h1>
          <p className="hidden xl:block text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[220px] 2xl:max-w-[300px]">
            {t.nav.subtitle}
          </p>
        </div>
      </div>

      {/* Central region search bar (Member 2) */}
      <div className="hidden md:block flex-1 min-w-[180px] max-w-md">
        <SearchBar />
      </div>

      {/* Right action controls */}
      <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
        {/* Site Selection radius buffer tool (Member 5) */}
        <SiteSelectionTool />

        {/* Multi-criteria filter panel (Member 4) */}
        <MarketFilterPanel />

        {/* Two-Region Compare Mode toggle (Member 4) */}
        <button
          type="button"
          aria-pressed={isCompareMode}
          aria-label={t.compare.buttonLabel}
          title={t.compare.buttonLabel}
          onClick={() => setCompareMode(!isCompareMode)}
          className={`h-9 px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 rounded-xl border text-sm font-medium shadow-sm transition-all cursor-pointer ${
            isCompareMode
              ? 'bg-indigo-600 text-white border-indigo-600'
              : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
          }`}
        >
          <GitCompare className="w-4 h-4 shrink-0" />
          <span className="hidden xl:inline">{t.compare.buttonLabel}</span>
        </button>

        {/* AI Strategic consultant trigger (Member 1) */}
        <button
          type="button"
          onClick={() => setAiModalOpen(true)}
          aria-label={t.nav.aiConsultant}
          title={t.nav.aiConsultant}
          className="h-9 px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl text-sm font-medium shadow-sm transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="hidden xl:inline">{t.nav.aiConsultant}</span>
        </button>

        {/* Divider */}
        <div className="h-5 w-px bg-zinc-200 dark:bg-zinc-800 mx-0.5 hidden sm:block shrink-0" />

        {/* Language Switch Toggle (VI / EN) */}
        <div className="h-9 flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-zinc-200 dark:border-zinc-700 shrink-0">
          <button
            type="button"
            aria-pressed={language === 'vi'}
            onClick={() => setLanguage('vi')}
            title="Tiếng Việt"
            className={`h-full flex items-center gap-1 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              language === 'vi'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <span>VI</span>
          </button>
          <button
            type="button"
            aria-pressed={language === 'en'}
            onClick={() => setLanguage('en')}
            title="English"
            className={`h-full flex items-center gap-1 px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              language === 'en'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            <span>EN</span>
          </button>
        </div>

        {/* Dark / Light Mode Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          title={t.nav.toggleTheme}
          className="h-9 w-9 flex items-center justify-center shrink-0 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700/80 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 transition-all cursor-pointer"
          aria-label={t.nav.toggleTheme}
        >
          {theme === 'dark' ? (
            <SunMedium className="w-4 h-4 text-amber-400 transition-transform rotate-0 hover:rotate-45" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-600 transition-transform -rotate-12 hover:rotate-0" />
          )}
        </button>
      </div>
    </header>
  );
}
