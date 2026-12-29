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
  SiteComparisonPayload,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type {
  ProvinceBoundaryCollection,
  SelectedEntity,
  WardBoundaryCollection,
} from '@/types/market';
import type {
  ConcentricSiteAnalysisResult,
  SiteAddressState,
} from '@/types/site-selection';

function toSiteEvaluationPayload(
  result: ConcentricSiteAnalysisResult,
  address?: SiteAddressState | null,
): SiteEvaluationPayload {
  return {
    center: result.center,
    radiusKm: result.radiusKm,
    estimatedPopulation: result.estimatedPopulation,
    competitorCount: result.competitorCount,
    logisticsHubCount: result.logisticsHubCount,
    companyCount: result.companyCount,
    roadLengthKm: result.roadLengthKm,
    roadSegmentsCount: result.roadSegmentsCount,
    businessDensity: result.businessDensity,
    suitabilityScore: result.suitabilityScore,
    isExclusionTriggered: result.isExclusionTriggered,
    resolvedAddress: address?.text ?? null,
    resolvedRegionName: result.resolvedRegionName ?? null,
  };
}

interface UseConsultationDatasetsParams {
  isAiModalOpen: boolean;
  selectedEntity: SelectedEntity | null;
  siteAnalysisResult: SiteAnalysisSummary | null;
  detailedSiteResult: ConcentricSiteAnalysisResult | null;
  siteA?: ConcentricSiteAnalysisResult | null;
  siteB?: ConcentricSiteAnalysisResult | null;
  addressA?: SiteAddressState | null;
  addressB?: SiteAddressState | null;
  isCompareMode?: boolean;
  language: Language;
}

interface UseConsultationDatasetsResult {
  aiServerMode: AiServerMode | null;
  isDatasetsLoading: boolean;
  regionContext: ConsultationRegionContext;
  siteEvaluationContext: SiteEvaluationContext | null;
  siteEvaluationPayload: SiteEvaluationPayload | null;
  comparisonSitesPayload: SiteComparisonPayload | null;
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
  siteA = null,
  siteB = null,
  addressA = null,
  addressB = null,
  isCompareMode = false,
  language,
}: UseConsultationDatasetsParams): UseConsultationDatasetsResult {
  const [datasets, setDatasets] = useState<AllMarketDatasets | null>(null);
  const [datasetLoadError, setDatasetLoadError] = useState(false);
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
            setDatasetLoadError(false);
            setDatasets(loaded);
            setBoundaryCols({ province: loaded.province, wards: loaded.wards });
          }
        })
        .catch(() => {
          // Graceful degradation to placeholder context
          if (!cancelled) {
            setDatasetLoadError(true);
          }
        });
    } else if (siteAnalysisResult && !boundaryCols.province) {
      void loadCachedBoundaryCollections().then((cols) => {
        if (!cancelled) setBoundaryCols(cols);
      });
    }

    let controller: AbortController | null = null;
    if (aiServerMode === null) {
      controller = new AbortController();
      void fetch('/api/analyze', { cache: 'no-store', signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { mode?: unknown } | null) => {
          if (cancelled || !data) return;
          if (data.mode === 'mock' || data.mode === 'live') {
            setAiServerMode(data.mode);
          }
        })
        .catch(() => {
          // ignore status check failure or abort
        });
    }

    return () => {
      cancelled = true;
      controller?.abort();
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
    const siteBKey = siteB
      ? `${siteB.center[0].toFixed(4)},${siteB.center[1].toFixed(4)}`
      : 'none';
    const compareKey = isCompareMode ? `compare:${siteBKey}` : 'single';
    return `${regionContext.code}::${compareKey}::${siteAnalysisResult.center[0].toFixed(4)},${siteAnalysisResult.center[1].toFixed(4)}:${siteAnalysisResult.radiusKm}:${siteAnalysisResult.totalScore}`;
  }, [regionContext.code, isCompareMode, siteB, siteAnalysisResult]);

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

    const effectiveSiteA = siteA ?? detailedSiteResult;
    const logisticCount = effectiveSiteA
      ? effectiveSiteA.logisticsHubCount
      : Math.max(0, siteAnalysisResult.poiCount - siteAnalysisResult.competitionCount);
    const roadSegmentsCount = effectiveSiteA
      ? effectiveSiteA.roadSegmentsCount
      : 0;
    const isExclusionTriggered = effectiveSiteA
      ? effectiveSiteA.isExclusionTriggered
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
      resolvedAddress: addressA?.text ?? null,
      resolvedRegionName: effectiveSiteA?.resolvedRegionName ?? null,
      isWithinSelectedRegion,
      attached,
    };
  }, [
    siteAnalysisResult,
    detailedSiteResult,
    siteA,
    addressA,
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
      resolvedAddress: siteEvaluationContext.resolvedAddress ?? null,
      resolvedRegionName: siteEvaluationContext.resolvedRegionName ?? null,
    };
  }, [siteEvaluationContext]);

  const comparisonSitesPayload: SiteComparisonPayload | null = useMemo(() => {
    const effectiveSiteA = siteA ?? detailedSiteResult;
    if (
      !isCompareMode ||
      !effectiveSiteA ||
      !siteB ||
      !siteEvaluationContext?.attached
    ) {
      return null;
    }
    return {
      siteA: toSiteEvaluationPayload(effectiveSiteA, addressA),
      siteB: toSiteEvaluationPayload(siteB, addressB),
    };
  }, [
    isCompareMode,
    siteA,
    detailedSiteResult,
    siteB,
    addressA,
    addressB,
    siteEvaluationContext?.attached,
  ]);

  const handleToggleSiteAttachment = useCallback(
    (nextAttached: boolean) => {
      setManualSiteAttachMap((prev) => ({
        ...prev,
        [siteAttachmentKey]: nextAttached,
      }));
    },
    [siteAttachmentKey],
  );

  const isDatasetsLoading = isAiModalOpen && datasets === null && !datasetLoadError;

  return {
    aiServerMode,
    isDatasetsLoading,
    regionContext,
    siteEvaluationContext,
    siteEvaluationPayload,
    comparisonSitesPayload,
    handleToggleSiteAttachment,
  };
}
