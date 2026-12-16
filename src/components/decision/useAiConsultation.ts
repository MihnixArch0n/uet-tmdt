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
  buildSessionKey,
} from '@/lib/ai/context';
import { buildFallbackReport } from '@/lib/ai/fallback';
import { MAX_FOLLOWUP_LENGTH, MAX_FOLLOWUP_TURNS } from '@/lib/ai/schema';
import { useConsultationDatasets } from './useConsultationDatasets';
import { useStreamWatchdog } from './useStreamWatchdog';
import type {
  BusinessScenario,
  ConsultantUIMessage,
  ConsultationSession,
  ConsultationStatus,
  FallbackReason,
  MockOutcome,
  SessionKey,
} from '@/types/ai-consultant';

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
  const [sessionMap, setSessionMap] = useState<Record<SessionKey, ConsultationSession>>(
    () => Object.fromEntries(consultationSessions)
  );
  const [copiedReport, setCopiedReport] = useState(false);
  const [mockDebugOverride, setMockDebugOverride] = useState<boolean | null>(null);
  const [mockOutcome, setMockOutcome] = useState<MockOutcome>('success');
  const [hasAiDebugParam] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('aiDebug') === '1'
  );

  const {
    aiServerMode,
    regionContext,
    siteEvaluationContext,
    siteEvaluationPayload,
    handleToggleSiteAttachment,
  } = useConsultationDatasets({
    isAiModalOpen,
    selectedRegion,
    selectedDemographics,
    selectedEcommerce,
    lastSiteAnalysis,
    language,
  });

  const inFlightLockRef = useRef(false);
  const userAbortedRef = useRef(false);
  const pendingFollowUpRef = useRef<PendingFollowUpRef | null>(null);
  const activeRequestSessionKeyRef = useRef<SessionKey | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearWatchdogRef = useRef<() => void>(() => {});

  const clearWatchdogTimers = useCallback(() => {
    clearWatchdogRef.current();
  }, []);

  const [{ transport: analyzeTransport, getLastError, clearLastError }] = useState(() =>
    createAnalyzeTransport()
  );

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

  const isGenerating =
    chatStatus === 'submitted' || chatStatus === 'streaming';
  const isMockTimeoutTest =
    aiServerMode === 'mock' && mockOutcome === 'timeout';
  const inactivityMs = isMockTimeoutTest
    ? MOCK_TIMEOUT_TEST_MS
    : chatStatus === 'submitted'
    ? INITIAL_RESPONSE_TIMEOUT_MS
    : INACTIVITY_TIMEOUT_MS;

  const { clearWatchdogTimers: clearWatchdog } = useStreamWatchdog({
    isGenerating,
    activityDep: messages,
    inactivityMs,
    hardCapMs: HARD_CAP_TIMEOUT_MS,
    onTimeout: triggerTimeoutFallback,
  });

  useEffect(() => {
    clearWatchdogRef.current = clearWatchdog;
  }, [clearWatchdog]);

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
