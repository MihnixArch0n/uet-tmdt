import type { TextStreamPart, ToolSet } from 'ai';
import {
  buildFallbackReport,
  buildSiteComparisonMarkdown,
} from '@/lib/ai/fallback';
import {
  formatMetricOrMissing,
  getScenarioLabel,
} from '@/lib/ai/format';
import { extractMessageText } from '@/lib/ai/schema';
import type { Language } from '@/lib/i18n/translations';
import { getCompanyIndustryLabel } from '@/lib/i18n/categoryTranslations';
import type {
  AiServerMode,
  AnalyzeMode,
  BusinessScenario,
  ConsultantMessageMetadata,
  ConsultantUIMessage,
  ConsultationRegionContext,
  SiteComparisonPayload,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import { ALL_COMPANY_INDUSTRIES } from '@/types/market';

const DEFAULT_CHUNK_DELAY_MS = 35;

/**
 * Resolves server AI execution mode from AI_MODE env variable.
 * Defaults to 'mock' for any missing or non-'live' value to prevent unintended token spend.
 */
export function resolveAiMode(rawEnv?: string): AiServerMode {
  return rawEnv?.trim().toLowerCase() === 'live' ? 'live' : 'mock';
}

export function buildMockMetadata(
  outcome: 'success' | 'model_failover',
): ConsultantMessageMetadata {
  if (outcome === 'model_failover') {
    return {
      modelId: 'mock-ai-lite',
      modelLabel: 'Mock AI Lite',
      isFallback: true,
      fallbackFrom: 'Mock AI Pro',
      attemptIndex: 1,
    };
  }

  return {
    modelId: 'mock-ai',
    modelLabel: 'Mock AI',
    isFallback: false,
    attemptIndex: 0,
  };
}

export function buildMockReasoning(params: {
  mode: AnalyzeMode;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
}): string {
  const {
    mode,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites,
  } = params;
  const label = getScenarioLabel(scenario, language, 'short');
  const pop = formatMetricOrMissing(regionContext.demographics.population, language);

  if (language === 'vi') {
    const siteNote = comparisonSites
      ? `So sánh Vị trí A (${comparisonSites.siteA.suitabilityScore}/100${comparisonSites.siteA.resolvedAddress ? `, ${comparisonSites.siteA.resolvedAddress}` : ''}) vs Vị trí B (${comparisonSites.siteB.suitabilityScore}/100${comparisonSites.siteB.resolvedAddress ? `, ${comparisonSites.siteB.resolvedAddress}` : ''}).`
      : siteEvaluation
      ? `Đối chiếu điểm 3 vòng ${siteEvaluation.radiusKm}km (${siteEvaluation.suitabilityScore}/100, ${siteEvaluation.companyCount} DN, ${siteEvaluation.roadLengthKm.toFixed(1)} km đường${siteEvaluation.resolvedAddress ? `, ${siteEvaluation.resolvedAddress}` : ''}).`
      : 'Chưa đính kèm ghim đánh giá vị trí 3 vòng đồng tâm.';

    return [
      `1. Phạm vi: ${regionContext.name} (${regionContext.code}, cấp ${regionContext.level}) | Kịch bản: ${label}.`,
      `2. Tổng hợp 6 lớp: Dân số ${pop}, ${regionContext.roadSummary.totalLengthKm.toFixed(1)} km đường, ${regionContext.poiSummary.totalPois} POI, ${regionContext.companySummary.totalCompanies} doanh nghiệp.`,
      `3. ${siteNote}`,
      `4. ${mode === 'report' ? 'Xây dựng báo cáo chiến lược 5 phần.' : 'Trả lời câu hỏi nối tiếp dựa trên ngữ cảnh đã khóa.'}`,
    ].join('\n');
  }

  const siteNote = comparisonSites
    ? `Comparing Site A (${comparisonSites.siteA.suitabilityScore}/100${comparisonSites.siteA.resolvedAddress ? `, ${comparisonSites.siteA.resolvedAddress}` : ''}) vs Site B (${comparisonSites.siteB.suitabilityScore}/100${comparisonSites.siteB.resolvedAddress ? `, ${comparisonSites.siteB.resolvedAddress}` : ''}).`
    : siteEvaluation
    ? `Cross-checking ${siteEvaluation.radiusKm}km 3-ring score (${siteEvaluation.suitabilityScore}/100, ${siteEvaluation.companyCount} firms, ${siteEvaluation.roadLengthKm.toFixed(1)} km roads${siteEvaluation.resolvedAddress ? `, ${siteEvaluation.resolvedAddress}` : ''}).`
    : 'No 3-ring site evaluation pin attached.';

  return [
    `1. Scope: ${regionContext.name} (${regionContext.code}, ${regionContext.level}) | Scenario: ${label}.`,
    `2. 6-layer summary: Pop ${pop}, ${regionContext.roadSummary.totalLengthKm.toFixed(1)} km roads, ${regionContext.poiSummary.totalPois} POIs, ${regionContext.companySummary.totalCompanies} companies.`,
    `3. ${siteNote}`,
    `4. ${mode === 'report' ? 'Structuring 5-section strategic report.' : 'Answering follow-up grounded in locked context.'}`,
  ].join('\n');
}

export function buildMockReportText(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
}): string {
  const { language, regionContext } = params;
  const baseReport = buildFallbackReport(params);

  const mockAngle =
    language === 'vi'
      ? `\n\n> **Ghi chú mô phỏng (Mock AI)**: Báo cáo được tạo cục bộ từ 6 lớp dữ liệu của **${regionContext.name}** để kiểm thử trải nghiệm mà không tiêu tốn token Gemini.`
      : `\n\n> **Simulation Note (Mock AI)**: Generated locally from **${regionContext.name}**'s 6-layer GIS data without consuming Gemini tokens.`;

  return `${baseReport}${mockAngle}`;
}

export function buildMockFollowUpText(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
  messages: ConsultantUIMessage[];
}): string {
  const {
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites,
    messages,
  } = params;
  const latestUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const question = latestUserMsg ? extractMessageText(latestUserMsg).trim() : '';

  const label = getScenarioLabel(scenario, language, 'short');
  const pop = formatMetricOrMissing(regionContext.demographics.population, language);
  const income = formatMetricOrMissing(regionContext.demographics.avgMonthlyIncome, language, ' VND');
  const topInd = [...ALL_COMPANY_INDUSTRIES]
    .map((ind) => ({ ind, count: regionContext.companySummary.byIndustry[ind] ?? 0 }))
    .sort((a, b) => b.count - a.count)[0];
  const topIndText = topInd
    ? `${getCompanyIndustryLabel(topInd.ind, language)} (${topInd.count})`
    : '-';

  const addressNote = siteEvaluation?.resolvedAddress
    ? ` — ${siteEvaluation.resolvedAddress}`
    : '';

  if (language === 'vi') {
    const siteLine = siteEvaluation
      ? `- **Tham chiếu vị trí (${siteEvaluation.radiusKm}km${addressNote})**: Điểm **${siteEvaluation.suitabilityScore}/100**, dân số tiếp cận **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, **${siteEvaluation.companyCount}** doanh nghiệp, **${siteEvaluation.roadLengthKm.toFixed(1)} km** đường, **${siteEvaluation.logisticsHubCount}** logistics, **${siteEvaluation.competitorCount}** bán lẻ.`
      : `- **Tham chiếu vị trí**: Chưa đính kèm ghim đánh giá.`;

    const compareSection = comparisonSites
      ? `\n\n${buildSiteComparisonMarkdown(comparisonSites, 'vi')}`
      : '';

    return [
      `Dựa trên 6 lớp dữ liệu của **${regionContext.name}** cho kịch bản **${label}**${question ? ` (*"${question}"*)` : ''}:`,
      ``,
      `- **Nhân khẩu & Thu nhập**: Dân số **${pop}**, thu nhập TB **${income}**.`,
      `- **Doanh nghiệp & POI**: **${regionContext.companySummary.totalCompanies}** DN (dẫn đầu: **${topIndText}**); **${regionContext.poiSummary.totalPois}** POI (${regionContext.poiSummary.logisticsCount} logistics, ${regionContext.poiSummary.retailCount} bán lẻ).`,
      `- **Hạ tầng đường**: **${regionContext.roadSummary.totalLengthKm.toFixed(1)} km** (${regionContext.roadSummary.totalSegments} đoạn, gồm ${regionContext.roadSummary.byClass.arterial ?? 0} trục chính).`,
      siteLine,
      `- **Khuyến nghị Mock AI**: Ưu tiên thử nghiệm quy mô tinh gọn quanh tuyến trục chính có mật độ doanh nghiệp và hộ dân cao, kết hợp khảo sát thực địa chi phí mặt bằng & lưu lượng thực tế.`,
    ].join('\n') + compareSection;
  }

  const siteLine = siteEvaluation
    ? `- **Site Reference (${siteEvaluation.radiusKm}km${addressNote})**: Score **${siteEvaluation.suitabilityScore}/100**, reachable pop **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, **${siteEvaluation.companyCount}** firms, **${siteEvaluation.roadLengthKm.toFixed(1)} km** roads, **${siteEvaluation.logisticsHubCount}** logistics, **${siteEvaluation.competitorCount}** retail.`
    : `- **Site Reference**: No candidate pin attached.`;

  const compareSection = comparisonSites
    ? `\n\n${buildSiteComparisonMarkdown(comparisonSites, 'en')}`
    : '';

  return [
    `Based on **${regionContext.name}**'s 6-layer data for **${label}**${question ? ` (*"${question}"*)` : ''}:`,
    ``,
    `- **Demographics & Income**: Population **${pop}**, avg income **${income}**.`,
    `- **Companies & POIs**: **${regionContext.companySummary.totalCompanies}** firms (leading: **${topIndText}**); **${regionContext.poiSummary.totalPois}** POIs (${regionContext.poiSummary.logisticsCount} logistics, ${regionContext.poiSummary.retailCount} retail).`,
    `- **Road Network**: **${regionContext.roadSummary.totalLengthKm.toFixed(1)} km** (${regionContext.roadSummary.totalSegments} segments, ${regionContext.roadSummary.byClass.arterial ?? 0} arterial).`,
    siteLine,
    `- **Mock AI Recommendation**: Pilot a lean footprint along high-density arterial corridors and validate local lease economics and traffic flow before full expansion.`,
  ].join('\n') + compareSection;
}

function splitIntoChunks(text: string, targetChunkCount: number): string[] {
  if (!text) return [];
  const step = Math.max(8, Math.ceil(text.length / Math.max(1, targetChunkCount)));
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += step) {
    chunks.push(text.slice(i, i + step));
  }
  return chunks;
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<boolean> {
  if (ms <= 0) return Promise.resolve(!signal?.aborted);
  if (signal?.aborted) return Promise.resolve(false);
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve(true);
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function createMockConsultantStream(params: {
  mode: AnalyzeMode;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
  messages: ConsultantUIMessage[];
  abortSignal?: AbortSignal;
  chunkDelayMs?: number;
}): ReadableStream<TextStreamPart<ToolSet>> {
  const {
    mode,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites,
    messages,
    abortSignal,
    chunkDelayMs = DEFAULT_CHUNK_DELAY_MS,
  } = params;

  const reasoningText = buildMockReasoning({
    mode,
    language,
    scenario,
    regionContext,
    siteEvaluation,
    comparisonSites,
  });

  const bodyText =
    mode === 'report'
      ? buildMockReportText({
          language,
          scenario,
          regionContext,
          siteEvaluation,
          comparisonSites,
        })
      : buildMockFollowUpText({
          language,
          scenario,
          regionContext,
          siteEvaluation,
          comparisonSites,
          messages,
        });

  const reasoningChunks = splitIntoChunks(reasoningText, 6);
  const textChunks = splitIntoChunks(bodyText, 24);

  return new ReadableStream<TextStreamPart<ToolSet>>({
    async start(controller) {
      let closed = false;
      const safeEnqueue = (part: TextStreamPart<ToolSet>) => {
        if (closed || abortSignal?.aborted) return false;
        try {
          controller.enqueue(part);
          return true;
        } catch {
          closed = true;
          return false;
        }
      };

      const safeClose = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      if (!safeEnqueue({ type: 'start' })) {
        safeClose();
        return;
      }
      if (!safeEnqueue({ type: 'start-step', request: {}, warnings: [] })) {
        safeClose();
        return;
      }

      if (reasoningChunks.length > 0) {
        if (!safeEnqueue({ type: 'reasoning-start', id: 'mock-reasoning-1' })) {
          safeClose();
          return;
        }
        for (const chunk of reasoningChunks) {
          const ok = await sleepWithAbort(chunkDelayMs, abortSignal);
          if (!ok || closed) {
            safeClose();
            return;
          }
          if (!safeEnqueue({ type: 'reasoning-delta', id: 'mock-reasoning-1', text: chunk })) {
            safeClose();
            return;
          }
        }
        if (!safeEnqueue({ type: 'reasoning-end', id: 'mock-reasoning-1' })) {
          safeClose();
          return;
        }
      }

      if (!safeEnqueue({ type: 'text-start', id: 'mock-text-1' })) {
        safeClose();
        return;
      }

      for (const chunk of textChunks) {
        const ok = await sleepWithAbort(chunkDelayMs, abortSignal);
        if (!ok || closed) {
          safeClose();
          return;
        }
        if (!safeEnqueue({ type: 'text-delta', id: 'mock-text-1', text: chunk })) {
          safeClose();
          return;
        }
      }

      if (!safeEnqueue({ type: 'text-end', id: 'mock-text-1' })) {
        safeClose();
        return;
      }

      safeEnqueue({
        type: 'finish',
        finishReason: 'stop',
        rawFinishReason: 'STOP',
        totalUsage: {
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          inputTokenDetails: {
            noCacheTokens: 0,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          outputTokenDetails: {
            textTokens: 0,
            reasoningTokens: 0,
          },
        },
      });

      safeClose();
    },
    cancel() {
      // handled via abortSignal
    },
  });
}

export function createStalledMockStream(
  abortSignal?: AbortSignal,
  maxHoldMs = 5_000,
): ReadableStream<TextStreamPart<ToolSet>> {
  let timer: ReturnType<typeof setTimeout> | null = null;

  return new ReadableStream<TextStreamPart<ToolSet>>({
    start(controller) {
      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        abortSignal?.removeEventListener('abort', onAbort);
        try {
          controller.close();
        } catch {
          // ignore
        }
      };

      const onAbort = () => cleanup();

      if (abortSignal?.aborted) {
        cleanup();
        return;
      }

      abortSignal?.addEventListener('abort', onAbort, { once: true });
      timer = setTimeout(cleanup, maxHoldMs);
    },
    cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
  });
}
