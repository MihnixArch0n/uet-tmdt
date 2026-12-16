'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildConsultationRegionContext,
  loadCachedDemographics,
  loadCachedEcommerce,
  loadCachedPoisGeoJson,
} from '@/lib/ai/context';
import {
  isSitePointWithinRegion,
  loadCachedBoundaryGeoJson,
} from '@/lib/ai/siteAttachment';
import { loadAllRegionProperties, loadWardsForProvince } from '@/lib/boundaries';
import type { Language } from '@/lib/i18n/translations';
import type {
  AiServerMode,
  ConsultationRegionContext,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type {
  DemographicMetric,
  EcommerceMetric,
  RegionProperties,
  SiteAnalysisResult,
} from '@/types/market';

interface UseConsultationDatasetsParams {
  isAiModalOpen: boolean;
  selectedRegion: RegionProperties | null;
  selectedDemographics: DemographicMetric | null;
  selectedEcommerce: EcommerceMetric | null;
  lastSiteAnalysis: SiteAnalysisResult | null;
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
 * Lazy-loads Layer 1-4 static datasets and AI server mode when the AI dialog opens,
 * and derives grounded regionContext + site evaluation attachment state.
 */
export function useConsultationDatasets({
  isAiModalOpen,
  selectedRegion,
  selectedDemographics,
  selectedEcommerce,
  lastSiteAnalysis,
  language,
}: UseConsultationDatasetsParams): UseConsultationDatasetsResult {
  const [poisGeoJson, setPoisGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [boundaryGeoJson, setBoundaryGeoJson] = useState<GeoJSON.FeatureCollection | null>(null);
  const [wardBoundaryState, setWardBoundaryState] = useState<{
    parentCode: string;
    data: GeoJSON.FeatureCollection;
  } | null>(null);
  const [allRegions, setAllRegions] = useState<Record<string, RegionProperties>>({});
  const [nationalDemos, setNationalDemos] = useState<DemographicMetric[] | null>(null);
  const [nationalEcom, setNationalEcom] = useState<EcommerceMetric[] | null>(null);
  const [manualSiteAttachMap, setManualSiteAttachMap] = useState<Record<string, boolean>>({});
  const [aiServerMode, setAiServerMode] = useState<AiServerMode | null>(null);

  useEffect(() => {
    if (!isAiModalOpen) return;
    let cancelled = false;

    void loadCachedPoisGeoJson().then((data) => {
      if (!cancelled && data) setPoisGeoJson(data);
    });

    if (lastSiteAnalysis) {
      void loadCachedBoundaryGeoJson().then((data) => {
        if (!cancelled && data) setBoundaryGeoJson(data);
      });
    }

    if (!selectedRegion || selectedRegion.level === 'ward') {
      void loadCachedDemographics().then((data) => {
        if (!cancelled && data) setNationalDemos(data);
      });
      void loadCachedEcommerce().then((data) => {
        if (!cancelled && data) setNationalEcom(data);
      });
    }

    if (selectedRegion?.level === 'ward') {
      void loadAllRegionProperties()
        .then((map) => {
          if (!cancelled) setAllRegions(map);
        })
        .catch(() => {});

      if (selectedRegion.parentCode && /^\d{2}$/.test(selectedRegion.parentCode)) {
        const targetParentCode = selectedRegion.parentCode;
        void loadWardsForProvince(targetParentCode)
          .then((data) => {
            if (!cancelled) {
              setWardBoundaryState({ parentCode: targetParentCode, data });
            }
          })
          .catch(() => {});
      }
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
  }, [isAiModalOpen, selectedRegion, lastSiteAnalysis, aiServerMode]);

  const wardBoundaryGeoJson = useMemo(() => {
    if (
      selectedRegion?.level !== 'ward' ||
      !selectedRegion.parentCode ||
      wardBoundaryState?.parentCode !== selectedRegion.parentCode
    ) {
      return null;
    }
    return wardBoundaryState.data;
  }, [selectedRegion, wardBoundaryState]);

  const wardParentContext = useMemo(() => {
    if (!selectedRegion || selectedRegion.level !== 'ward') {
      return {
        parentProvinceRegion: null,
        parentProvinceDemographics: null,
        parentProvinceEcommerce: null,
        wardFeature: null,
      };
    }

    const parentCode = selectedRegion.parentCode;
    const parentProvinceRegion = parentCode ? allRegions[parentCode] ?? null : null;
    const parentProvinceDemographics =
      parentCode && nationalDemos
        ? nationalDemos.find((d) => d.code === parentCode) ?? null
        : null;
    const parentProvinceEcommerce =
      parentCode && nationalEcom
        ? nationalEcom.find((e) => e.code === parentCode) ?? null
        : null;
    const rawWardFeat = wardBoundaryGeoJson?.features.find(
      (f) => f.properties?.code === selectedRegion.code
    );
    const wardFeature =
      rawWardFeat &&
      (rawWardFeat.geometry?.type === 'Polygon' ||
        rawWardFeat.geometry?.type === 'MultiPolygon')
        ? (rawWardFeat as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>)
        : null;

    return {
      parentProvinceRegion,
      parentProvinceDemographics,
      parentProvinceEcommerce,
      wardFeature,
    };
  }, [selectedRegion, allRegions, nationalDemos, nationalEcom, wardBoundaryGeoJson]);

  const regionContext = useMemo(
    () =>
      buildConsultationRegionContext({
        selectedRegion,
        selectedDemographics,
        selectedEcommerce,
        poisGeoJson,
        language,
        nationalDemographicsList: nationalDemos,
        nationalEcommerceList: nationalEcom,
        ...wardParentContext,
      }),
    [
      selectedRegion,
      selectedDemographics,
      selectedEcommerce,
      poisGeoJson,
      language,
      nationalDemos,
      nationalEcom,
      wardParentContext,
    ]
  );

  const siteAttachmentKey = useMemo(() => {
    if (!lastSiteAnalysis) return 'none';
    return `${regionContext.code}::${lastSiteAnalysis.center[0].toFixed(4)},${lastSiteAnalysis.center[1].toFixed(4)}:${lastSiteAnalysis.radiusKm}:${lastSiteAnalysis.suitabilityScore}`;
  }, [regionContext.code, lastSiteAnalysis]);

  const siteEvaluationContext: SiteEvaluationContext | null = useMemo(() => {
    if (!lastSiteAnalysis) return null;
    const activeContainmentCollection =
      selectedRegion?.level === 'ward' && wardBoundaryGeoJson
        ? wardBoundaryGeoJson
        : boundaryGeoJson;
    const isWithinSelectedRegion = isSitePointWithinRegion(
      lastSiteAnalysis.center,
      selectedRegion,
      activeContainmentCollection
    );
    const manualOverride = manualSiteAttachMap[siteAttachmentKey];
    const attached =
      typeof manualOverride === 'boolean'
        ? manualOverride
        : isWithinSelectedRegion;

    return {
      center: lastSiteAnalysis.center,
      radiusKm: lastSiteAnalysis.radiusKm,
      estimatedPopulation: lastSiteAnalysis.estimatedPopulation,
      competitorCount: lastSiteAnalysis.competitorCount,
      logisticsHubCount: lastSiteAnalysis.logisticsHubCount,
      suitabilityScore: lastSiteAnalysis.suitabilityScore,
      isExclusionTriggered:
        lastSiteAnalysis.estimatedPopulation < 5000 ||
        lastSiteAnalysis.suitabilityScore === 0,
      isWithinSelectedRegion,
      attached,
    };
  }, [
    lastSiteAnalysis,
    selectedRegion,
    boundaryGeoJson,
    wardBoundaryGeoJson,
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
    [siteAttachmentKey]
  );

  return {
    aiServerMode,
    regionContext,
    siteEvaluationContext,
    siteEvaluationPayload,
    handleToggleSiteAttachment,
  };
}
