'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { Streamdown } from 'streamdown';
import {
  AlertTriangle,
  Bot,
  Loader2,
  RefreshCw,
  Sparkles,
  Square,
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
import { extractMessageText } from '@/lib/ai/schema';
import {
  isSitePointWithinRegion,
  loadCachedBoundaryGeoJson,
} from '@/lib/ai/siteAttachment';
import { ContextSummaryCard } from './ContextSummaryCard';
import { ScenarioSelector } from './ScenarioSelector';
import type {
  BusinessScenario,
  ConsultationSession,
  ConsultationStatus,
  FallbackReason,
  SessionKey,
  SiteEvaluationContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type { DemographicMetric, EcommerceMetric } from '@/types/market';

const INACTIVITY_TIMEOUT_MS = 10_000;
const HARD_CAP_TIMEOUT_MS = 30_000;

interface ParsedApiErrorPayload {
  status: number;
  code?: string;
  message?: string;
  retryAfterSeconds?: number;
  fallbackReport?: string;
}

// Temporary consultation sessions stored in browser memory; cleared on page reload (FR-011).
const consultationSessions = new Map<SessionKey, ConsultationSession>();
let lastApiError: ParsedApiErrorPayload | null = null;

const analyzeTransport = new DefaultChatTransport({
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

function getPrimaryReportText(messages: UIMessage[]): string {
  const firstAssistant = messages.find((m) => m.role === 'assistant');
  if (!firstAssistant) return '';
  return extractMessageText(firstAssistant);
}

function hasActiveReasoningPart(messages: UIMessage[]): boolean {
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

  const inFlightLockRef = useRef(false);
  const inactivityTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardCapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

    return () => {
      cancelled = true;
    };
  }, [isAiModalOpen, selectedRegion, lastSiteAnalysis]);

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

  const persistSession = useCallback((session: ConsultationSession) => {
    consultationSessions.set(session.key, session);
    setSessionMap((prev) => ({
      ...prev,
      [session.key]: session,
    }));
  }, []);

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
  } = useChat({
    id: sessionKey,
    messages: activeSession?.messages ?? [],
    transport: analyzeTransport,
    onFinish: ({ messages: finishedMessages, isAbort }) => {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      const ctx = latestContextRef.current;
      const finalStatus: ConsultationStatus = isAbort ? 'stopped' : 'completed';

      persistSession({
        key: ctx.sessionKey,
        status: finalStatus,
        messages: finishedMessages,
        fallbackReport: null,
        fallbackReason: null,
        retryAfterSeconds: null,
        followUpCount: 0,
        lastFailedFollowUp: null,
        updatedAt: Date.now(),
      });
    },
    onError: () => {
      clearWatchdogTimers();
      inFlightLockRef.current = false;
      const apiErr = lastApiError;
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
    };
  }, [sessionKey, clearWatchdogTimers]);

  // Dual-timer watchdog (10s inactivity reset on stream activity + 30s hard cap)
  const triggerTimeoutFallback = useCallback(() => {
    void stop();
    activateFallback('timeout', null, null);
  }, [stop, activateFallback]);

  useEffect(() => {
    const isGenerating =
      chatStatus === 'submitted' || chatStatus === 'streaming';
    if (!isGenerating) {
      clearWatchdogTimers();
      return;
    }

    if (inactivityTimerRef.current) {
      clearTimeout(inactivityTimerRef.current);
    }
    inactivityTimerRef.current = setTimeout(() => {
      triggerTimeoutFallback();
    }, INACTIVITY_TIMEOUT_MS);

    if (!hardCapTimerRef.current) {
      hardCapTimerRef.current = setTimeout(() => {
        triggerTimeoutFallback();
      }, HARD_CAP_TIMEOUT_MS);
    }
  }, [chatStatus, messages, clearWatchdogTimers, triggerTimeoutFallback]);

  const handleClose = useCallback(() => {
    if (chatStatus === 'submitted' || chatStatus === 'streaming') {
      void stop();
      clearWatchdogTimers();
      inFlightLockRef.current = false;
    }
    setAiModalOpen(false);
  }, [chatStatus, stop, clearWatchdogTimers, setAiModalOpen]);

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
    language,
    regionContext,
    scenario,
    siteEvaluationPayload,
    sendMessage,
  ]);

  if (!isAiModalOpen) return null;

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

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consultant-dialog-title"
      className="fixed inset-0 bg-black/55 backdrop-blur-sm z-50 flex items-center justify-center p-2 sm:p-4"
    >
      <div className="bg-white dark:bg-zinc-900 rounded-2xl shadow-2xl border border-zinc-200 dark:border-zinc-800 max-w-3xl w-full max-h-[92dvh] flex flex-col overflow-hidden transition-colors">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 shrink-0">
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
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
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

          {/* Report Output Area */}
          {displayedReport || isGenerating ? (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
                <div className="flex items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>{t.aiDialog.strategicReport}</span>
                </div>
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
              </div>

              {displayedReport ? (
                <div className="text-xs sm:text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 space-y-2 [&_h2]:text-sm [&_h2]:sm:text-base [&_h2]:font-bold [&_h2]:text-zinc-900 [&_h2]:dark:text-zinc-100 [&_h2]:mt-3 [&_h2]:mb-1.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_strong]:font-semibold">
                  <Streamdown
                    isAnimating={isGenerating}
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
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900 shrink-0">
          <button
            onClick={handleClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            {t.aiDialog.close}
          </button>

          {isGenerating ? (
            <button
              onClick={() => {
                void stop();
                clearWatchdogTimers();
                inFlightLockRef.current = false;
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
