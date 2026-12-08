'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { useMapStore } from '@/store/useMapStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import {
  buildConsultationRegionContext,
  buildSessionKey,
  loadCachedDemographics,
  loadCachedEcommerce,
  loadCachedPoisGeoJson,
} from '@/lib/ai/context';
import { buildFallbackReport } from '@/lib/ai/fallback';
import { extractMessageText, MAX_FOLLOWUP_TURNS } from '@/lib/ai/schema';
import {
  isSitePointWithinRegion,
  loadCachedBoundaryGeoJson,
} from '@/lib/ai/siteAttachment';
import type {
  AiServerMode,
  BusinessScenario,
  ConsultantUIMessage,
  ConsultationSession,
  ConsultationStatus,
  FailedFollowUpState,
  FallbackReason,
  MockOutcome,
  SessionKey,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type { DemographicMetric, EcommerceMetric } from '@/types/market';

const INITIAL_RESPONSE_TIMEOUT_MS = 16_000;
const MOCK_TIMEOUT_TEST_MS = 2_500;
const INACTIVITY_TIMEOUT_MS = 10_000;
const HARD_CAP_TIMEOUT_MS = 30_000;

interface ParsedApiErrorPayload {
  status: number;
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
  fallbackReport?: string;
}

interface PendingFollowUpRef {
  question: string;
  prevMessages: ConsultantUIMessage[];
  prevFollowUpCount: number;
}

// Temporary consultation sessions stored in browser memory; cleared on page reload (FR-011).
const consultationSessions = new Map<SessionKey, ConsultationSession>();

function createAnalyzeTransport() {
  let lastError: ParsedApiErrorPayload | null = null;

  const transport = new DefaultChatTransport<ConsultantUIMessage>({
    api: '/api/analyze',
    fetch: async (input, init) => {
      lastError = null;
      const response = await fetch(input, init);
      if (!response.ok) {
        let parsed: Record<string, unknown> = {};
        try {
          parsed = (await response.clone().json()) as Record<string, unknown>;
        } catch {
          // ignore non-json error body
        }
        lastError = {
          status: response.status,
          code: typeof parsed.code === 'string' ? parsed.code : undefined,
          message: typeof parsed.message === 'string' ? parsed.message : undefined,
          retryAfterSeconds:
            typeof parsed.retryAfterSeconds === 'number'
              ? parsed.retryAfterSeconds
              : undefined,
          fallbackReport:
            typeof parsed.fallbackReport === 'string'
              ? parsed.fallbackReport
              : undefined,
        };
      }
      return response;
    },
  });

  return {
    transport,
    getLastError: () => lastError,
  };
}

export function getPrimaryReportText(messages: ConsultantUIMessage[]): string {
  const firstAssistant = messages.find((m) => m.role === 'assistant');
  if (!firstAssistant) return '';
  return extractMessageText(firstAssistant);
}

export function getReasoningText(message: ConsultantUIMessage): string {
  if (!Array.isArray(message.parts)) return '';
  return message.parts
    .filter((p) => p.type === 'reasoning' && 'text' in p && typeof p.text === 'string')
    .map((p) => ('text' in p && typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();
}

export function hasActiveReasoningPart(messages: ConsultantUIMessage[]): boolean {
  const lastAssistant = [...messages]
    .reverse()
    .find((m) => m.role === 'assistant');
  if (!lastAssistant || !Array.isArray(lastAssistant.parts)) return false;
  const hasReasoning = lastAssistant.parts.some((p) => p.type === 'reasoning');
  const hasText = lastAssistant.parts.some(
    (p) => p.type === 'text' && typeof p.text === 'string' && p.text.length > 0
  );
  return hasReasoning && !hasText;
}

export function countCompletedFollowUps(messages: ConsultantUIMessage[]): number {
  const userCount = messages.filter((m) => m.role === 'user').length;
  return Math.min(MAX_FOLLOWUP_TURNS, Math.max(0, userCount - 1));
}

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

  const [{ transport: analyzeTransport, getLastError }] = useState(() =>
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

    if (!selectedRegion) {
      void loadCachedDemographics().then((data) => {
        if (!cancelled && data) setNationalDemos(data);
      });
      void loadCachedEcommerce().then((data) => {
        if (!cancelled && data) setNationalEcom(data);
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
  }, [isAiModalOpen, selectedRegion, lastSiteAnalysis, aiServerMode]);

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
      }),
    [
      selectedRegion,
      selectedDemographics,
      selectedEcommerce,
      poisGeoJson,
      language,
      nationalDemos,
      nationalEcom,
    ]
  );

  const siteAttachmentKey = useMemo(() => {
    if (!lastSiteAnalysis) return 'none';
    return `${regionContext.code}::${lastSiteAnalysis.center[0].toFixed(4)},${lastSiteAnalysis.center[1].toFixed(4)}:${lastSiteAnalysis.radiusKm}:${lastSiteAnalysis.suitabilityScore}`;
  }, [regionContext.code, lastSiteAnalysis]);

  const siteEvaluationContext: SiteEvaluationContext | null = useMemo(() => {
    if (!lastSiteAnalysis) return null;
    const isWithinSelectedRegion = isSitePointWithinRegion(
      lastSiteAnalysis.center,
      selectedRegion,
      boundaryGeoJson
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
            lastFailedFollowUp: {
              question: pendingFollowUp.question,
              errorMessage:
                ctx.language === 'vi'
                  ? 'Không thể hoàn tất câu hỏi nối tiếp. Dữ liệu trước đó vẫn được giữ nguyên.'
                  : 'Unable to complete follow-up question. Prior conversation turns remain preserved.',
            },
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
        isAbort && !pendingFollowUp ? 'stopped' : 'completed';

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
      const apiErr = getLastError();
      const pendingFollowUp = pendingFollowUpRef.current;
      pendingFollowUpRef.current = null;

      const ctx = latestContextRef.current;
      const reqKey = activeRequestSessionKeyRef.current;
      activeRequestSessionKeyRef.current = null;
      if (!reqKey || reqKey !== ctx.sessionKey) {
        return;
      }

      // Preserve prior report & turns if a follow-up request fails (FR-008, FR-015)
      if (pendingFollowUp) {
        setMessages(pendingFollowUp.prevMessages);

        let errorMessage =
          ctx.language === 'vi'
            ? 'Không thể gửi câu hỏi nối tiếp. Dữ liệu báo cáo trước đó vẫn được giữ nguyên.'
            : 'Unable to complete follow-up question. Prior conversation turns remain preserved.';
        if (apiErr?.status === 429) {
          const waitSec = apiErr.retryAfterSeconds ?? 60;
          errorMessage =
            ctx.language === 'vi'
              ? `Vượt quá giới hạn 5 yêu cầu/phút. Vui lòng chờ ${waitSec} giây rồi thử lại.`
              : `Rate limit exceeded (5 req/min). Please wait ${waitSec}s and retry.`;
        } else if (apiErr?.message) {
          errorMessage = apiErr.message;
        }

        const failedState: FailedFollowUpState = {
          question: pendingFollowUp.question,
          errorMessage,
          retryAfterSeconds: apiErr?.retryAfterSeconds,
        };

        persistSession({
          key: ctx.sessionKey,
          status: 'completed',
          messages: pendingFollowUp.prevMessages,
          fallbackReport: null,
          fallbackReason: null,
          retryAfterSeconds: null,
          followUpCount: pendingFollowUp.prevFollowUpCount,
          lastFailedFollowUp: failedState,
        });
        return;
      }

      if (apiErr?.status === 429) {
        activateFallback(
          'rate_limited',
          apiErr.fallbackReport ?? null,
          apiErr.retryAfterSeconds ?? 60
        );
        return;
      }
      if (apiErr?.status === 503) {
        const isUnconfigured =
          apiErr.message?.toLowerCase().includes('not configured') ||
          apiErr.message?.toLowerCase().includes('chưa được cấu hình');
        activateFallback(
          isUnconfigured ? 'unconfigured' : 'service_error',
          apiErr.fallbackReport ?? null,
          null
        );
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        activateFallback('offline', null, null);
        return;
      }
      activateFallback('service_error', null, null);
    },
  });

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
      clearError();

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
      clearError,
      sendMessage,
      scenario,
      regionContext,
      siteEvaluationPayload,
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
