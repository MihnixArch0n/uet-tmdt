'use client';

import React, { useState } from 'react';
import {
  Building2,
  Calendar,
  ChevronRight,
  Compass,
  ExternalLink,
  Landmark,
  Loader2,
  MapPin,
  Navigation,
  Route,
  Tag,
  Target,
  Users,
} from 'lucide-react';
import type {
  CompanyProperties,
  DataSourceKind,
  PoiProperties,
  RoadProperties,
} from '@/types/market';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { evaluateSiteAtCoordinates } from '@/lib/siteEvaluation';
import { reverseGeocodeCoordinates } from '@/lib/wemap/reverseGeocode';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  COMPANY_INDUSTRY_COLORS,
  getCompanyIndustryLabel,
  getEmployeeBandLabel,
  getGeocodePrecisionLabel,
  getPoiCategoryLabel,
  getPoiSubCategoryLabel,
  getRoadClassLabel,
  POI_CATEGORY_COLORS,
  ROAD_CLASS_COLORS,
} from '@/lib/i18n/categoryTranslations';
import { formatCoordinates, formatRoadLengthKm } from './demographicHelpers';

export function DataSourceBadge({ source }: { source: DataSourceKind }) {
  const { t } = useTranslation();
  const isOfficial = source === 'official';
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap ${
        isOfficial
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70'
          : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70'
      }`}
    >
      {t.sourceBadges[source]}
    </span>
  );
}

function MetaRow({
  icon,
  label,
  value,
  mono,
}: {
  icon?: React.ReactNode;
  label: string;
  value: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2 border-b border-zinc-100 dark:border-zinc-800/80 last:border-b-0 text-xs">
      <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 shrink-0">
        {icon}
        <span>{label}</span>
      </div>
      <div
        className={`text-right font-medium text-zinc-900 dark:text-zinc-100 min-w-0 break-words ${
          mono ? 'font-mono tabular-nums text-[11px]' : ''
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function EntityActionBar({
  coords,
  wardCode,
  wardName,
  entityName,
  onJumpToWard,
}: {
  coords: [number, number];
  wardCode?: string | null;
  wardName?: string | null;
  entityName?: string;
  onJumpToWard: (code: string) => void;
}) {
  const [isEvaluating, setIsEvaluating] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const flyTo = useMapStore((s) => s.flyTo);
  const dispatchRoutingCommand = useMapStore((s) => s.dispatchRoutingCommand);
  const { t, language } = useTranslation();

  const handleRouteHere = () => {
    const { siteA, addressA } = useSiteScoringStore.getState();
    const origin = siteA
      ? {
          coords: siteA.center,
          label:
            addressA.text ||
            siteA.resolvedRegionName ||
            (language === 'vi' ? 'Vị trí A' : 'Site A'),
        }
      : undefined;
    dispatchRoutingCommand({
      type: 'route',
      ...(origin ? { origin } : {}),
      destination: {
        coords,
        label: entityName || wardName || (language === 'vi' ? 'Điểm đến' : 'Destination'),
      },
    });
  };

  const handleEvaluate3km = async () => {
    setIsEvaluating(true);
    setEvalError(null);
    const reversePromise = reverseGeocodeCoordinates(coords, { language });
    try {
      const weights = useSiteScoringStore.getState().weights;
      const result = await evaluateSiteAtCoordinates(coords, {
        weights,
        locale: language,
      });
      if (!result) return;

      const scoring = useSiteScoringStore.getState();
      const targetSlot = scoring.isCompareMode ? scoring.activeCompareSlot : 'A';
      scoring.setSiteForSlot(targetSlot, result);
      scoring.setSlotAddress(targetSlot, 'loading', null);
      useMapStore.getState().setActiveRightPanel('site');

      void reversePromise.then((rev) => {
        useSiteScoringStore
          .getState()
          .setSlotAddress(targetSlot, rev.status, rev.address, coords);
      });

      flyTo(coords, 13.5, { pitch: 0 });
    } catch (err) {
      console.error('Failed to evaluate 3km site:', err);
      setEvalError(
        language === 'vi'
          ? 'Không thể đánh giá vị trí. Vui lòng thử lại.'
          : 'Unable to evaluate site. Please try again.'
      );
    } finally {
      setIsEvaluating(false);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Parent Ward Jump Button */}
      {wardCode && wardName && (
        <button
          type="button"
          onClick={() => onJumpToWard(wardCode)}
          className="w-full px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/70 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 hover:border-indigo-300 dark:hover:border-indigo-700 transition-all flex items-center justify-between gap-2 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2 min-w-0">
            <Landmark className="w-4 h-4 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400">
                {t.drawer.metrics.ward}
              </div>
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {wardName}
              </div>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
        </button>
      )}

      {/* Primary Action Buttons */}
      <div className="grid grid-cols-1 gap-2">
        <button
          type="button"
          data-testid="evaluate-3km-btn"
          disabled={isEvaluating}
          onClick={() => void handleEvaluate3km()}
          className="w-full h-10 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 disabled:opacity-60 text-white text-xs font-semibold shadow-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
        >
          {isEvaluating ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Target className="w-4 h-4" />
          )}
          <span>
            {language === 'vi' ? 'Đánh giá vị trí 3km tại đây' : 'Evaluate 3km Site Here'}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="entity-route-here-btn"
            onClick={handleRouteHere}
            className="w-full h-9 px-3 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-950/70 text-sky-700 dark:text-sky-300 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Route className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="truncate">{t.drawer.actions.routeHere}</span>
          </button>

          <button
            type="button"
            onClick={() => flyTo(coords, 15.5)}
            className="w-full h-9 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-700 text-zinc-700 dark:text-zinc-200 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
          >
            <Navigation className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
            <span className="truncate">{t.drawer.actions.zoomToEntity}</span>
          </button>
        </div>
      </div>

      {evalError && (
        <p className="text-[11px] text-rose-600 dark:text-rose-400 text-center">
          {evalError}
        </p>
      )}
    </div>
  );
}

export function CompanyDetailCard({
  properties,
  coordinates,
  onJumpToWard,
}: {
  properties: CompanyProperties;
  coordinates: [number, number];
  onJumpToWard: (code: string) => void;
}) {
  const { t, language } = useTranslation();
  const industryColor = COMPANY_INDUSTRY_COLORS[properties.industry] ?? '#6366f1';

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-1">
        <MetaRow
          icon={<Tag className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.taxCode}
          value={properties.taxCode}
          mono
        />
        <MetaRow
          icon={<Building2 className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.industry}
          value={
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: industryColor }}
              />
              <span>{getCompanyIndustryLabel(properties.industry, language)}</span>
            </span>
          }
        />
        {properties.legalType && (
          <MetaRow
            label={t.drawer.metrics.legalType}
            value={properties.legalType}
          />
        )}
        {properties.mainIndustryName && (
          <MetaRow
            label={t.drawer.metrics.mainIndustry}
            value={
              properties.mainIndustryCode
                ? `${properties.mainIndustryName} (${properties.mainIndustryCode})`
                : properties.mainIndustryName
            }
          />
        )}
        {properties.employeeBand && (
          <MetaRow
            icon={<Users className="w-3.5 h-3.5" />}
            label={t.drawer.metrics.employeeBand}
            value={getEmployeeBandLabel(properties.employeeBand, language)}
          />
        )}
        {properties.revenueBand && (
          <MetaRow
            label={t.drawer.metrics.revenueBand}
            value={properties.revenueBand}
          />
        )}
        {typeof properties.foundedYear === 'number' && properties.foundedYear > 0 && (
          <MetaRow
            icon={<Calendar className="w-3.5 h-3.5" />}
            label={t.drawer.metrics.foundedYear}
            value={properties.foundedYear}
            mono
          />
        )}
        <MetaRow
          label={t.drawer.metrics.status}
          value={
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
              {t.drawer.metrics.active}
            </span>
          }
        />
        <MetaRow
          icon={<MapPin className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.address}
          value={properties.address}
        />
        {properties.geocodePrecision && (
          <MetaRow
            label={t.drawer.metrics.geocodePrecision}
            value={getGeocodePrecisionLabel(properties.geocodePrecision, language)}
          />
        )}
        {properties.sourceUrl && properties.sourceUrl.startsWith('https://') && (
          <MetaRow
            label={t.drawer.metrics.sourceRef}
            value={
              <a
                href={properties.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300 underline underline-offset-2"
              >
                <span>{language === 'vi' ? 'Xem nguồn' : 'View source'}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            }
          />
        )}
        <MetaRow
          icon={<Compass className="w-3.5 h-3.5" />}
          label={language === 'vi' ? 'Tọa độ' : 'Coordinates'}
          value={formatCoordinates(coordinates)}
          mono
        />
      </div>

      <EntityActionBar
        coords={coordinates}
        wardCode={properties.wardCode}
        wardName={properties.wardName}
        entityName={properties.name}
        onJumpToWard={onJumpToWard}
      />
    </div>
  );
}

export function PoiDetailCard({
  properties,
  coordinates,
  onJumpToWard,
}: {
  properties: PoiProperties;
  coordinates: [number, number];
  onJumpToWard: (code: string) => void;
}) {
  const { t, language } = useTranslation();
  const categoryColor = POI_CATEGORY_COLORS[properties.category] ?? '#f97316';

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-1">
        <MetaRow
          icon={<Tag className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.category}
          value={
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: categoryColor }}
              />
              <span>{getPoiCategoryLabel(properties.category, language)}</span>
            </span>
          }
        />
        <MetaRow
          label={t.drawer.metrics.subCategory}
          value={getPoiSubCategoryLabel(properties.subCategory, language)}
        />
        {properties.brand && (
          <MetaRow
            label={t.drawer.metrics.brand}
            value={properties.brand}
          />
        )}
        <MetaRow
          icon={<MapPin className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.address}
          value={properties.address}
        />
        <MetaRow
          icon={<Compass className="w-3.5 h-3.5" />}
          label={language === 'vi' ? 'Tọa độ' : 'Coordinates'}
          value={formatCoordinates(coordinates)}
          mono
        />
      </div>

      <EntityActionBar
        coords={coordinates}
        wardCode={properties.wardCode}
        wardName={properties.wardName}
        entityName={properties.name}
        onJumpToWard={onJumpToWard}
      />
    </div>
  );
}

export function RoadDetailCard({
  properties,
  center,
  onJumpToWard,
}: {
  properties: RoadProperties;
  center: [number, number];
  onJumpToWard: (code: string) => void;
}) {
  const { t, language } = useTranslation();
  const roadColor = ROAD_CLASS_COLORS[properties.roadClass] ?? '#94a3b8';

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-1">
        <MetaRow
          icon={<Route className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.roadClass}
          value={
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-3 h-1 rounded-full shrink-0"
                style={{ backgroundColor: roadColor }}
              />
              <span>{getRoadClassLabel(properties.roadClass, language)}</span>
            </span>
          }
        />
        <MetaRow
          label={t.drawer.metrics.roadLength}
          value={formatRoadLengthKm(properties.lengthKm, language)}
          mono
        />
        <MetaRow
          label={t.drawer.metrics.lanes}
          value={properties.lanes}
          mono
        />
        <MetaRow
          label={t.drawer.metrics.surface}
          value={properties.surface}
        />
        <MetaRow
          icon={<Compass className="w-3.5 h-3.5" />}
          label={language === 'vi' ? 'Tâm đoạn tuyến' : 'Segment Center'}
          value={formatCoordinates(center)}
          mono
        />
      </div>

      <EntityActionBar
        coords={center}
        wardCode={properties.wardCode}
        wardName={properties.wardName}
        entityName={properties.name}
        onJumpToWard={onJumpToWard}
      />
    </div>
  );
}

export function ExternalPlaceDetailCard({
  address,
  coordinates,
  wardCode,
  wardName,
  placeType,
  entityName,
  onJumpToWard,
}: {
  address: string;
  coordinates: [number, number];
  wardCode?: string | null;
  wardName?: string | null;
  placeType?: string;
  entityName?: string;
  onJumpToWard: (code: string) => void;
}) {
  const { t, language } = useTranslation();
  const formattedPlaceType = placeType
    ? (() => {
        const humanized = placeType.trim().replace(/_/g, ' ');
        return humanized ? humanized.charAt(0).toUpperCase() + humanized.slice(1) : null;
      })()
    : null;

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/60 px-3.5 py-1">
        <MetaRow
          icon={<MapPin className="w-3.5 h-3.5" />}
          label={t.drawer.metrics.address}
          value={address}
        />
        {formattedPlaceType && (
          <MetaRow
            icon={<Tag className="w-3.5 h-3.5" />}
            label={language === 'vi' ? 'Loại địa điểm' : 'Place Type'}
            value={formattedPlaceType}
          />
        )}
        <MetaRow
          icon={<Compass className="w-3.5 h-3.5" />}
          label={language === 'vi' ? 'Tọa độ' : 'Coordinates'}
          value={formatCoordinates(coordinates)}
          mono
        />
      </div>

      <EntityActionBar
        coords={coordinates}
        wardCode={wardCode}
        wardName={wardName}
        entityName={entityName}
        onJumpToWard={onJumpToWard}
      />
    </div>
  );
}
