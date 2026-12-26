'use client';

import React from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { ContextSummaryCard } from './ContextSummaryCard';
import { ScenarioSelector } from './ScenarioSelector';
import { FollowUpPanel } from './FollowUpPanel';
import { MockControlsPanel } from './MockControlsPanel';
import { ConsultationOutput } from './ConsultationOutput';
import {
  countCompletedFollowUps,
  getFollowUpMessages,
  getPrimaryReportText,
} from '@/lib/ai/consultationState';
import { useAiConsultation } from './useAiConsultation';

export function AiConsultantDialog() {
  const {
    copy,
    isAiModalOpen,
    scenario,
    setScenario,
    regionContext,
    siteEvaluationContext,
    comparisonSitesPayload,
    activeSession,
    messages,
    isGenerating,
    copiedReport,
    isMockDebugOpen,
    mockOutcome,
    setMockOutcome,
    hideMockDebug,
    handleClose,
    handleToggleSiteAttachment,
    handleGenerateReport,
    handleStopGeneration,
    handleSubmitFollowUp,
    handleRetryFailedFollowUp,
    handleCopyReport,
  } = useAiConsultation();

  if (!isAiModalOpen) return null;

  const isFallback = activeSession?.status === 'fallback';
  const fallbackReason = activeSession?.fallbackReason ?? null;
  const fallbackBannerText = fallbackReason
    ? copy.fallbackBanners[fallbackReason].replace(
        '{seconds}',
        String(activeSession?.retryAfterSeconds ?? 60),
      )
    : null;

  const primaryReportText = getPrimaryReportText(messages);
  const displayedReport = isFallback
    ? activeSession?.fallbackReport ?? ''
    : primaryReportText;
  const followUpMessagesCount = isFallback
    ? 0
    : getFollowUpMessages(messages).length;

  const showFollowUpSection =
    isFallback ||
    (Boolean(primaryReportText) &&
      (activeSession?.status === 'completed' ||
        activeSession?.status === 'stopped' ||
        followUpMessagesCount > 0));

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
                {copy.title}
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                {copy.subtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label={copy.close}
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
              onHide={hideMockDebug}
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
            comparisonSites={comparisonSitesPayload}
            onToggleSiteAttachment={handleToggleSiteAttachment}
            disableSiteToggle={isGenerating}
          />

          {isFallback && fallbackBannerText && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/80 dark:border-amber-700/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2 flex-1 min-w-[200px]">
                <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>{fallbackBannerText}</span>
              </div>
              <button
                type="button"
                onClick={handleGenerateReport}
                disabled={isGenerating}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-xs cursor-pointer transition-colors shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{copy.retryLiveAi}</span>
              </button>
            </div>
          )}

          {activeSession?.status === 'stopped' && !isGenerating && (
            <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 px-3.5 py-2 text-xs text-zinc-600 dark:text-zinc-300">
              {copy.stoppedNotice}
            </div>
          )}

          <ConsultationOutput
            messages={messages}
            displayedReport={displayedReport}
            isFallback={isFallback}
            isGenerating={isGenerating}
            copiedReport={copiedReport}
            onCopyReport={(text) => void handleCopyReport(text)}
          />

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
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 cursor-pointer transition-colors"
          >
            {copy.close}
          </button>

          {isGenerating ? (
            <button
              type="button"
              onClick={handleStopGeneration}
              className="px-4 py-2 bg-rose-600 hover:bg-rose-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 shadow-sm cursor-pointer transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>{copy.stopGeneration}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleGenerateReport}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-semibold flex items-center gap-2 shadow-md shadow-indigo-500/20 cursor-pointer transition-all"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {displayedReport
                  ? copy.regenerateAnalysis
                  : copy.requestAnalysis}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
