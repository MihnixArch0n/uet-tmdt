'use client';

import React from 'react';
import { ChevronRight, Globe2, Layers3, RotateCcw } from 'lucide-react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  getBoundaryTranslations,
  getLocalizedRegionName,
} from '@/lib/i18n/boundaryTranslations';
import { cn } from '@/lib/utils';

export function AdminBreadcrumb() {
  const activeAdminLevel = useMapStore((s) => s.activeAdminLevel);
  const breadcrumbTrail = useMapStore((s) => s.breadcrumbTrail);
  const navigateToBreadcrumb = useMapStore((s) => s.navigateToBreadcrumb);
  const resetDrillDown = useMapStore((s) => s.resetDrillDown);
  const setActiveAdminLevelView = useMapStore((s) => s.setActiveAdminLevelView);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const isCompareMode = useMapStore((s) => s.isCompareMode);
  const isSiteSelectionActive = useMapStore((s) => s.isSiteSelectionActive);

  const { language } = useTranslation();
  const bt = getBoundaryTranslations(language);

  const isAtRoot = breadcrumbTrail.length <= 1;
  const hasLeftDrawer = Boolean(selectedRegion && !isCompareMode);

  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-0 z-15 flex px-4 transition-all',
        isSiteSelectionActive ? 'top-16' : 'top-4',
        hasLeftDrawer
          ? 'hidden lg:flex lg:justify-center lg:pl-[432px] lg:pr-[288px]'
          : isCompareMode
          ? 'hidden md:flex md:justify-start md:pl-4 md:pr-[448px]'
          : 'justify-start md:pl-4 md:pr-[288px] lg:justify-center lg:px-[288px]'
      )}
    >
      <nav
        aria-label={bt.breadcrumb.ariaLabel}
        className="pointer-events-auto flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/90 dark:bg-zinc-900/90 backdrop-blur-md shadow-lg border border-zinc-200 dark:border-zinc-800 text-xs max-w-full overflow-x-auto transition-colors"
      >
      {breadcrumbTrail.map((item, idx) => {
        const isLast = idx === breadcrumbTrail.length - 1;
        const displayName =
          idx === 0 ? bt.breadcrumb.countryRoot : getLocalizedRegionName(item, language);
        const tierLabel = bt.breadcrumb.levelBadges[item.level];

        return (
          <React.Fragment key={`${item.code}-${idx}`}>
            {idx > 0 && (
              <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            )}
            <button
              type="button"
              onClick={() => navigateToBreadcrumb(idx)}
              aria-current={isLast && !isAtRoot ? 'location' : undefined}
              title={`${displayName} (${tierLabel})`}
              className={cn(
                'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full whitespace-nowrap transition-colors cursor-pointer shrink-0',
                isLast && !isAtRoot
                  ? 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 font-semibold'
                  : 'text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 font-medium'
              )}
            >
              {idx === 0 && (
                <Globe2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              )}
              <span>{displayName}</span>
              {idx > 0 && (
                <span className="hidden sm:inline text-[10px] font-medium px-1.5 py-0.2 rounded bg-zinc-200/70 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-400">
                  {tierLabel}
                </span>
              )}
            </button>
          </React.Fragment>
        );
      })}

      {/* Quick toggle between Country (VN) and 34 Provinces when at national overview */}
      {isAtRoot && (
        <div className="flex items-center gap-1 pl-1.5 ml-1 border-l border-zinc-200 dark:border-zinc-700 shrink-0">
          <button
            type="button"
            onClick={() =>
              setActiveAdminLevelView(
                activeAdminLevel === 'country' ? 'province' : 'country'
              )
            }
            className={cn(
              'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold transition-colors cursor-pointer',
              activeAdminLevel === 'country'
                ? 'bg-indigo-600 text-white'
                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700'
            )}
          >
            <Layers3 className="w-3 h-3" />
            <span>
              {activeAdminLevel === 'country'
                ? bt.breadcrumb.countryViewToggle
                : bt.breadcrumb.provinceViewToggle}
            </span>
          </button>
        </div>
      )}

      {/* Active subordinate tier badge + one-click reset when drilled down */}
      {!isAtRoot && (
        <div className="flex items-center gap-1 pl-1.5 ml-1 border-l border-zinc-200 dark:border-zinc-700 shrink-0">
          <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
            {bt.breadcrumb.levelBadges[activeAdminLevel]}
          </span>
          <button
            type="button"
            onClick={resetDrillDown}
            title={bt.breadcrumb.resetView}
            aria-label={bt.breadcrumb.resetView}
            className="p-1 rounded-full text-zinc-500 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>
      )}
      </nav>
    </div>
  );
}
