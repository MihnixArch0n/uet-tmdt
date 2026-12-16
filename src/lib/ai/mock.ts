import type { TextStreamPart, ToolSet } from 'ai';
import { buildFallbackReport } from '@/lib/ai/fallback';
import {
  formatMetricOrMissing,
  getScenarioLabel,
  noDataLabel,
} from '@/lib/ai/format';
import { extractMessageText } from '@/lib/ai/schema';
import type { Language } from '@/lib/i18n/translations';
import { translateCategoryName } from '@/lib/i18n/categoryTranslations';
import type {
  AiServerMode,
  AnalyzeMode,
  BusinessScenario,
  ConsultantMessageMetadata,
  ConsultantUIMessage,
  ConsultationRegionContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';

const DEFAULT_CHUNK_DELAY_MS = 35;

/**
 * Resolves server AI execution mode from AI_MODE env variable.
 * Defaults to 'mock' for any missing or non-'live' value to prevent unintended token spend.
 */
export function resolveAiMode(rawEnv?: string): AiServerMode {
  return rawEnv?.trim().toLowerCase() === 'live' ? 'live' : 'mock';
}

/**
 * Builds message metadata matching the real Gemini model badge format.
 */
export function buildMockMetadata(
  outcome: 'success' | 'model_failover'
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

const noData = noDataLabel;
const fmtMetric = formatMetricOrMissing;
const scenarioLabel = (scenario: BusinessScenario, language: Language) =>
  getScenarioLabel(scenario, language, 'short');

/**
 * Generates concise, localized reasoning steps grounded in the active 4-layer region context.
 */
export function buildMockReasoning(params: {
  mode: AnalyzeMode;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
}): string {
  const { mode, language, scenario, regionContext, siteEvaluation } = params;
  const label = scenarioLabel(scenario, language);
  const ebi =
    regionContext.ecommerce.ebiScore !== null
      ? `${regionContext.ecommerce.ebiScore}/100${
          typeof regionContext.ecommerce.ebiRank === 'number'
            ? ` (#${regionContext.ecommerce.ebiRank}/34)`
            : ''
        }`
      : noData(language);
  const pop = fmtMetric(regionContext.demographics.population, language);

  if (language === 'vi') {
    const modeNote =
      mode === 'report'
        ? 'Tổng hợp báo cáo chiến lược 5 phần theo khung Nhu cầu – Mong muốn – Sức cầu – Hành vi.'
        : 'Phân tích câu hỏi nối tiếp dựa trên ngữ cảnh khu vực đã khóa.';
    const siteNote = siteEvaluation
      ? `Đối chiếu điểm vòng đồng tâm ${siteEvaluation.radiusKm}km (điểm ${siteEvaluation.suitabilityScore}/100${siteEvaluation.isExclusionTriggered ? ', kích hoạt ngưỡng loại trừ' : ''}).`
      : 'Chưa đính kèm điểm đánh giá vị trí vòng đồng tâm.';

    return [
      `1. Khu vực mục tiêu: ${regionContext.name} (${regionContext.code}, cấp ${regionContext.level}) | Kịch bản: ${label}.`,
      `2. Tín hiệu cốt lõi: Dân số ${pop}, chỉ số EBI ${ebi}, logistics ${fmtMetric(regionContext.poiSummary.logisticsCount, language)}, bán lẻ ${fmtMetric(regionContext.poiSummary.retailCount, language)}.`,
      `3. ${siteNote}`,
      `4. ${modeNote}`,
    ].join('\n');
  }

  const modeNote =
    mode === 'report'
      ? 'Structuring a 5-section strategic report under the Needs – Wants – Demand – Behavior framework.'
      : 'Answering follow-up question strictly grounded in the locked regional context.';
  const siteNote = siteEvaluation
    ? `Cross-checking ${siteEvaluation.radiusKm}km concentric-ring evaluation (score ${siteEvaluation.suitabilityScore}/100${siteEvaluation.isExclusionTriggered ? ', exclusion triggered' : ''}).`
    : 'No concentric-ring site evaluation point attached.';

  return [
    `1. Target region: ${regionContext.name} (${regionContext.code}, tier ${regionContext.level}) | Scenario: ${label}.`,
    `2. Core signals: Population ${pop}, EBI ${ebi}, logistics POIs ${fmtMetric(regionContext.poiSummary.logisticsCount, language)}, retail POIs ${fmtMetric(regionContext.poiSummary.retailCount, language)}.`,
    `3. ${siteNote}`,
    `4. ${modeNote}`,
  ].join('\n');
}

/**
 * Generates a 5-section strategic Markdown report grounded in real regional metrics with strict null-safety.
 */
export function buildMockReportText(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
}): string {
  const { language, regionContext } = params;
  const baseReport = buildFallbackReport(params);
  const topCat = regionContext.ecommerce.topCategories?.[0]?.category
    ? translateCategoryName(regionContext.ecommerce.topCategories[0].category, language)
    : undefined;

  const mockAngle =
    language === 'vi'
      ? `\n\n> **Ghi chú mô phỏng (Mock AI)**: Phản hồi này được tạo cục bộ từ dữ liệu thực của **${regionContext.name}** để kiểm thử giao diện & luồng tư vấn mà không tiêu tốn token Gemini${topCat ? ` (ngành hàng dẫn đầu đang ghi nhận: **${topCat}**)` : ''}.`
      : `\n\n> **Simulation Note (Mock AI)**: Generated locally from live **${regionContext.name}** spatial metrics so you can test the consultant UX without consuming Gemini tokens${topCat ? ` (leading tracked category: **${topCat}**)` : ''}.`;

  return `${baseReport}${mockAngle}`;
}

/**
 * Generates a contextual follow-up response referencing the latest user question and active GIS metrics.
 */
export function buildMockFollowUpText(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  messages: ConsultantUIMessage[];
}): string {
  const { language, scenario, regionContext, siteEvaluation, messages } = params;
  const latestUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const question = latestUserMsg ? extractMessageText(latestUserMsg).trim() : '';

  const label = scenarioLabel(scenario, language);
  const pop = fmtMetric(regionContext.demographics.population, language);
  const genZ = fmtMetric(
    regionContext.demographics.ageGroups?.genZ ?? null,
    language,
    '%'
  );
  const ebi =
    regionContext.ecommerce.ebiScore !== null
      ? `${regionContext.ecommerce.ebiScore}/100${
          typeof regionContext.ecommerce.ebiRank === 'number'
            ? ` (#${regionContext.ecommerce.ebiRank}/34)`
            : ''
        }`
      : noData(language);
  const retailSales = fmtMetric(
    regionContext.ecommerce.totalRetailSales ?? null,
    language,
    language === 'vi' ? ' tỷ VND' : ' B VND'
  );
  const income = fmtMetric(
    regionContext.ecommerce.avgMonthlyIncome,
    language,
    ' VND'
  );
  const aov = fmtMetric(regionContext.ecommerce.avgOrderValue, language, ' VND');
  const logistics = fmtMetric(regionContext.poiSummary.logisticsCount, language);
  const retail = fmtMetric(regionContext.poiSummary.retailCount, language);
  const topCategory = regionContext.ecommerce.topCategories?.[0]
    ? `${translateCategoryName(regionContext.ecommerce.topCategories[0].category, language)} (${regionContext.ecommerce.topCategories[0].marketShare}%)`
    : noData(language);

  if (language === 'vi') {
    const siteLine = siteEvaluation
      ? `- **Tham chiếu vị trí (${siteEvaluation.radiusKm}km)**: Điểm phù hợp **${siteEvaluation.suitabilityScore}/100**, dân số tiếp cận **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, ${siteEvaluation.logisticsHubCount} điểm logistics và ${siteEvaluation.competitorCount} đối thủ.${siteEvaluation.isExclusionTriggered ? ' (**Cảnh báo: Ngưỡng loại trừ đã kích hoạt** — không khuyến nghị mở điểm tại tọa độ này.)' : ''}`
      : `- **Tham chiếu vị trí**: ${noData(language)} (chưa đính kèm điểm vòng đồng tâm).`;

    return [
      `Dựa trên dữ liệu của **${regionContext.name}** cho kịch bản **${label}**${question ? ` (câu hỏi: *"${question}"*)` : ''}:`,
      ``,
      `- **Sức cầu & Hành vi**: Chỉ số EBI đạt **${ebi}**, tổng mức bán lẻ **${retailSales}**, thu nhập bình quân **${income}**, giá trị đơn trung bình (AOV) **${aov}**, ngành hàng nổi bật: **${topCategory}**.`,
      `- **Nhân khẩu & Hạ tầng**: Quy mô dân số **${pop}**, tỷ trọng Gen Z **${genZ}**, có **${logistics}** điểm logistics và **${retail}** điểm bán lẻ cạnh tranh.`,
      siteLine,
      `- **Khuyến nghị Mock AI**: Ưu tiên thử nghiệm quy mô gọn theo phân khúc giá phù hợp với AOV (**${aov}**) và kiểm chứng thực địa lưu lượng giao nhận quanh các cụm dân cư mật độ cao trước khi mở rộng cố định.`,
    ].join('\n');
  }

  const siteLine = siteEvaluation
    ? `- **Site Reference (${siteEvaluation.radiusKm}km)**: Suitability **${siteEvaluation.suitabilityScore}/100**, reachable population **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, ${siteEvaluation.logisticsHubCount} logistics hubs, and ${siteEvaluation.competitorCount} competitors.${siteEvaluation.isExclusionTriggered ? ' (**Warning: Exclusion threshold triggered** — do not open directly on this coordinate.)' : ''}`
    : `- **Site Reference**: ${noData(language)} (no concentric-ring site attached).`;

  return [
    `Based on **${regionContext.name}** metrics for **${label}**${question ? ` (regarding: *"${question}"*)` : ''}:`,
    ``,
    `- **Demand & Behavior**: EBI score **${ebi}**, total retail sales **${retailSales}**, average monthly income **${income}**, AOV **${aov}**, leading category: **${topCategory}**.`,
    `- **Demographics & Infrastructure**: Population **${pop}**, Gen Z share **${genZ}**, **${logistics}** logistics hubs and **${retail}** retail competitors.`,
    siteLine,
    `- **Mock AI Recommendation**: Pilot a lean footprint calibrated to the local AOV (**${aov}**) and validate courier staging and footfall along high-density corridors prior to long-term lease commitment.`,
  ].join('\n');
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
  if (ms <= 0) {
    return Promise.resolve(!signal?.aborted);
  }
  if (signal?.aborted) {
    return Promise.resolve(false);
  }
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

/**
 * Creates a realistic chunked TextStreamPart stream simulating reasoning + markdown report/follow-up.
 */
export function createMockConsultantStream(params: {
  mode: AnalyzeMode;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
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
  });

  const bodyText =
    mode === 'report'
      ? buildMockReportText({
          language,
          scenario,
          regionContext,
          siteEvaluation,
        })
      : buildMockFollowUpText({
          language,
          scenario,
          regionContext,
          siteEvaluation,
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
          // stream already closed/cancelled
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
          if (
            !safeEnqueue({
              type: 'reasoning-delta',
              id: 'mock-reasoning-1',
              text: chunk,
            })
          ) {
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
        if (
          !safeEnqueue({
            type: 'text-delta',
            id: 'mock-text-1',
            text: chunk,
          })
        ) {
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
      // Underlying abortSignal listener or controller guards handle cleanup
    },
  });
}

/**
 * Holds a stream open without emitting content chunks until aborted by the client watchdog or maxHoldMs.
 */
export function createStalledMockStream(
  abortSignal?: AbortSignal,
  maxHoldMs = 5_000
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
          // ignore if already closed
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
