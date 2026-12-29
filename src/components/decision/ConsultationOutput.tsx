'use client';

import React, { useState, type ComponentProps } from 'react';
import { defaultRehypePlugins, Streamdown } from 'streamdown';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  ShieldAlert,
  User,
} from 'lucide-react';
import { useTranslation } from '@/lib/i18n/useTranslation';
import { AI_DIALOG_COPY } from '@/lib/ai/copy';
import {
  getFollowUpMessages,
  getPrimaryReportMessage,
  getReasoningText,
  hasActiveReasoningPart,
} from '@/lib/ai/consultationState';
import { extractMessageText } from '@/lib/ai/schema';
import type {
  ConsultantMessageMetadata,
  ConsultantUIMessage,
} from '@/types/ai-consultant';

const hardenEntry = defaultRehypePlugins.harden;
const hardenPluginFn = Array.isArray(hardenEntry) ? hardenEntry[0] : hardenEntry;

const SAFE_STREAMDOWN_REHYPE_PLUGINS = [
  defaultRehypePlugins.sanitize,
  defaultRehypePlugins.undoubleClobberPrefix,
  hardenPluginFn
    ? ([
        hardenPluginFn,
        {
          allowedProtocols: ['https', 'http', 'mailto'],
          allowedLinkPrefixes: ['*'],
          allowedImagePrefixes: [],
          allowDataImages: false,
        },
      ] as const)
    : undefined,
].filter(Boolean) as ComponentProps<typeof Streamdown>['rehypePlugins'];

const MARKDOWN_PROSE_CLASS =
  'text-xs sm:text-sm leading-relaxed text-zinc-800 dark:text-zinc-200 space-y-2 [&_h2]:text-sm [&_h2]:sm:text-base [&_h2]:font-bold [&_h2]:text-zinc-900 dark:[&_h2]:text-zinc-100 [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h3]:text-xs [&_h3]:sm:text-sm [&_h3]:font-semibold [&_h3]:text-zinc-900 dark:[&_h3]:text-zinc-100 [&_h3]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:space-y-1 [&_p]:my-1 [&_strong]:font-semibold';

function ModelBadge({ metadata }: { metadata?: ConsultantMessageMetadata }) {
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];
  if (!metadata) return null;

  const isGuardrail =
    metadata.isGuardrail === true || metadata.modelId === 'atlasiq-guardrail';

  if (isGuardrail) {
    return (
      <span
        title={copy.guardrailBadgeTooltip}
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 border-sky-300/80 dark:border-sky-700/70"
      >
        <ShieldAlert className="w-3 h-3 shrink-0" />
        <span>{copy.guardrailBadgeLabel}</span>
      </span>
    );
  }

  if (!metadata.modelLabel) return null;

  if (metadata.isFallback) {
    const tooltip = metadata.fallbackFrom
      ? copy.fallbackModelTooltip.replace('{primary}', metadata.fallbackFrom)
      : undefined;
    return (
      <span
        title={tooltip}
        className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-300/80 dark:border-amber-700/70"
      >
        {metadata.modelLabel} · {copy.fallbackModelTag}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium border bg-indigo-50/90 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border-indigo-200/80 dark:border-indigo-800/70">
      {metadata.modelLabel}
    </span>
  );
}

function ReasoningDisclosure({
  messageId,
  reasoning,
  expanded,
  onToggle,
  compact = false,
}: {
  messageId: string;
  reasoning: string;
  expanded: boolean;
  onToggle: (id: string) => void;
  compact?: boolean;
}) {
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];
  if (!reasoning) return null;

  return (
    <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => onToggle(messageId)}
        className={`inline-flex items-center gap-1 hover:text-zinc-700 dark:hover:text-zinc-200 cursor-pointer ${
          compact ? '' : 'font-medium'
        }`}
      >
        {expanded ? (
          <ChevronDown className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        ) : (
          <ChevronRight className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
        )}
        <span>{copy.reasoningStatus}</span>
      </button>
      {expanded && (
        <p
          className={`border-l-2 border-zinc-300 dark:border-zinc-700 whitespace-pre-line ${
            compact ? 'mt-1 pl-3' : 'mt-1.5 pl-4 leading-relaxed'
          }`}
        >
          {reasoning}
        </p>
      )}
    </div>
  );
}

interface ConsultationOutputProps {
  messages: ConsultantUIMessage[];
  displayedReport: string;
  isFallback: boolean;
  isGenerating: boolean;
  copiedReport: boolean;
  onCopyReport: (text: string) => void;
}

export function ConsultationOutput({
  messages,
  displayedReport,
  isFallback,
  isGenerating,
  copiedReport,
  onCopyReport,
}: ConsultationOutputProps) {
  const { language } = useTranslation();
  const copy = AI_DIALOG_COPY[language];
  const [expandedReasoningIds, setExpandedReasoningIds] = useState<
    Record<string, boolean>
  >({});

  const toggleReasoning = (id: string) => {
    setExpandedReasoningIds((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const showReasoningStatus = isGenerating && hasActiveReasoningPart(messages);
  const followUpMessages = isFallback ? [] : getFollowUpMessages(messages);
  const primaryAssistantMessage = !isFallback
    ? getPrimaryReportMessage(messages)
    : undefined;
  const primaryReasoning = primaryAssistantMessage
    ? getReasoningText(primaryAssistantMessage)
    : '';

  return (
    <>
      {displayedReport || isGenerating ? (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 pb-2 border-b border-zinc-200/80 dark:border-zinc-800">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-indigo-600 dark:text-indigo-400 min-w-0">
              <Bot className="w-4 h-4 shrink-0" />
              <span>{copy.strategicReport}</span>
              {!isFallback && (
                <ModelBadge metadata={primaryAssistantMessage?.metadata} />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 max-w-full">
              {isGenerating && (
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    {showReasoningStatus ? copy.reasoningStatus : copy.analyzing}
                  </span>
                </span>
              )}

              {displayedReport && (
                <button
                  type="button"
                  onClick={() => onCopyReport(displayedReport)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer transition-colors shrink-0"
                >
                  {copiedReport ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {copy.copiedReport}
                      </span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copy.copyReport}</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {primaryAssistantMessage && (
            <ReasoningDisclosure
              messageId={primaryAssistantMessage.id}
              reasoning={primaryReasoning}
              expanded={Boolean(expandedReasoningIds[primaryAssistantMessage.id])}
              onToggle={toggleReasoning}
            />
          )}

          {displayedReport ? (
            <div className={MARKDOWN_PROSE_CLASS}>
              <Streamdown
                isAnimating={isGenerating && followUpMessages.length === 0}
                skipHtml
                rehypePlugins={SAFE_STREAMDOWN_REHYPE_PLUGINS}
                linkSafety={{ enabled: true }}
              >
                {displayedReport}
              </Streamdown>
            </div>
          ) : (
            <div className="flex items-center gap-2 py-4 text-xs text-zinc-500 dark:text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
              <span>{copy.analyzing}</span>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
          {copy.readyPrompt}
        </div>
      )}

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
                    <span>{copy.title}</span>
                    <ModelBadge metadata={msg.metadata} />
                  </div>

                  <ReasoningDisclosure
                    messageId={msg.id}
                    reasoning={reasoning}
                    expanded={Boolean(expandedReasoningIds[msg.id])}
                    onToggle={toggleReasoning}
                    compact
                  />

                  {text ? (
                    <div className={MARKDOWN_PROSE_CLASS}>
                      <Streamdown
                        isAnimating={isGenerating && isLastMessage}
                        skipHtml
                        rehypePlugins={SAFE_STREAMDOWN_REHYPE_PLUGINS}
                        linkSafety={{ enabled: true }}
                      >
                        {text}
                      </Streamdown>
                    </div>
                  ) : isGenerating && isLastMessage ? (
                    <div className="flex items-center gap-2 py-1 text-xs text-zinc-500 dark:text-zinc-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-500" />
                      <span>{copy.analyzing}</span>
                    </div>
                  ) : (
                    <p className="py-1 text-xs text-zinc-400 dark:text-zinc-500 italic">
                      {copy.emptyFollowUpNotice}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
