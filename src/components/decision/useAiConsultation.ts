'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  countCompletedFollowUps,
  createAnalyzeTransport,
  getPrimaryReportText,
  getReasoningText,
  hasActiveReasoningPart,
  resolveFollowUpErrorState,
  resolveReportErrorFallback,
} from '@/lib/ai/consultationState';
import {
  buildConsultationRegionContext,
  buildSessionKey,
  loadCachedDemographics,
  loadCachedEcommerce,
  loadCachedPoisGeoJson,
} from '@/lib/ai/context';
import { buildFallbackReport } from '@/lib/ai/fallback';
import { MAX_FOLLOWUP_LENGTH, MAX_FOLLOWUP_TURNS } from '@/lib/ai/schema';
import {
  isSitePointWithinRegion,
  loadCachedBoundaryGeoJson,
} from '@/lib/ai/siteAttachment';
import { loadAllRegionProperties, loadWardsForProvince } from '@/lib/boundaries';
import type {
  AiServerMode,
  BusinessScenario,
  ConsultantUIMessage,
  ConsultationSession,
  ConsultationStatus,
  FallbackReason,
  MockOutcome,
  SessionKey,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type { DemographicMetric, EcommerceMetric, RegionProperties } from '@/types/market';

export {
  countCompletedFollowUps,
  getPrimaryReportText,
  getReasoningText,
  hasActiveReasoningPart,
};

const INITIAL_RESPONSE_TIMEOUT_MS = 16_000;
const MOCK_TIMEOUT_TEST_MS = 2_500;
const INACTIVITY_TIMEOUT_MS = 10_000;
const HARD_CAP_TIMEOUT_MS = 30_000;

interface PendingFollowUpRef {
  question: string;
  prevMessages: ConsultantUIMessage[];
  prevFollowUpCount: number;
}

// Temporary consultation sessions stored in browser memory; cleared on page reload (FR-011).
const consultationSessions = new Map<SessionKey, ConsultationSession>();

export function useAiConsultation() {
  const isAiModalOpen = useMapStore((s) => s.isAiModalOpen);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const selectedDemographics = useMapStore((s) => s.selectedDemographics);
  const selectedEcommerce = useMapStore((s) => s.selectedEcommerce);
  const lastSiteAnalysis = useMapStore((s) => s.lastSiteAnalysis);
  const { t, language } = useTranslation();

  const [scenario, setScenario] = useState<BusinessScenario>('o2o_showroom');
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
  const [sessionMap, setSessionMap] = useState<Record<SessionKey, ConsultationSession>>(
    () => Object.fromEntries(consultationSessions)
  );
  const [copiedReport, setCopiedReport] = useState(false);
  const [aiServerMode, setAiServerMode] = useState<AiServerMode | null>(null);
  const [mockDebugOverride, setMockDebugOverride] = useState<boolean | null>(null);
  const [mockOutcome, setMockOutcome] = useState<MockOutcome>('success');
  const [hasAiDebugParam] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('aiDebug') === '1'
  );

  const inFlightLockRef = useRef(false);
  const userAbortedRef = useRef(false);
  const pendingFollowUpRef = useRef<PendingFollowUpRef | null>(null);
  const activeRequestSessionKeyRef = useRef<SessionKey | null>(null);
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardCapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [{ transport: analyzeTransport, getLastError, clearLastError }] = useState(() =>
    createAnalyzeTransport()
  );

  // Load static Layer 1 boundaries, Layer 4 POIs, and National aggregates lazily once modal opens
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

  const sessionKey = useMemo(
    () =>
      buildSessionKey({
        regionCode: regionContext.code,
        scenario,
        language,
        siteEvaluation: siteEvaluationContext,
      }),
    [regionContext.code, scenario, language, siteEvaluationContext]
  );

  const activeSession = sessionMap[sessionKey];

  const clearWatchdogTimers = useCallback(() => {
    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
      inactivityTimerRef.current = null;
    }
    if (hardCapTimerRef.current) {
      clearTimeout(hardCapTimerRef.current);
      hardCapTimerRef.current = null;
    }
  }, []);

  const persistSession = useCallback(
    (session: Omit<ConsultationSession, 'updatedAt'> & { updatedAt?: number }) => {
      const normalized: ConsultationSession = {
        ...session,
        updatedAt: session.updatedAt ?? Date.now(),
      };
      consultationSessions.set(normalized.key, normalized);
      setSessionMap((prev) => ({
        ...prev,
        [normalized.key]: normalized,
      }));
    },
    []
  );

  const latestContextRef = useRef({
    language,
    scenario,
    regionContext,
    siteEvaluationPayload,
    sessionKey,
  });
  useEffect(() => {
    latestContextRef.current = {
      language,
      scenario,
      regionContext,
      siteEvaluationPayload,
      sessionKey,
    };
  }, [language, scenario, regionContext, siteEvaluationPayload, sessionKey]);

  const setMessagesRef = useRef<(messages: ConsultantUIMessage[]) => void>(() => {});

  const activateFallback = useCallback(
    (
      reason: FallbackReason,
      customReport?: string | null,
      retryAfterSeconds: number | null = null
    ) => {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
      activeRequestSessionKeyRef.current = null;
      const ctx = latestContextRef.current;
      const report =
        customReport ||
        buildFallbackReport({
          language: ctx.language,
          scenario: ctx.scenario,
          regionContext: ctx.regionContext,
          siteEvaluation: ctx.siteEvaluationPayload,
        });

      setMessagesRef.current([]);
      persistSession({
        key: ctx.sessionKey,
        status: 'fallback',
        messages: [],
        fallbackReport: report,
        fallbackReason: reason,
        retryAfterSeconds,
        followUpCount: 0,
        lastFailedFollowUp: null,
        updatedAt: Date.now(),
      });
    },
    [clearWatchdogTimers, persistSession]
  );

  const {
    messages,
    setMessages,
    sendMessage,
    stop,
    status: chatStatus,
    clearError,
  } = useChat<ConsultantUIMessage>({
    id: sessionKey,
    messages: activeSession?.messages ?? [],
    transport: analyzeTransport,
    onFinish: ({ messages: finishedMessages, isAbort, isError }) => {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      const wasUserAbort = userAbortedRef.current;
      userAbortedRef.current = false;
      const pendingFollowUp = pendingFollowUpRef.current;
      pendingFollowUpRef.current = null;

      const ctx = latestContextRef.current;
      const reqKey = activeRequestSessionKeyRef.current;
      activeRequestSessionKeyRef.current = null;
      if (!reqKey || reqKey !== ctx.sessionKey) {
        return;
      }

      if (pendingFollowUp) {
        if (wasUserAbort) {
          setMessages(pendingFollowUp.prevMessages);
          persistSession({
            key: ctx.sessionKey,
            status: 'completed',
            messages: pendingFollowUp.prevMessages,
            fallbackReport: null,
            fallbackReason: null,
            retryAfterSeconds: null,
            followUpCount: pendingFollowUp.prevFollowUpCount,
            lastFailedFollowUp: null,
          });
          return;
        }
        if (isError || isAbort) {
          setMessages(pendingFollowUp.prevMessages);
          persistSession({
            key: ctx.sessionKey,
            status: 'completed',
            messages: pendingFollowUp.prevMessages,
            fallbackReport: null,
            fallbackReason: null,
            retryAfterSeconds: null,
            followUpCount: pendingFollowUp.prevFollowUpCount,
            lastFailedFollowUp: resolveFollowUpErrorState(
              pendingFollowUp.question,
              null,
              ctx.language
            ),
          });
          return;
        }
      } else if (
        !wasUserAbort &&
        (isError ||
          isAbort ||
          getPrimaryReportText(finishedMessages).trim().length === 0)
      ) {
        activateFallback(isAbort ? 'timeout' : 'service_error', null, null);
        return;
      }

      const finalStatus: ConsultationStatus =
        (isAbort || wasUserAbort) && !pendingFollowUp ? 'stopped' : 'completed';

      persistSession({
        key: ctx.sessionKey,
        status: finalStatus,
        messages: finishedMessages,
        fallbackReport: null,
        fallbackReason: null,
        retryAfterSeconds: null,
        followUpCount: countCompletedFollowUps(finishedMessages),
        lastFailedFollowUp: null,
      });
    },
    onError: () => {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      const wasUserAbort = userAbortedRef.current;
      userAbortedRef.current = false;
      const apiErr = getLastError();
      clearLastError();
      const pendingFollowUp = pendingFollowUpRef.current;
      pendingFollowUpRef.current = null;

      const ctx = latestContextRef.current;
      const reqKey = activeRequestSessionKeyRef.current;
      activeRequestSessionKeyRef.current = null;
      if (!reqKey || reqKey !== ctx.sessionKey) {
        return;
      }

      if (wasUserAbort) {
        if (pendingFollowUp) {
          setMessages(pendingFollowUp.prevMessages);
          persistSession({
            key: ctx.sessionKey,
            status: 'completed',
            messages: pendingFollowUp.prevMessages,
            fallbackReport: null,
            fallbackReason: null,
            retryAfterSeconds: null,
            followUpCount: pendingFollowUp.prevFollowUpCount,
            lastFailedFollowUp: null,
          });
        } else {
          persistSession({
            key: ctx.sessionKey,
            status: 'stopped',
            messages: [],
            fallbackReport: null,
            fallbackReason: null,
            retryAfterSeconds: null,
            followUpCount: 0,
            lastFailedFollowUp: null,
          });
        }
        return;
      }

      // Preserve prior report & turns if a follow-up request fails (FR-008, FR-015)
      if (pendingFollowUp) {
        setMessages(pendingFollowUp.prevMessages);
        persistSession({
          key: ctx.sessionKey,
          status: 'completed',
          messages: pendingFollowUp.prevMessages,
          fallbackReport: null,
          fallbackReason: null,
          retryAfterSeconds: null,
          followUpCount: pendingFollowUp.prevFollowUpCount,
          lastFailedFollowUp: resolveFollowUpErrorState(
            pendingFollowUp.question,
            apiErr,
            ctx.language
          ),
        });
        return;
      }

      const isOnline =
        typeof navigator === 'undefined' || navigator.onLine !== false;
      const fallback = resolveReportErrorFallback(apiErr, isOnline);
      activateFallback(
        fallback.reason,
        fallback.customReport,
        fallback.retryAfterSeconds
      );
    },
  });

  useEffect(() => {
    setMessagesRef.current = setMessages;
  }, [setMessages]);

  // Cancel any in-flight stream and prevent stale writes when switching sessionKey
  useEffect(() => {
    return () => {
      if (inFlightLockRef.current) {
        userAbortedRef.current = true;
        void stop();
      }
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
      activeRequestSessionKeyRef.current = null;
    };
  }, [sessionKey, clearWatchdogTimers, stop]);

  // Cleanup copy timer on unmount
  useEffect(() => {
    return () => {
      clearWatchdogTimers();
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [clearWatchdogTimers]);

  // Dual-timer watchdog (10s inactivity reset on stream activity + 30s hard cap)
  const triggerTimeoutFallback = useCallback(() => {
    void stop();
    const ctx = latestContextRef.current;
    const reqKey = activeRequestSessionKeyRef.current;
    activeRequestSessionKeyRef.current = null;
    if (!reqKey || reqKey !== ctx.sessionKey) {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
      return;
    }

    const pendingFollowUp = pendingFollowUpRef.current;
    if (pendingFollowUp) {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
      setMessages(pendingFollowUp.prevMessages);
      persistSession({
        key: ctx.sessionKey,
        status: 'completed',
        messages: pendingFollowUp.prevMessages,
        fallbackReport: null,
        fallbackReason: null,
        retryAfterSeconds: null,
        followUpCount: pendingFollowUp.prevFollowUpCount,
        lastFailedFollowUp: {
          question: pendingFollowUp.question,
          errorMessage:
            ctx.language === 'vi'
              ? 'Quá thời gian phản hồi AI. Vui lòng thử gửi lại câu hỏi.'
              : 'AI response timed out. Please retry this question.',
        },
        updatedAt: Date.now(),
      });
      return;
    }
    activateFallback('timeout', null, null);
  }, [stop, activateFallback, clearWatchdogTimers, setMessages, persistSession]);

  useEffect(() => {
    const isGenerating =
      chatStatus === 'submitted' || chatStatus === 'streaming';
    if (!isGenerating) {
      clearWatchdogTimers();
      return;
    }

    const isMockTimeoutTest =
      aiServerMode === 'mock' && mockOutcome === 'timeout';
    const inactivityMs = isMockTimeoutTest
      ? MOCK_TIMEOUT_TEST_MS
      : chatStatus === 'submitted'
      ? INITIAL_RESPONSE_TIMEOUT_MS
      : INACTIVITY_TIMEOUT_MS;

    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    inactivityTimerRef.current = setTimeout(() => {
      triggerTimeoutFallback();
    }, inactivityMs);

    if (!hardCapTimerRef.current) {
      hardCapTimerRef.current = setTimeout(() => {
        triggerTimeoutFallback();
      }, HARD_CAP_TIMEOUT_MS);
    }
  }, [
    chatStatus,
    messages,
    aiServerMode,
    mockOutcome,
    clearWatchdogTimers,
    triggerTimeoutFallback,
  ]);

  const handleStopGeneration = useCallback(() => {
    userAbortedRef.current = true;
    clearWatchdogTimers();
    inFlightLockRef.current = false;
    void stop();
  }, [clearWatchdogTimers, stop]);

  const handleClose = useCallback(() => {
    if (chatStatus === 'submitted' || chatStatus === 'streaming') {
      handleStopGeneration();
    }
    setAiModalOpen(false);
  }, [chatStatus, handleStopGeneration, setAiModalOpen]);

  // ESC key closes modal cleanly; Ctrl+Shift+M / Cmd+Shift+M toggles hidden Mock Controls when server is in mock mode
  useEffect(() => {
    if (!isAiModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
        return;
      }
      if (
        aiServerMode === 'mock' &&
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === 'm'
      ) {
        e.preventDefault();
        setMockDebugOverride((prev) => {
          const currentlyOpen = prev ?? hasAiDebugParam;
          if (currentlyOpen) {
            setMockOutcome('success');
          }
          return !currentlyOpen;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAiModalOpen, handleClose, aiServerMode, hasAiDebugParam]);

  const handleToggleSiteAttachment = useCallback(
    (nextAttached: boolean) => {
      setManualSiteAttachMap((prev) => ({
        ...prev,
        [siteAttachmentKey]: nextAttached,
      }));
    },
    [siteAttachmentKey]
  );

  const handleGenerateReport = useCallback(() => {
    if (
      inFlightLockRef.current ||
      chatStatus === 'submitted' ||
      chatStatus === 'streaming'
    ) {
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      activateFallback('offline', null, null);
      return;
    }

    inFlightLockRef.current = true;
    userAbortedRef.current = false;
    pendingFollowUpRef.current = null;
    activeRequestSessionKeyRef.current = sessionKey;
    clearLastError();
    clearError();
    setMessages([]);
    persistSession({
      key: sessionKey,
      status: 'streaming',
      messages: [],
      fallbackReport: null,
      fallbackReason: null,
      retryAfterSeconds: null,
      followUpCount: 0,
      lastFailedFollowUp: null,
      updatedAt: Date.now(),
    });

    const triggerText =
      language === 'vi'
        ? `Hãy tạo báo cáo tư vấn chiến lược thương mại điện tử cho khu vực ${regionContext.name}.`
        : `Generate a strategic e-commerce consultation report for ${regionContext.name}.`;

    void sendMessage(
      { text: triggerText },
      {
        body: {
          mode: 'report',
          ...(aiServerMode === 'mock' ? { mockOutcome } : {}),
          language,
          scenario,
          regionContext,
          siteEvaluation: siteEvaluationPayload,
        },
      }
    );
  }, [
    chatStatus,
    activateFallback,
    clearLastError,
    clearError,
    setMessages,
    persistSession,
    sessionKey,
    aiServerMode,
    mockOutcome,
    language,
    regionContext,
    scenario,
    siteEvaluationPayload,
    sendMessage,
  ]);

  const handleSubmitFollowUp = useCallback(
    (question: string) => {
      const trimmed = question.trim();
      if (
        !trimmed ||
        trimmed.length > MAX_FOLLOWUP_LENGTH ||
        inFlightLockRef.current ||
        chatStatus === 'submitted' ||
        chatStatus === 'streaming'
      ) {
        return;
      }

      const currentFollowUps = countCompletedFollowUps(messages);
      if (currentFollowUps >= MAX_FOLLOWUP_TURNS) return;

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        persistSession({
          key: sessionKey,
          status: 'completed',
          messages,
          fallbackReport: null,
          fallbackReason: null,
          retryAfterSeconds: null,
          followUpCount: currentFollowUps,
          lastFailedFollowUp: {
            question: trimmed,
            errorMessage:
              language === 'vi'
                ? 'Trình duyệt đang ngoại tuyến. Vui lòng kết nối mạng và thử gửi lại.'
                : 'Browser is offline. Reconnect and retry this question.',
          },
          updatedAt: Date.now(),
        });
        return;
      }

      inFlightLockRef.current = true;
      userAbortedRef.current = false;
      activeRequestSessionKeyRef.current = sessionKey;
      pendingFollowUpRef.current = {
        question: trimmed,
        prevMessages: messages,
        prevFollowUpCount: currentFollowUps,
      };
      clearLastError();
      clearError();
      if (activeSession?.lastFailedFollowUp) {
        persistSession({
          key: sessionKey,
          status: 'completed',
          messages,
          fallbackReport: null,
          fallbackReason: null,
          retryAfterSeconds: null,
          followUpCount: currentFollowUps,
          lastFailedFollowUp: null,
          updatedAt: Date.now(),
        });
      }

      void sendMessage(
        { text: trimmed },
        {
          body: {
            mode: 'followup',
            ...(aiServerMode === 'mock' ? { mockOutcome } : {}),
            language,
            scenario,
            regionContext,
            siteEvaluation: siteEvaluationPayload,
          },
        }
      );
    },
    [
      chatStatus,
      messages,
      persistSession,
      sessionKey,
      aiServerMode,
      mockOutcome,
      language,
      clearLastError,
      clearError,
      sendMessage,
      scenario,
      regionContext,
      siteEvaluationPayload,
      activeSession?.lastFailedFollowUp,
    ]
  );

  const handleRetryFailedFollowUp = useCallback(() => {
    const failed = activeSession?.lastFailedFollowUp;
    if (!failed) return;
    handleSubmitFollowUp(failed.question);
  }, [activeSession?.lastFailedFollowUp, handleSubmitFollowUp]);

  const handleCopyReport = useCallback(async (textToCopy: string) => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopiedReport(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedReport(false);
      }, 2000);
    } catch {
      // ignore clipboard denial in restricted environments
    }
  }, []);

  const isMockDebugOpen =
    aiServerMode === 'mock' && (mockDebugOverride ?? hasAiDebugParam);
  const isGenerating =
    chatStatus === 'submitted' || chatStatus === 'streaming';

  return {
    t,
    isAiModalOpen,
    scenario,
    setScenario,
    regionContext,
    siteEvaluationContext,
    activeSession,
    messages,
    isGenerating,
    copiedReport,
    isMockDebugOpen,
    mockOutcome,
    setMockOutcome,
    hideMockDebug: () => {
      setMockDebugOverride(false);
      setMockOutcome('success');
    },
    handleClose,
    handleToggleSiteAttachment,
    handleGenerateReport,
    handleStopGeneration,
    handleSubmitFollowUp,
    handleRetryFailedFollowUp,
    handleCopyReport,
  };
}
