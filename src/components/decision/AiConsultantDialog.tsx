'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport } from 'ai';
import { Streamdown } from 'streamdown';
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
  User,
  X,
} from 'lucide-react';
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
import { ContextSummaryCard } from './ContextSummaryCard';
import { ScenarioSelector } from './ScenarioSelector';
import { FollowUpPanel } from './FollowUpPanel';
import { MockControlsPanel } from './MockControlsPanel';
import type {
  AiServerMode,
  BusinessScenario,
  ConsultantMessageMetadata,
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
let lastApiError: ParsedApiErrorPayload | null = null;

const analyzeTransport = new DefaultChatTransport<ConsultantUIMessage>({
  api: '/api/analyze',
  fetch: async (input, init) => {
    lastApiError = null;
    const response = await fetch(input, init);
    if (!response.ok) {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = (await response.json()) as Record<string, unknown>;
      } catch {
        // ignore non-json error body
      }
      lastApiError = {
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

function getPrimaryReportText(messages: ConsultantUIMessage[]): string {
  const firstAssistant = messages.find((m) => m.role === 'assistant');
  if (!firstAssistant) return '';
  return extractMessageText(firstAssistant);
}

function getReasoningText(message: ConsultantUIMessage): string {
  if (!Array.isArray(message.parts)) return '';
  return message.parts
    .filter((p) => p.type === 'reasoning' && 'text' in p && typeof p.text === 'string')
    .map((p) => ('text' in p && typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();
}

function hasActiveReasoningPart(messages: ConsultantUIMessage[]): boolean {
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

function countCompletedFollowUps(messages: ConsultantUIMessage[]): number {
  const userCount = messages.filter((m) => m.role === 'user').length;
  return Math.min(MAX_FOLLOWUP_TURNS, Math.max(0, userCount - 1));
}

export function AiConsultantDialog() {
  const isAiModalOpen = useMapStore((s) => s.isAiModalOpen);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const selectedRegion = useMapStore((s) => s.selectedRegion);
  const selectedDemographics = useMapStore((s) => s.selectedDemographics);
  const selectedEcommerce = useMapStore((s) => s.selectedEcommerce);
  const lastSiteAnalysis = useMapStore((s) => s.lastSiteAnalysis);
  const { t, language } = useTranslation();

  const [scenario, setScenario] = useState<BusinessScenario>('o2o_showroom');
  const [poisGeoJson, setPoisGeoJson] = useState<GeoJSON.FeatureCollection | null>(
    null
  );
  const [boundaryGeoJson, setBoundaryGeoJson] =
    useState<GeoJSON.FeatureCollection | null>(null);
  const [nationalDemos, setNationalDemos] = useState<DemographicMetric[] | null>(
    null
  );
  const [nationalEcom, setNationalEcom] = useState<EcommerceMetric[] | null>(null);
  const [manualSiteAttachMap, setManualSiteAttachMap] = useState<
    Record<string, boolean>
  >({});
  const [sessionMap, setSessionMap] = useState<Record<SessionKey, ConsultationSession>>(
    () => Object.fromEntries(consultationSessions)
  );
  const [copiedReport, setCopiedReport] = useState(false);
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<
    Record<string, boolean>
  >({});
  const [aiServerMode, setAiServerMode] = useState<AiServerMode | null>(null);
  const [mockDebugOverride, setMockDebugOverride] = useState<boolean | null>(null);
  const [mockOutcome, setMockOutcome] = useState<MockOutcome>('success');

  const inFlightLockRef = useRef(false);
  const userAbortedRef = useRef(false);
  const pendingFollowUpRef = useRef<PendingFollowUpRef | null>(null);
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardCapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

      if (pendingFollowUp) {
        if (!wasUserAbort && (isError || isAbort)) {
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
      const apiErr = lastApiError;
      const pendingFollowUp = pendingFollowUpRef.current;

      // Preserve prior report & turns if a follow-up request fails (FR-008, FR-015)
      if (pendingFollowUp) {
        pendingFollowUpRef.current = null;
        const ctx = latestContextRef.current;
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

  // Reset timers & in-flight lock on context key switch
  useEffect(() => {
    return () => {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
    };
  }, [sessionKey, clearWatchdogTimers]);

  // Dual-timer watchdog (10s inactivity reset on stream activity + 30s hard cap)
  const triggerTimeoutFallback = useCallback(() => {
    void stop();
    const pendingFollowUp = pendingFollowUpRef.current;
    if (pendingFollowUp) {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
      const ctx = latestContextRef.current;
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

  const handleClose = useCallback(() => {
    if (chatStatus === 'submitted' || chatStatus === 'streaming') {
      userAbortedRef.current = true;
      void stop();
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
    }
    setAiModalOpen(false);
  }, [chatStatus, stop, clearWatchdogTimers, setAiModalOpen]);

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
        const urlDebug =
          typeof window !== 'undefined' &&
          new URLSearchParams(window.location.search).get('aiDebug') === '1';
        setMockDebugOverride((prev) => {
          const currentlyOpen = prev ?? urlDebug;
          if (currentlyOpen) {
            setMockOutcome('success');
          }
          return !currentlyOpen;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAiModalOpen, handleClose, aiServerMode]);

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

  if (!isAiModalOpen) return null;

  const hasAiDebugParam =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('aiDebug') === '1';
  const isMockDebugOpen =
    aiServerMode === 'mock' && (mockDebugOverride ?? hasAiDebugParam);

  const isGenerating =
    chatStatus === 'submitted' || chatStatus === 'streaming';
  const primaryReportText = getPrimaryReportText(messages);
  const showReasoningStatus = isGenerating && hasActiveReasoningPart(messages);

  const isFallback = activeSession?.status === 'fallback';
  const fallbackReason = activeSession?.fallbackReason ?? null;
  const fallbackBannerText = (() => {
    if (!fallbackReason) return null;
    const template = t.aiDialog.fallbackBanners[fallbackReason];
    return template.replace(
      '{seconds}',
      String(activeSession?.retryAfterSeconds ?? 60)
    );
  })();

  const displayedReport = isFallback
    ? activeSession?.fallbackReport ?? ''
    : primaryReportText;

  // Follow-up conversation turns start after the initial trigger prompt + primary report (index >= 2)
  const followUpMessages = isFallback ? [] : messages.slice(2);
  const primaryAssistantMessage = !isFallback
    ? messages.find((m) => m.role === 'assistant')
    : undefined;
  const primaryReasoning = primaryAssistantMessage
    ? getReasoningText(primaryAssistantMessage)
    : '';

  const showFollowUpSection =
    isFallback ||
    (Boolean(primaryReportText) &&
      (activeSession?.status === 'completed' ||
        activeSession?.status === 'stopped' ||
        followUpMessages.length > 0));

  const renderModelBadge = (metadata?: ConsultantMessageMetadata) => {
    if (!metadata?.modelLabel) return null;
    if (metadata.isFallback) {
      const tooltip = metadata.fallbackFrom
        ? t.aiDialog.fallbackModelTooltip.replace('{primary}', metadata.fallbackFrom)
        : undefined;
      return (
        <span
          title={tooltip}
          className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-700/70"
        >
          {metadata.modelLabel} · {t.aiDialog.fallbackModelTag}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border bg-indigo-50/90 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70">
        {metadata.modelLabel}
      </span>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consultant-dialog-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
      className="fixed inset-0 bg-black/55 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden transition-colors">
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 sm:py-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 bg-gradient-to-tr from-indigo-600 to-violet-600 rounded-xl text-white shadow-sm shrink-0">
              <Sparkles className="w-5 h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <h3
                id="ai-consultant-dialog-title"
                className="font-bold text-zinc-900 dark:text-zinc-100 text-sm sm:text-base truncate"
              >
                {t.aiDialog.title}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                {t.aiDialog.subtitle}
              </p>
            </div>
          </div>
          <button
            onClick={handleClose}
            aria-label={t.aiDialog.close}
            className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-5 py-4 space-y-4">
          {isMockDebugOpen && (
            <MockControlsPanel
              outcome={mockOutcome}
              onChange={setMockOutcome}
              onHide={() => {
                setMockDebugOverride(false);
                setMockOutcome('success');
              }}
              disabled={isGenerating}
            />
          )}

          <ScenarioSelector
            value={scenario}
            onChange={setScenario}
            disabled={isGenerating}
          />

          <ContextSummaryCard
            regionContext={regionContext}
            siteEvaluation={siteEvaluationContext}
            onToggleSiteAttachment={handleToggleSiteAttachment}
            disableSiteToggle={isGenerating}
          />

          {/* Fallback Status Banner */}
          {isFallback && fallbackBannerText && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2 flex-1 min-w-[200px]">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{fallbackBannerText}</span>
              </div>
              <button
                onClick={handleGenerateReport}
                disabled={isGenerating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs cursor-pointer transition-colors shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{t.aiDialog.retryLiveAi}</span>
              </button>
            </div>
          )}

          {/* Stopped Notice */}
          {activeSession?.status === 'stopped' && !isGenerating && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 px-3.5 py-2 text-xs text-zinc-600 dark:text-zinc-300">
              {t.aiDialog.stoppedNotice}
            </div>
          )}

          {/* Primary Report Output Area */}
          {displayedReport || isGenerating ? (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>{t.aiDialog.strategicReport}</span>
                  {!isFallback && renderModelBadge(primaryAssistantMessage?.metadata)}
                </div>

                <div className="flex items-center gap-2">
                  {isGenerating && (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>
                        {showReasoningStatus
                          ? t.aiDialog.reasoningStatus
                          : t.aiDialog.analyzing}
                      </span>
                    </span>
                  )}

                  {displayedReport && (
                    <button
                      type="button"
                      onClick={() => void handleCopyReport(displayedReport)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
                    >
                      {copiedReport ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                          <span className="text-emerald-600 dark:text-emerald-400">
                            {t.aiDialog.copiedReport}
                          </span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{t.aiDialog.copyReport}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {primaryReasoning && primaryAssistantMessage && (
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedReasoningIds((prev) => ({
                        ...prev,
                        [primaryAssistantMessage.id]:
                          !prev[primaryAssistantMessage.id],
                      }))
                    }
                    className="inline-flex items-center gap-1 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer font-medium"
                  >
                    {expandedReasoningIds[primaryAssistantMessage.id] ? (
                      <ChevronDown className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronRight className="w-3.5 h-3.5" />
                    )}
                    <span>{t.aiDialog.reasoningStatus}</span>
                  </button>
                  {expandedReasoningIds[primaryAssistantMessage.id] && (
                    <p className="mt-1.5 pl-4 border-l-2 border-zinc-300 dark:border-zinc-700 whitespace-pre-line leading-relaxed">
                      {primaryReasoning}
                    </p>
                  )}
                </div>
              )}

              {displayedReport ? (
                <div className="text-xs sm:text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 space-y-2 [&_h2]:text-sm [&_h2]:sm:text-base [&_h2]:font-bold [&_h2]:text-zinc-900 dark:[&_h2]:text-zinc-100 [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h3]:text-xs [&_h3]:sm:text-sm [&_h3]:font-semibold [&_h3]:text-zinc-900 dark:[&_h3]:text-zinc-100 [&_h3]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_p]:my-1 [&_strong]:font-semibold">
                  <Streamdown
                    isAnimating={isGenerating && followUpMessages.length === 0}
                    linkSafety={{ enabled: false }}
                  >
                    {displayedReport}
                  </Streamdown>
                </div>
              ) : (
                <div className="flex items-center gap-2 py-4 text-xs text-zinc-500 dark:text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  <span>{t.aiDialog.analyzing}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              {t.aiDialog.readyPrompt}
            </div>
          )}

          {/* Multi-turn Follow-Up Conversation Thread */}
          {followUpMessages.length > 0 && (
            <div className="space-y-2.5">
              {followUpMessages.map((msg, idx) => {
                const text = extractMessageText(msg);
                const reasoning = getReasoningText(msg);
                const isLastMessage = idx === followUpMessages.length - 1;

                if (msg.role === 'user') {
                  return (
                    <div key={msg.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-indigo-600 text-white px-3.5 py-2 text-xs sm:text-sm flex items-start gap-2 shadow-xs">
                        <User className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-90" />
                        <span>{text}</span>
                      </div>
                    </div>
                  );
                }

                return (
                  <div key={msg.id} className="flex justify-start">
                    <div className="max-w-[92%] rounded-2xl rounded-tl-sm border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-950/70 px-3.5 py-2.5 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400">
                        <Bot className="w-3.5 h-3.5" />
                        <span>{t.aiDialog.title}</span>
                        {renderModelBadge(msg.metadata)}
                      </div>

                      {reasoning && (
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedReasoningIds((prev) => ({
                                ...prev,
                                [msg.id]: !prev[msg.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer"
                          >
                            {expandedReasoningIds[msg.id] ? (
                              <ChevronDown className="w-3 h-3" />
                            ) : (
                              <ChevronRight className="w-3 h-3" />
                            )}
                            <span>{t.aiDialog.reasoningStatus}</span>
                          </button>
                          {expandedReasoningIds[msg.id] && (
                            <p className="mt-1 pl-3 border-l-2 border-zinc-300 dark:border-zinc-700 whitespace-pre-line">
                              {reasoning}
                            </p>
                          )}
                        </div>
                      )}

                      {text ? (
                        <div className="text-xs sm:text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_strong]:font-semibold">
                          <Streamdown
                            isAnimating={isGenerating && isLastMessage}
                            linkSafety={{ enabled: false }}
                          >
                            {text}
                          </Streamdown>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2 py-1 text-xs text-zinc-500 dark:text-zinc-400">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                          <span>{t.aiDialog.analyzing}</span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Follow-Up Q&A Input & Suggested Questions */}
          {showFollowUpSection && (
            <FollowUpPanel
              scenario={scenario}
              followUpCount={
                activeSession?.followUpCount ?? countCompletedFollowUps(messages)
              }
              isFallbackMode={isFallback}
              isGenerating={isGenerating}
              lastFailedFollowUp={activeSession?.lastFailedFollowUp ?? null}
              onSubmitQuestion={handleSubmitFollowUp}
              onRetryFailed={handleRetryFailedFollowUp}
            />
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-4 sm:px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900 shrink-0">
          <button
            onClick={handleClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            {t.aiDialog.close}
          </button>

          {isGenerating ? (
            <button
              onClick={() => {
                userAbortedRef.current = true;
                void stop();
                clearWatchdogTimers();
                inFlightLockRef.current = false;
                pendingFollowUpRef.current = null;
              }}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 shadow-sm cursor-pointer transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{t.aiDialog.stopGeneration}</span>
            </button>
          ) : (
            <button
              onClick={handleGenerateReport}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 shadow-md shadow-indigo-500/20 cursor-pointer transition-all"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {displayedReport
                  ? t.aiDialog.regenerateAnalysis
                  : t.aiDialog.requestAnalysis}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
