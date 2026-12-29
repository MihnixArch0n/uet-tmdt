'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { useMapStore } from '@/store/useMapStore';
import { useSiteScoringStore } from '@/store/useSiteScoringStore';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import {
  countCompletedFollowUps,
  createAnalyzeTransport,
  getPrimaryReportText,
  hasSubstantialPartialText,
  parseStreamError,
  resolveFollowUpErrorState,
  resolveReportErrorFallback,
  shouldAutoRetryMidStream,
} from '@/lib/ai/consultationState';
import { buildSessionKey } from '@/lib/ai/context';
import { buildFallbackReport } from '@/lib/ai/fallback';
import {
  extractMessageText,
  MAX_FOLLOWUP_LENGTH,
  MAX_FOLLOWUP_TURNS,
} from '@/lib/ai/schema';
import { useConsultationDatasets } from './useConsultationDatasets';
import { useStreamWatchdog } from './useStreamWatchdog';
import { AI_AUTH_CHANGE_EVENT } from '@/components/auth/AiAccessPanel';
import type {
  BusinessScenario,
  ConsultantUIMessage,
  ConsultationSession,
  ConsultationStatus,
  FallbackReason,
  MockOutcome,
  SessionKey,
} from '@/types/ai-consultant';

const INITIAL_RESPONSE_TIMEOUT_MS = 55_000;
const MOCK_TIMEOUT_TEST_MS = 2_500;
const INACTIVITY_TIMEOUT_MS = 25_000;
const AUTO_RETRY_DELAY_MS = 50;

interface PendingFollowUpRef {
  question: string;
  prevMessages: ConsultantUIMessage[];
  prevFollowUpCount: number;
}

const consultationSessions = new Map<SessionKey, ConsultationSession>();

export function useAiConsultation() {
  const isAiModalOpen = useMapStore((s) => s.isAiModalOpen);
  const setAiModalOpen = useMapStore((s) => s.setAiModalOpen);
  const selectedEntity = useMapStore((s) => s.selectedEntity);
  const siteAnalysisResult = useMapStore((s) => s.siteAnalysisResult);
  const detailedSiteResult = useSiteScoringStore((s) => s.detailedResult);
  const siteA = useSiteScoringStore((s) => s.siteA);
  const siteB = useSiteScoringStore((s) => s.siteB);
  const addressA = useSiteScoringStore((s) => s.addressA);
  const addressB = useSiteScoringStore((s) => s.addressB);
  const isCompareMode = useSiteScoringStore((s) => s.isCompareMode);
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];

  const [scenario, setScenario] = useState<BusinessScenario>('o2o_showroom');
  const [sessionMap, setSessionMap] = useState<Record<SessionKey, ConsultationSession>>(
    () => Object.fromEntries(consultationSessions),
  );
  const [copiedReport, setCopiedReport] = useState(false);
  const [mockDebugOverride, setMockDebugOverride] = useState<boolean | null>(null);
  const [mockOutcome, setMockOutcome] = useState<MockOutcome>('success');
  const [hasAiDebugParam] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('aiDebug') === '1',
  );

  const {
    aiServerMode,
    isDatasetsLoading,
    regionContext,
    siteEvaluationContext,
    siteEvaluationPayload,
    comparisonSitesPayload,
    handleToggleSiteAttachment,
  } = useConsultationDatasets({
    isAiModalOpen,
    selectedEntity,
    siteAnalysisResult,
    detailedSiteResult,
    siteA,
    siteB,
    addressA,
    addressB,
    isCompareMode,
    language,
  });

  const inFlightLockRef = useRef(false);
  const userAbortedRef = useRef(false);
  const pendingFollowUpRef = useRef<PendingFollowUpRef | null>(null);
  const requestTokenRef = useRef(0);
  const activeRequestTokenRef = useRef<number | null>(null);
  const activeRequestSessionKeyRef = useRef<SessionKey | null>(null);
  const abortedMessageIdsRef = useRef<Set<string>>(new Set());
  const midStreamRetryCountRef = useRef(0);
  const latestMessagesRef = useRef<ConsultantUIMessage[]>([]);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearWatchdogRef = useRef<() => void>(() => {});
  const runGenerateReportRef = useRef<(isAutoRetry: boolean) => void>(() => {});
  const runSubmitFollowUpRef = useRef<
    (question: string, isAutoRetry: boolean) => void
  >(() => {});

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const clearWatchdogTimers = useCallback(() => {
    clearWatchdogRef.current();
  }, []);

  const [{ transport: analyzeTransport, getLastError, clearLastError }] = useState(() =>
    createAnalyzeTransport(),
  );

  const sessionKey = useMemo(
    () =>
      buildSessionKey({
        regionCode: regionContext.code,
        scenario,
        language,
        siteEvaluation: siteEvaluationContext,
        comparisonSites: comparisonSitesPayload,
      }),
    [regionContext.code, scenario, language, siteEvaluationContext, comparisonSitesPayload],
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
    [],
  );

  const latestContextRef = useRef({
    language,
    scenario,
    regionContext,
    siteEvaluationPayload,
    comparisonSitesPayload,
    sessionKey,
    aiServerMode,
    isAiModalOpen,
  });
  useEffect(() => {
    latestContextRef.current = {
      language,
      scenario,
      regionContext,
      siteEvaluationPayload,
      comparisonSitesPayload,
      sessionKey,
      aiServerMode,
      isAiModalOpen,
    };
  }, [
    language,
    scenario,
    regionContext,
    siteEvaluationPayload,
    comparisonSitesPayload,
    sessionKey,
    aiServerMode,
    isAiModalOpen,
  ]);

  const scheduleAutoRetry = useCallback(
    (expectedSessionKey: SessionKey, followUpQuestion: string | null) => {
      clearRetryTimer();
      midStreamRetryCountRef.current += 1;
      retryTimerRef.current = setTimeout(() => {
        retryTimerRef.current = null;
        const ctx = latestContextRef.current;
        if (
          !ctx.isAiModalOpen ||
          ctx.sessionKey !== expectedSessionKey ||
          userAbortedRef.current ||
          inFlightLockRef.current
        ) {
          return;
        }
        if (followUpQuestion !== null) {
          runSubmitFollowUpRef.current(followUpQuestion, true);
        } else {
          runGenerateReportRef.current(true);
        }
      }, AUTO_RETRY_DELAY_MS);
    },
    [clearRetryTimer],
  );

  const setMessagesRef = useRef<(messages: ConsultantUIMessage[]) => void>(() => {});

  const activateFallback = useCallback(
    (
      reason: FallbackReason,
      customReport?: string | null,
      retryAfterSeconds: number | null = null,
    ) => {
      clearRetryTimer();
      clearWatchdogTimers();
      requestTokenRef.current += 1;
      activeRequestTokenRef.current = null;
      activeRequestSessionKeyRef.current = null;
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
          comparisonSites: ctx.comparisonSitesPayload,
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
        interruptedNotice: null,
        updatedAt: Date.now(),
      });
    },
    [clearRetryTimer, clearWatchdogTimers, persistSession],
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
    onFinish: ({
      message: finishedMessage,
      messages: finishedMessages,
      isAbort,
      isDisconnect,
      isError,
      finishReason,
    }) => {
      if (isAbort) {
        const lastUserId = [...finishedMessages]
          .reverse()
          .find((m) => m.role === 'user')?.id;
        if (finishedMessage?.id && abortedMessageIdsRef.current.has(finishedMessage.id)) {
          abortedMessageIdsRef.current.delete(finishedMessage.id);
          return;
        }
        if (lastUserId && abortedMessageIdsRef.current.has(lastUserId)) {
          abortedMessageIdsRef.current.delete(lastUserId);
          return;
        }
      }

      const ctx = latestContextRef.current;
      const token = activeRequestTokenRef.current;
      const reqKey = activeRequestSessionKeyRef.current;
      if (
        token === null ||
        token !== requestTokenRef.current ||
        !reqKey ||
        reqKey !== ctx.sessionKey
      ) {
        return;
      }

      activeRequestTokenRef.current = null;
      activeRequestSessionKeyRef.current = null;
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      const wasUserAbort = userAbortedRef.current;
      userAbortedRef.current = false;
      const pendingFollowUp = pendingFollowUpRef.current;
      pendingFollowUpRef.current = null;

      const isAbnormalEnd =
        !wasUserAbort &&
        (isError || isAbort || isDisconnect || finishReason === undefined);
      const isOnline =
        typeof navigator === 'undefined' || navigator.onLine !== false;
      const isMockMode = ctx.aiServerMode === 'mock';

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
            interruptedNotice: null,
          });
          return;
        }

        const appendedAssistant = [
          ...finishedMessages.slice(pendingFollowUp.prevMessages.length),
        ]
          .reverse()
          .find((m) => m.role === 'assistant');
        const lastText = appendedAssistant
          ? extractMessageText(appendedAssistant).trim()
          : '';

        if (isAbnormalEnd || lastText.length === 0) {
          if (
            shouldAutoRetryMidStream({
              isUserAbort: false,
              isOnline,
              apiErr: null,
              retryCount: midStreamRetryCountRef.current,
              currentTextLength: lastText.length,
              isFollowUp: true,
              isMockMode,
            })
          ) {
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
              interruptedNotice: null,
            });
            scheduleAutoRetry(ctx.sessionKey, pendingFollowUp.question);
            return;
          }

          if (hasSubstantialPartialText(lastText, true) && isAbnormalEnd) {
            persistSession({
              key: ctx.sessionKey,
              status: 'completed',
              messages: finishedMessages,
              fallbackReport: null,
              fallbackReason: null,
              retryAfterSeconds: null,
              followUpCount: countCompletedFollowUps(finishedMessages),
              lastFailedFollowUp: {
                question: pendingFollowUp.question,
                errorMessage: AI_DIALOG_COPY[ctx.language].interruptedPartialNotice,
              },
              interruptedNotice: null,
            });
            return;
          }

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
              ctx.language,
            ),
            interruptedNotice: null,
          });
          return;
        }
      } else {
        const reportText = getPrimaryReportText(finishedMessages).trim();
        if (!wasUserAbort && isAbnormalEnd) {
          if (hasSubstantialPartialText(reportText, false)) {
            persistSession({
              key: ctx.sessionKey,
              status: 'stopped',
              messages: finishedMessages,
              fallbackReport: null,
              fallbackReason: null,
              retryAfterSeconds: null,
              followUpCount: countCompletedFollowUps(finishedMessages),
              lastFailedFollowUp: null,
              interruptedNotice:
                AI_DIALOG_COPY[ctx.language].interruptedPartialNotice,
            });
            return;
          }
          if (
            shouldAutoRetryMidStream({
              isUserAbort: false,
              isOnline,
              apiErr: null,
              retryCount: midStreamRetryCountRef.current,
              currentTextLength: reportText.length,
              isFollowUp: false,
              isMockMode,
            })
          ) {
            scheduleAutoRetry(ctx.sessionKey, null);
            return;
          }
          activateFallback(isAbort ? 'timeout' : 'service_error', null, null);
          return;
        }
        if (!wasUserAbort && reportText.length === 0) {
          activateFallback('service_error', null, null);
          return;
        }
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
        interruptedNotice: null,
      });
    },
    onError: (error) => {
      const ctx = latestContextRef.current;
      const token = activeRequestTokenRef.current;
      const reqKey = activeRequestSessionKeyRef.current;
      if (
        token === null ||
        token !== requestTokenRef.current ||
        !reqKey ||
        reqKey !== ctx.sessionKey
      ) {
        return;
      }

      activeRequestTokenRef.current = null;
      activeRequestSessionKeyRef.current = null;
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      const wasUserAbort = userAbortedRef.current;
      userAbortedRef.current = false;
      const apiErr = getLastError();
      clearLastError();
      const pendingFollowUp = pendingFollowUpRef.current;
      pendingFollowUpRef.current = null;

      const parsedStreamErr = apiErr ? null : parseStreamError(error, ctx.language);
      const partialMessages = latestMessagesRef.current;
      const isOnline =
        typeof navigator === 'undefined' || navigator.onLine !== false;
      const isMockMode = ctx.aiServerMode === 'mock';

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
            interruptedNotice: null,
          });
        } else {
          persistSession({
            key: ctx.sessionKey,
            status: 'stopped',
            messages: partialMessages,
            fallbackReport: null,
            fallbackReason: null,
            retryAfterSeconds: null,
            followUpCount: 0,
            lastFailedFollowUp: null,
            interruptedNotice: null,
          });
        }
        return;
      }

      if (pendingFollowUp) {
        const appendedAssistant = [
          ...partialMessages.slice(pendingFollowUp.prevMessages.length),
        ]
          .reverse()
          .find((m) => m.role === 'assistant');
        const partialFollowUpText = appendedAssistant
          ? extractMessageText(appendedAssistant).trim()
          : '';

        if (
          shouldAutoRetryMidStream({
            isUserAbort: false,
            isOnline,
            apiErr,
            retryCount: midStreamRetryCountRef.current,
            currentTextLength: partialFollowUpText.length,
            isFollowUp: true,
            isMockMode,
          })
        ) {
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
            interruptedNotice: null,
          });
          scheduleAutoRetry(ctx.sessionKey, pendingFollowUp.question);
          return;
        }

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
            ctx.language,
            error,
          ),
          interruptedNotice: null,
        });
        return;
      }

      const partialReportText = getPrimaryReportText(partialMessages).trim();
      if (apiErr === null && hasSubstantialPartialText(partialReportText, false)) {
        persistSession({
          key: ctx.sessionKey,
          status: 'stopped',
          messages: partialMessages,
          fallbackReport: null,
          fallbackReason: null,
          retryAfterSeconds: null,
          followUpCount: countCompletedFollowUps(partialMessages),
          lastFailedFollowUp: null,
          interruptedNotice:
            parsedStreamErr?.kind === 'overloaded'
              ? AI_DIALOG_COPY[ctx.language].interruptedOverloadedNotice
              : AI_DIALOG_COPY[ctx.language].interruptedPartialNotice,
        });
        return;
      }

      if (
        shouldAutoRetryMidStream({
          isUserAbort: false,
          isOnline,
          apiErr,
          retryCount: midStreamRetryCountRef.current,
          currentTextLength: partialReportText.length,
          isFollowUp: false,
          isMockMode,
        })
      ) {
        scheduleAutoRetry(ctx.sessionKey, null);
        return;
      }

      const fallback = resolveReportErrorFallback(apiErr, isOnline);
      const reason =
        apiErr === null && parsedStreamErr
          ? parsedStreamErr.fallbackReason
          : fallback.reason;
      activateFallback(
        reason,
        fallback.customReport,
        fallback.retryAfterSeconds,
      );
    },
  });

  useEffect(() => {
    setMessagesRef.current = setMessages;
  }, [setMessages]);

  useEffect(() => {
    latestMessagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    midStreamRetryCountRef.current = 0;
    const abortedIds = abortedMessageIdsRef.current;
    return () => {
      clearRetryTimer();
      requestTokenRef.current += 1;
      if (inFlightLockRef.current) {
        const currentMessages = latestMessagesRef.current;
        const lastMsg = currentMessages[currentMessages.length - 1];
        const lastUserMsg = [...currentMessages]
          .reverse()
          .find((m) => m.role === 'user');
        if (lastMsg?.id) abortedIds.add(lastMsg.id);
        if (lastUserMsg?.id) abortedIds.add(lastUserMsg.id);
        userAbortedRef.current = true;
        void stop();
      }
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      pendingFollowUpRef.current = null;
      activeRequestTokenRef.current = null;
      activeRequestSessionKeyRef.current = null;
    };
  }, [sessionKey, clearRetryTimer, clearWatchdogTimers, stop]);

  useEffect(() => {
    const abortedIds = abortedMessageIdsRef.current;
    return () => {
      clearRetryTimer();
      clearWatchdogTimers();
      abortedIds.clear();
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    };
  }, [clearRetryTimer, clearWatchdogTimers]);

  useEffect(() => {
    const handleAuthChanged = () => {
      let removed = false;
      for (const [key, session] of consultationSessions.entries()) {
        if (session.fallbackReason === 'auth_required') {
          consultationSessions.delete(key);
          removed = true;
        }
      }
      if (removed) {
        setSessionMap(Object.fromEntries(consultationSessions));
      }
    };
    window.addEventListener(AI_AUTH_CHANGE_EVENT, handleAuthChanged);
    return () => {
      window.removeEventListener(AI_AUTH_CHANGE_EVENT, handleAuthChanged);
    };
  }, []);

  const triggerTimeoutFallback = useCallback(() => {
    const ctx = latestContextRef.current;
    const token = activeRequestTokenRef.current;
    const reqKey = activeRequestSessionKeyRef.current;
    if (
      token === null ||
      token !== requestTokenRef.current ||
      !reqKey ||
      reqKey !== ctx.sessionKey
    ) {
      return;
    }

    const currentMessages = latestMessagesRef.current;
    const lastMsg = currentMessages[currentMessages.length - 1];
    const lastUserMsg = [...currentMessages]
      .reverse()
      .find((m) => m.role === 'user');
    if (lastMsg?.id) abortedMessageIdsRef.current.add(lastMsg.id);
    if (lastUserMsg?.id) abortedMessageIdsRef.current.add(lastUserMsg.id);

    requestTokenRef.current += 1;
    activeRequestTokenRef.current = null;
    activeRequestSessionKeyRef.current = null;
    void stop();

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
        interruptedNotice: null,
        updatedAt: Date.now(),
      });
      return;
    }

    const partialMessages = latestMessagesRef.current;
    const partialReportText = getPrimaryReportText(partialMessages).trim();
    if (hasSubstantialPartialText(partialReportText, false)) {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      persistSession({
        key: ctx.sessionKey,
        status: 'stopped',
        messages: partialMessages,
        fallbackReport: null,
        fallbackReason: null,
        retryAfterSeconds: null,
        followUpCount: countCompletedFollowUps(partialMessages),
        lastFailedFollowUp: null,
        interruptedNotice: AI_DIALOG_COPY[ctx.language].interruptedPartialNotice,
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
    onTimeout: triggerTimeoutFallback,
  });

  useEffect(() => {
    clearWatchdogRef.current = clearWatchdog;
  }, [clearWatchdog]);

  const handleStopGeneration = useCallback(() => {
    const currentMessages = latestMessagesRef.current;
    const lastMsg = currentMessages[currentMessages.length - 1];
    const lastUserMsg = [...currentMessages]
      .reverse()
      .find((m) => m.role === 'user');
    if (lastMsg?.id) abortedMessageIdsRef.current.add(lastMsg.id);
    if (lastUserMsg?.id) abortedMessageIdsRef.current.add(lastUserMsg.id);

    requestTokenRef.current += 1;
    activeRequestTokenRef.current = null;
    activeRequestSessionKeyRef.current = null;
    userAbortedRef.current = true;
    clearRetryTimer();
    clearWatchdogTimers();
    inFlightLockRef.current = false;

    const pendingFollowUp = pendingFollowUpRef.current;
    pendingFollowUpRef.current = null;
    const ctx = latestContextRef.current;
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
        interruptedNotice: null,
      });
    } else if (ctx.sessionKey) {
      persistSession({
        key: ctx.sessionKey,
        status: 'stopped',
        messages: currentMessages,
        fallbackReport: null,
        fallbackReason: null,
        retryAfterSeconds: null,
        followUpCount: countCompletedFollowUps(currentMessages),
        lastFailedFollowUp: null,
        interruptedNotice: null,
      });
    }

    void stop();
  }, [clearRetryTimer, clearWatchdogTimers, setMessages, persistSession, stop]);

  const handleClose = useCallback(() => {
    if (chatStatus === 'submitted' || chatStatus === 'streaming') {
      handleStopGeneration();
    }
    setAiModalOpen(false);
  }, [chatStatus, handleStopGeneration, setAiModalOpen]);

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
        const currentlyOpen = mockDebugOverride ?? hasAiDebugParam;
        setMockDebugOverride(!currentlyOpen);
        if (currentlyOpen) {
          setMockOutcome('success');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAiModalOpen, handleClose, aiServerMode, mockDebugOverride, hasAiDebugParam]);

  const runGenerateReport = useCallback(
    (isAutoRetry: boolean) => {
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

      clearRetryTimer();
      if (!isAutoRetry) {
        midStreamRetryCountRef.current = 0;
      }

      const reqToken = ++requestTokenRef.current;
      activeRequestTokenRef.current = reqToken;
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
        interruptedNotice: null,
        updatedAt: Date.now(),
      });

      const triggerText =
        language === 'vi'
          ? `Hãy tạo báo cáo tư vấn chiến lược thị trường dựa trên 6 lớp dữ liệu cho ${regionContext.name}.`
          : `Generate a 6-layer strategic market research consultation report for ${regionContext.name}.`;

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
            ...(comparisonSitesPayload
              ? { comparisonSites: comparisonSitesPayload }
              : {}),
          },
        },
      );
    },
    [
      chatStatus,
      activateFallback,
      clearRetryTimer,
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
      comparisonSitesPayload,
      sendMessage,
    ],
  );

  const handleGenerateReport = useCallback(() => {
    runGenerateReport(false);
  }, [runGenerateReport]);

  const runSubmitFollowUp = useCallback(
    (question: string, isAutoRetry: boolean) => {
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
          interruptedNotice: null,
          updatedAt: Date.now(),
        });
        return;
      }

      clearRetryTimer();
      if (!isAutoRetry) {
        midStreamRetryCountRef.current = 0;
      }

      const reqToken = ++requestTokenRef.current;
      activeRequestTokenRef.current = reqToken;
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
          interruptedNotice: null,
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
            ...(comparisonSitesPayload
              ? { comparisonSites: comparisonSitesPayload }
              : {}),
          },
        },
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
      clearRetryTimer,
      clearLastError,
      clearError,
      sendMessage,
      scenario,
      regionContext,
      siteEvaluationPayload,
      comparisonSitesPayload,
      activeSession?.lastFailedFollowUp,
    ],
  );

  const handleSubmitFollowUp = useCallback(
    (question: string) => {
      runSubmitFollowUp(question, false);
    },
    [runSubmitFollowUp],
  );

  useEffect(() => {
    runGenerateReportRef.current = runGenerateReport;
  }, [runGenerateReport]);

  useEffect(() => {
    runSubmitFollowUpRef.current = runSubmitFollowUp;
  }, [runSubmitFollowUp]);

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
      // ignore clipboard denial
    }
  }, []);

  const isMockDebugOpen =
    aiServerMode === 'mock' && (mockDebugOverride ?? hasAiDebugParam);

  return {
    copy,
    aiServerMode,
    isAiModalOpen,
    scenario,
    setScenario,
    regionContext,
    siteEvaluationContext,
    comparisonSitesPayload,
    activeSession,
    messages,
    isGenerating,
    isDatasetsLoading,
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
