'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { buildConsultationRegionContext } from '@/lib/ai/context';
import {
  isSitePointWithinRegion,
  loadCachedBoundaryCollections,
} from '@/lib/ai/siteAttachment';
import { loadAllMarketDatasets, type AllMarketDatasets } from '@/lib/marketData';
import type { Language } from '@/lib/i18n/translations';
import type { SiteAnalysisSummary } from '@/store/useMapStore';
import type {
  AiServerMode,
  ConsultationRegionContext,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type {
  ProvinceBoundaryCollection,
  SelectedEntity,
  WardBoundaryCollection,
} from '@/types/market';
import type { ConcentricSiteAnalysisResult } from '@/types/site-selection';

interface UseConsultationDatasetsParams {
  isAiModalOpen: boolean;
  selectedEntity: SelectedEntity | null;
  siteAnalysisResult: SiteAnalysisSummary | null;
  detailedSiteResult: ConcentricSiteAnalysisResult | null;
  language: Language;
}

interface UseConsultationDatasetsResult {
  aiServerMode: AiServerMode | null;
  regionContext: ConsultationRegionContext;
  siteEvaluationContext: SiteEvaluationContext | null;
  siteEvaluationPayload: SiteEvaluationPayload | null;
  handleToggleSiteAttachment: (nextAttached: boolean) => void;
}

/**
 * Lazy-loads all 6 static market datasets and AI server mode when the AI dialog opens,
 * and derives grounded regionContext + site evaluation attachment state.
 */
export function useConsultationDatasets({
  isAiModalOpen,
  selectedEntity,
  siteAnalysisResult,
  detailedSiteResult,
  language,
}: UseConsultationDatasetsParams): UseConsultationDatasetsResult {
  const [datasets, setDatasets] = useState<AllMarketDatasets | null>(null);
  const [boundaryCols, setBoundaryCols] = useState<{
    province: ProvinceBoundaryCollection | null;
    wards: WardBoundaryCollection | null;
  }>({ province: null, wards: null });
  const [manualSiteAttachMap, setManualSiteAttachMap] = useState<
    Record<string, boolean>
  >({});
  const [aiServerMode, setAiServerMode] = useState<AiServerMode | null>(null);

  useEffect(() => {
    if (!isAiModalOpen) return;
    let cancelled = false;

    if (!datasets) {
      void loadAllMarketDatasets()
        .then((loaded) => {
          if (!cancelled) {
            setDatasets(loaded);
            setBoundaryCols({ province: loaded.province, wards: loaded.wards });
          }
        })
        .catch(() => {
          // Graceful degradation to placeholder context
        });
    } else if (siteAnalysisResult && !boundaryCols.province) {
      void loadCachedBoundaryCollections().then((cols) => {
        if (!cancelled) setBoundaryCols(cols);
      });
    }

    if (aiServerMode === null) {
      void fetch('/api/analyze', { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { mode?: unknown } | null) => {
          if (cancelled || !data) return;
          if (data.mode === 'mock' || data.mode === 'live') {
            setAiServerMode(data.mode);
          }
        })
        .catch(() => {
          // ignore status check failure
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isAiModalOpen, datasets, siteAnalysisResult, boundaryCols.province, aiServerMode]);

  const regionContext = useMemo(
    () =>
      buildConsultationRegionContext({
        selectedEntity,
        datasets,
        language,
      }),
    [selectedEntity, datasets, language],
  );

  const siteAttachmentKey = useMemo(() => {
    if (!siteAnalysisResult) return 'none';
    return `${regionContext.code}::${siteAnalysisResult.center[0].toFixed(4)},${siteAnalysisResult.center[1].toFixed(4)}:${siteAnalysisResult.radiusKm}:${siteAnalysisResult.totalScore}`;
  }, [regionContext.code, siteAnalysisResult]);

  const siteEvaluationContext: SiteEvaluationContext | null = useMemo(() => {
    if (!siteAnalysisResult) return null;
    const isWithinSelectedRegion = isSitePointWithinRegion(
      siteAnalysisResult.center,
      regionContext.level,
      regionContext.code,
      boundaryCols.province,
      boundaryCols.wards,
    );
    const manualOverride = manualSiteAttachMap[siteAttachmentKey];
    const attached =
      typeof manualOverride === 'boolean'
        ? manualOverride
        : isWithinSelectedRegion;

    const logisticCount = detailedSiteResult
      ? detailedSiteResult.logisticsHubCount
      : Math.max(0, siteAnalysisResult.poiCount - siteAnalysisResult.competitionCount);
    const roadSegmentsCount = detailedSiteResult
      ? detailedSiteResult.roadSegmentsCount
      : 0;
    const isExclusionTriggered = detailedSiteResult
      ? detailedSiteResult.isExclusionTriggered
      : Boolean(siteAnalysisResult.excludedReason) ||
        siteAnalysisResult.reachablePopulation3km < 5_000;

    return {
      center: siteAnalysisResult.center,
      radiusKm: siteAnalysisResult.radiusKm,
      estimatedPopulation: siteAnalysisResult.reachablePopulation3km,
      competitorCount: siteAnalysisResult.competitionCount,
      logisticsHubCount: logisticCount,
      companyCount: siteAnalysisResult.companyCount,
      roadLengthKm: siteAnalysisResult.roadLengthKm,
      roadSegmentsCount,
      businessDensity: siteAnalysisResult.businessDensity,
      suitabilityScore: siteAnalysisResult.totalScore,
      isExclusionTriggered,
      isWithinSelectedRegion,
      attached,
    };
  }, [
    siteAnalysisResult,
    detailedSiteResult,
    regionContext.level,
    regionContext.code,
    boundaryCols.province,
    boundaryCols.wards,
    manualSiteAttachMap,
    siteAttachmentKey,
  ]);

  const siteEvaluationPayload: SiteEvaluationPayload | null = useMemo(() => {
    if (!siteEvaluationContext?.attached) return null;
    return {
      center: siteEvaluationContext.center,
      radiusKm: siteEvaluationContext.radiusKm,
      estimatedPopulation: siteEvaluationContext.estimatedPopulation,
      competitorCount: siteEvaluationContext.competitorCount,
      logisticsHubCount: siteEvaluationContext.logisticsHubCount,
      companyCount: siteEvaluationContext.companyCount,
      roadLengthKm: siteEvaluationContext.roadLengthKm,
      roadSegmentsCount: siteEvaluationContext.roadSegmentsCount,
      businessDensity: siteEvaluationContext.businessDensity,
      suitabilityScore: siteEvaluationContext.suitabilityScore,
      isExclusionTriggered: siteEvaluationContext.isExclusionTriggered,
    };
  }, [siteEvaluationContext]);

  const handleToggleSiteAttachment = useCallback(
    (nextAttached: boolean) => {
      setManualSiteAttachMap((prev) => ({
        ...prev,
        [siteAttachmentKey]: nextAttached,
      }));
    },
    [siteAttachmentKey],
  );

  return {
    aiServerMode,
    regionContext,
    siteEvaluationContext,
    siteEvaluationPayload,
    handleToggleSiteAttachment,
  };
}
