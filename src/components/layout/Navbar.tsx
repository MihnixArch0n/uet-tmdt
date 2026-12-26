'use client';

import React, { useEffect } from 'react';
import { Compass, Map, Moon, Route, Search, Sparkles, SunMedium, X } from 'lucide-react';
import { ACTIVE_PROVINCE } from '@/config/province';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { SearchBar } from '../search/SearchBar';
import { MarketResearchFilterTrigger } from '../filters/MarketResearchFilterPanel';
import { SiteSelectionTrigger } from '../decision/SiteSelectionTool';

export function Navbar() {
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const theme = useMapStore((s) => s.theme);
  const toggleTheme = useMapStore((s) => s.toggleTheme);
  const setSelectedEntity = useMapStore((s) => s.setSelectedEntity);
  const resetProvinceView = useMapStore((s) => s.resetProvinceView);
  const hydratePreferences = useMapStore((s) => s.hydratePreferences);
  const selectedEntityType = useMapStore((s) => s.selectedEntity?.type ?? null);
  const isRoutingOpen = useMapStore((s) => s.isRoutingOpen);
  const dispatchRoutingCommand = useMapStore((s) => s.dispatchRoutingCommand);
  const isMobileSearchOpen = useMapStore((s) => s.isMobileSearchOpen);
  const setMobileSearchOpen = useMapStore((s) => s.setMobileSearchOpen);

  const { t, language, setLanguage } = useTranslation();

  useEffect(() => {
    hydratePreferences();
  }, [hydratePreferences]);

  useEffect(() => {
    document.title = t.app.pageTitle;
  }, [t.app.pageTitle]);

  useEffect(() => {
    if (!isMobileSearchOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMobileSearchOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isMobileSearchOpen, setMobileSearchOpen]);

  const provinceName = language === 'en' ? ACTIVE_PROVINCE.nameEn : ACTIVE_PROVINCE.name;
  const shortProvinceName = provinceName
    .replace(/^(Thành phố|Tỉnh)\s+/i, '')
    .replace(/\s+City$/i, '');
  const provinceBadge =
    language === 'en'
      ? `${shortProvinceName} • ${ACTIVE_PROVINCE.wardCount} Wards`
      : `${shortProvinceName} • ${ACTIVE_PROVINCE.wardCount} Xã/Phường`;

  const handleProvinceOverview = () => {
    setSelectedEntity({
      type: 'province',
      code: ACTIVE_PROVINCE.code,
      name: provinceName,
    });
    resetProvinceView();
  };

  return (
    <>
    <header className="h-16 px-2 sm:px-3 lg:px-4 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-1 sm:gap-2 lg:gap-3 z-30 relative shrink-0 shadow-sm transition-colors">
      {/* Brand logo, Project title & Active Province badge */}
      <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 shrink">
        <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-gradient-to-tr from-indigo-600 to-violet-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/20 shrink-0">
          <Map className="w-4 h-4 sm:w-5 sm:h-5" />
        </div>
        <div className="min-w-0">
          <h1 className="text-xs sm:text-sm font-bold tracking-tight text-zinc-900 dark:text-zinc-100 flex items-center gap-2 min-w-0">
            <span className="truncate">{t.app.name}</span>
            <span className="hidden 2xl:inline-flex whitespace-nowrap shrink-0 text-[10px] bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-semibold px-2 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-800">
              {provinceBadge}
            </span>
          </h1>
          <p className="hidden xl:block text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[240px] 2xl:max-w-[320px]">
            {t.app.subtitle}
          </p>
        </div>
      </div>

      {/* Central local search bar */}
      <div className="hidden md:block flex-1 min-w-[180px] max-w-md">
        <SearchBar />
      </div>

      {/* Right action controls */}
      <div className="flex items-center gap-1 sm:gap-1.5 xl:gap-2 shrink-0">
        {/* Mobile Search Sheet trigger */}
        <button
          type="button"
          data-testid="mobile-search-toggle"
          onClick={() => setMobileSearchOpen(!isMobileSearchOpen)}
          aria-expanded={isMobileSearchOpen}
          aria-label={t.search.placeholder}
          title={t.search.placeholder}
          className={`md:hidden h-8 w-8 sm:h-9 sm:w-9 shrink-0 flex items-center justify-center rounded-xl border shadow-sm transition-all cursor-pointer ${
            isMobileSearchOpen
              ? 'bg-indigo-600 text-white border-indigo-600 hover:bg-indigo-500'
              : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
          }`}
        >
          {isMobileSearchOpen ? (
            <X className="w-4 h-4 shrink-0" />
          ) : (
            <Search className="w-4 h-4 shrink-0" />
          )}
        </button>

        {/* Province Overview trigger */}
        <button
          type="button"
          data-testid="province-overview-btn"
          onClick={handleProvinceOverview}
          aria-pressed={selectedEntityType === 'province'}
          aria-label={t.drawer.entityLabels.province}
          title={`${t.drawer.entityLabels.province} (${provinceName})`}
          className={`h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 rounded-xl border text-sm font-medium shadow-sm transition-all cursor-pointer ${
            selectedEntityType === 'province'
              ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700'
              : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200'
          }`}
        >
          <Compass className="w-4 h-4 shrink-0 text-indigo-500" />
          <span className="hidden xl:inline">{t.app.resetView}</span>
        </button>

        {/* Site Selection 3-ring tool */}
        <SiteSelectionTrigger />

        {/* WeRouting Panel Toggle */}
        <button
          type="button"
          data-testid="routing-toggle-btn"
          onClick={() => dispatchRoutingCommand({ type: 'toggle' })}
          aria-pressed={isRoutingOpen}
          aria-label={t.routing.toggle}
          title={isRoutingOpen ? t.routing.closeTitle : t.routing.openTitle}
          className={`h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 rounded-xl border text-sm font-medium transition-all cursor-pointer ${
            isRoutingOpen
              ? 'bg-sky-600 text-white border-sky-700 shadow-md'
              : 'bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700/80 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 shadow-sm'
          }`}
        >
          <Route
            className={`w-4 h-4 shrink-0 ${
              isRoutingOpen ? 'text-white' : 'text-sky-500'
            }`}
          />
          <span className="hidden xl:inline">{t.routing.toggle}</span>
        </button>

        {/* Multi-criteria 6-layer filter panel */}
        <MarketResearchFilterTrigger />

        {/* AI Strategic consultant trigger */}
        <button
          type="button"
          onClick={() => setAiModalOpen(true)}
          aria-label={t.ai.buttonLabel}
          title={t.ai.buttonLabel}
          className="h-8 w-8 sm:h-9 sm:w-auto sm:px-2.5 xl:px-3 whitespace-nowrap shrink-0 flex items-center justify-center gap-1.5 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white rounded-xl text-sm font-medium shadow-sm transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
          <span className="hidden xl:inline">{t.ai.buttonLabel}</span>
        </button>

        {/* Divider */}
        <div className="h-5 w-px bg-zinc-200 dark:bg-zinc-800 mx-0.5 hidden sm:block shrink-0" />

        {/* Language Switch Toggle (VI / EN) */}
        <div className="h-8 sm:h-9 flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-xl border border-zinc-200 dark:border-zinc-700 shrink-0">
          <button
            type="button"
            aria-pressed={language === 'vi'}
            onClick={() => setLanguage('vi')}
            title="Tiếng Việt"
            className={`h-full flex items-center gap-1 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              language === 'vi'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            VI
          </button>
          <button
            type="button"
            aria-pressed={language === 'en'}
            onClick={() => setLanguage('en')}
            title="English"
            className={`h-full flex items-center gap-1 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
              language === 'en'
                ? 'bg-white dark:bg-zinc-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200'
            }`}
          >
            EN
          </button>
        </div>

        {/* Dark / Light Mode Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? t.app.lightMode : t.app.darkMode}
          aria-label={theme === 'dark' ? t.app.lightMode : t.app.darkMode}
          className="h-8 w-8 sm:h-9 sm:w-9 flex items-center justify-center shrink-0 rounded-xl bg-zinc-100 dark:bg-zinc-800 hover:bg-zinc-200 dark:hover:bg-zinc-700/80 text-zinc-700 dark:text-zinc-200 border border-zinc-200 dark:border-zinc-700 transition-all cursor-pointer"
        >
          {theme === 'dark' ? (
            <SunMedium className="w-4 h-4 text-amber-400 transition-transform" />
          ) : (
            <Moon className="w-4 h-4 text-indigo-600 transition-transform" />
          )}
        </button>
      </div>
    </header>
    {isMobileSearchOpen && (
      <div className="md:hidden fixed top-16 left-0 right-0 px-3 py-2 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md border-b border-zinc-200 dark:border-zinc-800 shadow-lg z-40">
        <SearchBar
          autoFocus
          onAfterSelect={() => setMobileSearchOpen(false)}
        />
      </div>
    )}
    </>
  );
}
