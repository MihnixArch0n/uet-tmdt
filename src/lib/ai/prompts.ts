import type { Language } from '@/lib/i18n/translations';
import { formatMetricOrMissing, noDataLabel } from '@/lib/ai/format';
import type {
  AnalyzeMode,
  BusinessScenario,
  ConsultationRegionContext,
  DataProvenance,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';

const missingLabel = noDataLabel;
const formatNumberOrMissing = formatMetricOrMissing;

function sanitizePromptField(value: string): string {
  return value.replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function provenanceLabel(provenance: DataProvenance, language: Language): string {
  if (language === 'vi') {
    if (provenance === 'official') return 'Số liệu công bố chính thức';
    if (provenance === 'estimated') return 'Số liệu ước tính/tổng hợp từ vùng mẫu';
    return 'Chưa có dữ liệu';
  }
  if (provenance === 'official') return 'Official published figure';
  if (provenance === 'estimated') return 'Estimated/interpolated from sample regions';
  return 'Missing data';
}

function serializeContextBlock(
  region: ConsultationRegionContext,
  siteEvaluation: SiteEvaluationPayload | null,
  language: Language
): string {
  const noData = missingLabel(language);
  const demo = region.demographics;
  const ecom = region.ecommerce;
  const poi = region.poiSummary;

  const categoriesText =
    ecom.topCategories && ecom.topCategories.length > 0
      ? ecom.topCategories
          .map(
            (c) =>
              `${sanitizePromptField(c.category)} (${c.marketShare}% share, +${c.growthRate}% growth)`
          )
          .join('; ')
      : noData;

  const ageText = demo.ageGroups
    ? `Under 18: ${formatNumberOrMissing(demo.ageGroups.under18, language, '%')}, Gen Z (18-25): ${formatNumberOrMissing(demo.ageGroups.genZ, language, '%')}, Working Age (26-45): ${formatNumberOrMissing(demo.ageGroups.workingAge, language, '%')}, Above 45: ${formatNumberOrMissing(demo.ageGroups.above45, language, '%')}`
    : noData;

  const genderText = demo.genderRatio
    ? `Male: ${formatNumberOrMissing(demo.genderRatio.male, language, '%')}, Female: ${formatNumberOrMissing(demo.genderRatio.female, language, '%')}`
    : noData;

  const safeCode = sanitizePromptField(region.code);
  const safeName = sanitizePromptField(region.name);
  const areaValue = region.areaKm2 ?? demo.areaKm2 ?? null;
  const subIndicesText = ecom.ebiSubIndices
    ? `Infra & HR: ${formatNumberOrMissing(ecom.ebiSubIndices.humanResourcesInfra, language, '/100')}, B2C: ${formatNumberOrMissing(ecom.ebiSubIndices.b2c, language, '/100')}, B2B: ${formatNumberOrMissing(ecom.ebiSubIndices.b2b, language, '/100')}`
    : noData;

  const lines = [
    `[ACTIVE REGION CONTEXT]`,
    `- Region Code: ${safeCode}`,
    `- Region Name: ${safeName}`,
    `- Administrative Tier: ${region.level}${region.unitType ? ` (${sanitizePromptField(region.unitType)})` : ''}`,
    ...(region.parentProvinceName || region.parentCode
      ? [
          `- Parent Province: ${sanitizePromptField(region.parentProvinceName ?? region.parentCode ?? '')}${region.parentCode ? ` (${sanitizePromptField(region.parentCode)})` : ''}`,
        ]
      : []),
    ...(region.isWardParentReference
      ? [
          `- Ward Statistical Policy: Official GSO 2025 & VECOM EBI 2026 metrics below are PARENT-PROVINCE REFERENCE indicators (not fabricated ward-level statistics). Only ward area and local OSM POIs reflect the ward directly.`,
        ]
      : []),
    `- Area (km2): ${formatNumberOrMissing(areaValue, language, ' km2')}`,
    `- National Fallback Overview: ${region.isNationalFallback ? 'YES' : 'NO'}`,
    ``,
    `[LAYER 2 — DEMOGRAPHICS (${provenanceLabel(demo.provenance, language)})]`,
    `- Total Population: ${formatNumberOrMissing(demo.population, language)}`,
    `- Population Density: ${formatNumberOrMissing(demo.density, language, ' people/km2')}`,
    `- Gender Ratio: ${genderText}`,
    `- Age Groups: ${ageText}`,
    `- Urbanization Rate: ${formatNumberOrMissing(demo.urbanizationRate, language, '%')}`,
    ...(demo.estimatedFields && demo.estimatedFields.length > 0
      ? [`- Weighted 63->34 Estimated Fields: ${demo.estimatedFields.map(sanitizePromptField).join(', ')}`]
      : []),
    ``,
    `[LAYER 3 — PURCHASING POWER & E-COMMERCE (${provenanceLabel(ecom.provenance, language)})]`,
    `- Vietnam E-business Index (EBI): ${ecom.ebiScore !== null ? `${ecom.ebiScore}/100` : noData}${typeof ecom.ebiRank === 'number' ? ` (Rank #${ecom.ebiRank}/34)` : ''}`,
    `- EBI 2026 Sub-Indices: ${subIndicesText}`,
    `- Avg Monthly Income/Capita: ${formatNumberOrMissing(ecom.avgMonthlyIncome, language, ' VND/month')}`,
    `- Total Retail Sales (GSO 2025): ${formatNumberOrMissing(ecom.totalRetailSales ?? null, language, ' Billion VND')}`,
    `- Monthly Online Orders/Consumer: ${formatNumberOrMissing(ecom.monthlyOnlineOrders, language, ' orders/month')}`,
    `- Average Order Value (AOV): ${formatNumberOrMissing(ecom.avgOrderValue, language, ' VND')}`,
    `- Top Product Categories: ${categoriesText}`,
    ...(ecom.estimatedFields && ecom.estimatedFields.length > 0
      ? [`- Weighted 63->34 Estimated Fields: ${ecom.estimatedFields.map(sanitizePromptField).join(', ')}`]
      : []),
    ``,
    `[LAYER 4 — LOGISTICS & RETAIL POIs (${provenanceLabel(poi.provenance, language)})]`,
    `- Has Demo POI Coverage: ${poi.hasPoiCoverage ? 'YES' : 'NO'}`,
    `- Logistics Hubs / Warehouses / Post Offices: ${formatNumberOrMissing(poi.logisticsCount, language)}`,
    `- Retail Competitors (Malls / Supermarkets): ${formatNumberOrMissing(poi.retailCount, language)}`,
  ];

  if (siteEvaluation) {
    lines.push(
      ``,
      `[3-CONCENTRIC-RING SITE EVALUATION (0-${siteEvaluation.radiusKm}km)]`,
      `- Coordinates [lng, lat]: [${siteEvaluation.center[0].toFixed(4)}, ${siteEvaluation.center[1].toFixed(4)}]`,
      `- Buffer Radius: ${siteEvaluation.radiusKm} km`,
      `- Estimated Reachable Population: ${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}`,
      `- Logistics Hubs in Buffer: ${siteEvaluation.logisticsHubCount}`,
      `- Retail Competitors in Buffer: ${siteEvaluation.competitorCount}`,
      `- Composite Suitability Score: ${siteEvaluation.suitabilityScore}/100`,
      `- Exclusion Threshold (< 5,000 reachable population / Score = 0): ${siteEvaluation.isExclusionTriggered ? 'TRIGGERED (EXCLUSION)' : 'NOT TRIGGERED'}`
    );
  } else {
    lines.push(
      ``,
      `[3-CONCENTRIC-RING SITE EVALUATION]`,
      `- Status: Not attached for this consultation`
    );
  }

  return lines.join('\n');
}

function getScenarioDirective(scenario: BusinessScenario, language: Language): string {
  if (scenario === 'o2o_showroom') {
    return language === 'vi'
      ? `KỊCH BẢN MỤC TIÊU: Thương hiệu TMĐT & Nhà bán hàng O2O (Mở Showroom trải nghiệm / Kho vệ tinh giao nhanh). Trọng tâm phân tích: Chỉ số sẵn sàng TMĐT (EBI), Giá trị đơn hàng trung bình (AOV), tần suất đặt hàng online, khả năng giao nhanh 2h và trải nghiệm đa kênh.`
      : `TARGET SCENARIO: E-Commerce Brands & Sellers (O2O Experience Showroom / Satellite Express Hub). Strategic focus: E-commerce readiness (EBI), Average Order Value (AOV), monthly online order frequency, 2-hour express fulfillment feasibility, and omnichannel showroom conversion.`;
  }
  if (scenario === 'sme_retail') {
    return language === 'vi'
      ? `KỊCH BẢN MỤC TIÊU: Chuỗi bán lẻ SME (Mỹ phẩm, Thời trang, FMCG). Trọng tâm phân tích: Tỷ trọng khách hàng trẻ Gen Z (18–25) và độ tuổi lao động (26–45), thu nhập bình quân, mức độ bão hòa của TTTM/siêu thị cạnh tranh và độ thuận tiện tiếp cận bưu cục/điểm giao nhận.`
      : `TARGET SCENARIO: SME Retail Chain Expansion (Cosmetics, Fashion, FMCG). Strategic focus: Gen Z (18–25) and working-age (26–45) demographic share, average monthly income, saturation of competing malls/supermarkets, and convenience of nearby postal/delivery access.`;
  }
  return language === 'vi'
    ? `KỊCH BẢN MỤC TIÊU: Đơn vị vận hành Logistics chặng cuối (Mở Bưu cục / Trạm trung chuyển). Trọng tâm phân tích: Đối chiếu mật độ dân số và sức cầu đơn hàng trực tuyến với độ phủ bưu cục/kho hiện hữu để phát hiện vùng trũng hạ tầng giao nhận.`
    : `TARGET SCENARIO: Last-Mile Logistics Operator (Post Office / Transfer Hub Placement). Strategic focus: Contrast population density and online order demand against existing post-office/warehouse density to pinpoint underserved delivery zones.`;
}

/**
 * Builds grounded system instructions for the Gemini Free-Tier consultant model chain in report or follow-up mode.
 */
export function buildConsultantInstructions(params: {
  mode: AnalyzeMode;
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
}): string {
  const { mode, language, scenario, regionContext, siteEvaluation } = params;
  const noData = missingLabel(language);
  const contextBlock = serializeContextBlock(regionContext, siteEvaluation, language);
  const scenarioDirective = getScenarioDirective(scenario, language);

  const coreRules =
    language === 'vi'
      ? [
          `Bạn là Cố vấn Chiến lược TMĐT & GIS cao cấp của nền tảng AtlasIQ (Việt Nam).`,
          `QUY TẮC BẮT BUỘC VỀ DỮ LIỆU & MINH BẠCH:`,
          `1. CHỈ sử dụng số liệu định lượng có trong [ACTIVE REGION CONTEXT], [LAYER 2-4] và [3-CONCENTRIC-RING SITE EVALUATION] bên dưới. Tuyệt đối KHÔNG tự bịa số liệu, KHÔNG suy diễn giá trị thiếu thành số 0.`,
          `2. Mọi chỉ số có giá trị "${noData}" phải được nêu rõ là "${noData}" và giải thích giới hạn độ tin cậy tương ứng.`,
          `3. Phân biệt rõ số liệu công bố chính thức (GSO 2025, VECOM EBI 2026) và các trường ước lượng theo tỷ trọng dân số 63→34 (listed in Weighted 63->34 Estimated Fields). Nếu đang xem cấp Phường/Xã/Đặc khu (Ward Statistical Policy), KHÔNG trình bày số liệu cấp Tỉnh chủ quản như số liệu riêng của Phường/Xã.`,
          `4. Luôn xem Dân số & Mật độ (Lớp 2) và EBI/Thu nhập/AOV (Lớp 3) là các chỉ báo đại diện (demand proxies) cho sức cầu trực tuyến — KHÔNG đồng nhất quy mô dân số thô với sức mua TMĐT thực tế.`,
          `5. Ngôn ngữ đầu ra: 100% Tiếng Việt chuyên nghiệp, súc tích, dễ quét (heading Markdown và gạch đầu dòng).`,
        ]
      : [
          `You are a Senior E-Commerce & GIS Strategic Consultant on the AtlasIQ platform (Vietnam).`,
          `MANDATORY GROUNDING & TRANSPARENCY RULES:`,
          `1. ONLY cite quantitative metrics present in [ACTIVE REGION CONTEXT], [LAYER 2-4], and [3-CONCENTRIC-RING SITE EVALUATION] below. NEVER fabricate numbers and NEVER coerce "${noData}" to 0.`,
          `2. Any metric marked "${noData}" MUST be explicitly reported as "${noData}" along with its confidence limitation.`,
          `3. Clearly distinguish official published figures (GSO 2025, VECOM EBI 2026) from 63->34 population-weighted estimated fields. When inspecting a Ward/Commune/Special Zone, NEVER present parent-province reference indicators as ward-level statistics.`,
          `4. Treat Layer 2 demographics and Layer 3 EBI/income/AOV strictly as demand proxies for online purchasing power — NEVER equate raw population size with actual e-commerce demand.`,
          `5. Output language: 100% crisp, professional English formatted in scannable Markdown headings and bullet points.`,
        ];

  const siteRule = siteEvaluation?.isExclusionTriggered
    ? language === 'vi'
      ? `LƯU Ý ĐẶC BIỆT VỀ ĐIỂM ĐÁNH GIÁ VỊ TRÍ (3 vòng đồng tâm 0–1km, 1–2km, 2–3km): Điểm phù hợp = ${siteEvaluation.suitabilityScore}/100 do kích hoạt ngưỡng loại trừ (dân số tiếp cận trong bán kính ${siteEvaluation.radiusKm}km dưới 5.000 người). BẮT BUỘC giải thích rõ ý nghĩa ngưỡng loại trừ < 5.000 dân này và khuyến nghị khảo sát vị trí thay thế hoặc mở rộng vùng phục vụ thay vì mở điểm tại chỗ.`
      : `CRITICAL SITE EVALUATION NOTE (3-Concentric-Ring 0–1km, 1–2km, 2–3km): suitabilityScore = ${siteEvaluation.suitabilityScore}/100 because the exclusion threshold was triggered (reachable population within ${siteEvaluation.radiusKm}km is under 5,000). You MUST explicitly explain this < 5,000 population exclusion threshold and advise surveying an alternative site or broader catchment instead of opening on-site.`
    : siteEvaluation
    ? language === 'vi'
      ? `LƯU Ý ĐÁNH GIÁ VỊ TRÍ (3 vòng đồng tâm 0–1km, 1–2km, 2–3km): Giải thích trực tiếp ý nghĩa điểm phù hợp ${siteEvaluation.suitabilityScore}/100 và các chỉ số trong bán kính ${siteEvaluation.radiusKm}km cho kịch bản đã chọn.`
      : `SITE EVALUATION NOTE (3-Concentric-Ring 0–1km, 1–2km, 2–3km): Directly interpret the attached suitabilityScore (${siteEvaluation.suitabilityScore}/100) and ${siteEvaluation.radiusKm}km buffer metrics for the chosen business scenario.`
    : '';

  const safeRegionName = sanitizePromptField(regionContext.name);

  if (mode === 'followup') {
    const followupRules =
      language === 'vi'
        ? [
            `CHẾ ĐỘ HỎI ĐÁP NỐI TIẾP:`,
            `- Trả lời trực tiếp câu hỏi của người dùng dựa trên ngữ cảnh dữ liệu khu vực và kịch bản đang chọn mà không cần lặp lại toàn bộ báo cáo dài.`,
            `- Nếu câu hỏi lạc đề (không liên quan đến thị trường TMĐT, bán lẻ, logistics, hành vi khách hàng hoặc phân tích GIS tại khu vực đang chọn), hãy lịch sự từ chối và điều hướng người dùng quay lại các quyết định kinh doanh dựa trên dữ liệu của ${safeRegionName}.`,
            `- Trả lời ngắn gọn, thực tế (3–6 gạch đầu dòng hoặc đoạn ngắn), giữ nguyên tính minh bạch đối với dữ liệu "${noData}".`,
          ]
        : [
            `FOLLOW-UP Q&A MODE:`,
            `- Answer the user's follow-up question directly, grounded in the active region context and chosen business scenario, without repeating the entire initial report.`,
            `- If the question is off-topic (unrelated to e-commerce market strategy, retail, logistics, consumer behavior, or GIS analysis for the active region), politely redirect the user back to data-grounded decisions for ${safeRegionName}.`,
            `- Keep answers concise and actionable (3–6 focused bullets or short paragraphs) while preserving strict "${noData}" transparency.`,
          ];

    return [
      ...coreRules,
      scenarioDirective,
      siteRule,
      ...followupRules,
      ``,
      contextBlock,
    ]
      .filter(Boolean)
      .join('\n');
  }

  const reportStructure =
    language === 'vi'
      ? [
          `CẤU TRÚC BÁO CÁO BẮT BUỘC (ĐÚNG 5 MỤC MARKDOWN):`,
          `## 1. Tóm tắt điều hành`,
          `## 2. Đánh giá thị trường (Nhu cầu – Mong muốn – Sức cầu – Hành vi)`,
          `## 3. Ngành hàng & Phân khúc ưu tiên`,
          `## 4. Hạ tầng Logistics, Cạnh tranh & Điểm vị trí`,
          `## 5. Khuyến nghị hành động & Danh mục cần khảo sát thực địa`,
          `Mỗi mục sử dụng gạch đầu dòng ngắn gọn, trích dẫn chính xác số liệu đầu vào và nêu rõ các hạng mục cần kiểm chứng thực địa (giá thuê mặt bằng, lưu lượng giao thông, giờ cấm tải, đối thủ lân cận).`,
        ]
      : [
          `REQUIRED REPORT STRUCTURE (EXACTLY 5 MARKDOWN SECTIONS):`,
          `## 1. Executive Summary`,
          `## 2. Market Evaluation (Needs – Wants – Demand – Behavior)`,
          `## 3. Priority Segments & Product Categories`,
          `## 4. Logistics Infrastructure, Competition & Site Score`,
          `## 5. Actionable Recommendations & Field-Verification Checklist`,
          `Use concise bullets in every section, cite exact input figures, and include concrete field-survey verification items (lease economics, foot/traffic flow, truck restrictions, local competitors).`,
        ];

  return [
    ...coreRules,
    scenarioDirective,
    siteRule,
    ...reportStructure,
    ``,
    contextBlock,
  ]
    .filter(Boolean)
    .join('\n');
}
