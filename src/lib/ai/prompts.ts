import type { Language } from '@/lib/i18n/translations';
import {
  getCompanyIndustryLabel,
  getEmployeeBandLabel,
  getPoiCategoryLabel,
  getRoadClassLabel,
} from '@/lib/i18n/categoryTranslations';
import { formatMetricOrMissing, noDataLabel } from '@/lib/ai/format';
import type {
  AnalyzeMode,
  BusinessScenario,
  ConsultationRegionContext,
  SiteComparisonPayload,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_EMPLOYEE_BANDS,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
} from '@/types/market';

function sanitizePromptField(value: string): string {
  return value.replace(/[\r\n\t\u0000-\u001F\u007F]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

function serializeSiteEvaluationLines(site: SiteEvaluationPayload): string[] {
  return [
    `- Coordinates [lng, lat]: [${site.center[0].toFixed(4)}, ${site.center[1].toFixed(4)}]`,
    ...(site.resolvedAddress
      ? [`- Street Address: ${sanitizePromptField(site.resolvedAddress)}`]
      : []),
    ...(site.resolvedRegionName
      ? [`- Ward/Area: ${sanitizePromptField(site.resolvedRegionName)}`]
      : []),
    `- Reachable Population (${site.radiusKm}km): ${site.estimatedPopulation.toLocaleString('en-US')}`,
    `- Companies in Buffer: ${site.companyCount} (Density: ${site.businessDensity.toFixed(2)} firms/km2)`,
    `- Road Access in Buffer: ${site.roadLengthKm.toFixed(2)} km across ${site.roadSegmentsCount} segments`,
    `- Logistics POIs in Buffer: ${site.logisticsHubCount}`,
    `- Retail Competitors in Buffer: ${site.competitorCount}`,
    `- Composite Suitability Score: ${site.suitabilityScore}/100`,
    `- Exclusion Threshold (< 5,000 reachable population / Score = 0): ${site.isExclusionTriggered ? 'TRIGGERED (EXCLUSION)' : 'NOT TRIGGERED'}`,
  ];
}

function serializeContextBlock(
  region: ConsultationRegionContext,
  siteEvaluation: SiteEvaluationPayload | null,
  language: Language,
  comparisonSites?: SiteComparisonPayload | null,
): string {
  const noData = noDataLabel(language);
  const demo = region.demographics;
  const companies = region.companySummary;
  const pois = region.poiSummary;
  const roads = region.roadSummary;

  const ageText = demo.ageGroups
    ? `Under 18: ${formatMetricOrMissing(demo.ageGroups.under18, language, '%')}, Gen Z (18-25): ${formatMetricOrMissing(demo.ageGroups.genZ, language, '%')}, Working Age (26-45): ${formatMetricOrMissing(demo.ageGroups.workingAge, language, '%')}, Above 45: ${formatMetricOrMissing(demo.ageGroups.above45, language, '%')}`
    : noData;

  const genderText = demo.genderRatio
    ? `Male: ${formatMetricOrMissing(demo.genderRatio.male, language, '%')}, Female: ${formatMetricOrMissing(demo.genderRatio.female, language, '%')}`
    : noData;

  const roadBreakdown = ALL_ROAD_CLASSES.map(
    (cls) => `${getRoadClassLabel(cls, language)}: ${roads.byClass[cls] ?? 0}`,
  ).join(', ');

  const poiBreakdown = ALL_POI_CATEGORIES.map(
    (cat) => `${getPoiCategoryLabel(cat, language)}: ${pois.byCategory[cat] ?? 0}`,
  ).join(', ');

  const companyIndustryBreakdown = ALL_COMPANY_INDUSTRIES.map(
    (ind) => `${getCompanyIndustryLabel(ind, language)}: ${companies.byIndustry[ind] ?? 0}`,
  ).join(', ');

  const hasEmployeeBands = Object.values(companies.byEmployeeBand).some((n) => n > 0);
  const companyBandLine = hasEmployeeBands
    ? `- By Employee Band: ${ALL_EMPLOYEE_BANDS.filter((band) => (companies.byEmployeeBand[band] ?? 0) > 0)
        .map((band) => `${getEmployeeBandLabel(band, language)}: ${companies.byEmployeeBand[band]}`)
        .join(', ')}`
    : language === 'vi'
    ? `- Quy mô nhân sự: Chưa công bố công khai`
    : `- Employee band: Not publicly disclosed`;

  const lines = [
    `[LAYER 1 & 2 — ADMINISTRATIVE SCOPE]`,
    `- Code: ${sanitizePromptField(region.code)}`,
    `- Name: ${sanitizePromptField(region.name)}`,
    `- Scope Level: ${region.level}${region.unitType ? ` (${sanitizePromptField(region.unitType)})` : ''}`,
    ...(region.parentProvinceName
      ? [`- Parent Province: ${sanitizePromptField(region.parentProvinceName)}`]
      : []),
    `- Area: ${formatMetricOrMissing(region.areaKm2 ?? demo.areaKm2 ?? null, language, ' km2')}`,
    ``,
    `[LAYER 3 — ROAD NETWORK (${roads.provenance.toUpperCase()})]`,
    `- Total Road Segments: ${roads.totalSegments}`,
    `- Total Road Length: ${roads.totalLengthKm.toFixed(2)} km`,
    `- By Road Class: ${roadBreakdown}`,
    ``,
    `[LAYER 4 — POIs ACROSS 6 CATEGORIES (${pois.provenance.toUpperCase()})]`,
    `- Total POIs: ${pois.totalPois} (Coverage: ${pois.hasPoiCoverage ? 'YES' : 'NO'})`,
    ...(typeof pois.officialCount === 'number' || typeof pois.mockCount === 'number'
      ? [
          pois.mockCount === 0
            ? `- Source Mix: ${pois.officialCount ?? pois.totalPois} official`
            : `- Source Mix: ${pois.officialCount ?? 0} official OSM, ${pois.mockCount ?? 0} mock`,
        ]
      : []),
    `- Logistics POIs: ${pois.logisticsCount} | Retail POIs: ${pois.retailCount}`,
    `- Category Breakdown: ${poiBreakdown}`,
    ``,
    `[LAYER 5 — DEMOGRAPHICS & INCOME (${demo.provenance.toUpperCase()})]`,
    `- Population: ${formatMetricOrMissing(demo.population, language)}`,
    `- Density: ${formatMetricOrMissing(demo.density, language, ' people/km2')}`,
    `- Households: ${formatMetricOrMissing(demo.households, language)}`,
    `- Gender Ratio: ${genderText}`,
    `- Age Groups: ${ageText}`,
    `- Urbanization Rate: ${formatMetricOrMissing(demo.urbanizationRate, language, '%')}`,
    `- Avg Monthly Income: ${formatMetricOrMissing(demo.avgMonthlyIncome, language, ' VND/month')}`,
    ``,
    `[LAYER 6 — BUSINESS ECOSYSTEM / COMPANIES (${companies.provenance.toUpperCase()})]`,
    `- Total Active Companies: ${companies.totalCompanies}`,
    `- By Industry: ${companyIndustryBreakdown}`,
    companyBandLine,
  ];

  if (siteEvaluation) {
    lines.push(
      ``,
      `[3-CONCENTRIC-RING SITE EVALUATION (0-${siteEvaluation.radiusKm}km)]`,
      ...serializeSiteEvaluationLines(siteEvaluation),
    );
  } else {
    lines.push(
      ``,
      `[3-CONCENTRIC-RING SITE EVALUATION]`,
      `- Status: Not attached for this consultation`,
    );
  }

  if (comparisonSites) {
    lines.push(
      ``,
      `[CANDIDATE SITE COMPARISON — SITE A vs SITE B]`,
      `### Site A`,
      ...serializeSiteEvaluationLines(comparisonSites.siteA),
      `### Site B`,
      ...serializeSiteEvaluationLines(comparisonSites.siteB),
    );
  }

  return lines.join('\n');
}

function getScenarioDirective(scenario: BusinessScenario, language: Language): string {
  if (scenario === 'o2o_showroom') {
    return language === 'vi'
      ? `KỊCH BẢN MỤC TIÊU: Thương hiệu TMĐT & Showroom O2O (kết hợp kho vệ tinh giao nhanh 2h). Trọng tâm: Thu nhập bình quân, cơ cấu dân số Gen Z/độ tuổi lao động, mật độ doanh nghiệp dịch vụ/bán lẻ, khả năng tiếp cận đường trục chính và POI logistics.`
      : `TARGET SCENARIO: O2O Experience Showroom & Satellite Express Hub. Focus: Average income, Gen Z/working-age share, business ecosystem density, arterial road accessibility, and logistics POI coverage.`;
  }
  if (scenario === 'sme_retail') {
    return language === 'vi'
      ? `KỊCH BẢN MỤC TIÊU: Chuỗi bán lẻ SME (Tiện lợi, Mỹ phẩm, Thời trang, FMCG). Trọng tâm: Mật độ hộ gia đình & dân số, cơ cấu tuổi, độ phủ điểm F&B/Giáo dục/Y tế/Du lịch tạo lưu lượng và mức cạnh tranh từ POI bán lẻ hiện hữu.`
      : `TARGET SCENARIO: SME Retail Chain Expansion (Convenience, Cosmetics, Fashion, FMCG). Focus: Household & population density, age mix, foot-traffic generators (F&B/education/healthcare/tourism POIs), and existing retail competition.`;
  }
  return language === 'vi'
    ? `KỊCH BẢN MỤC TIÊU: Vận hành Logistics chặng cuối (Bưu cục / Trạm trung chuyển). Trọng tâm: Chiều dài và phân cấp mạng lưới đường (trục chính vs đường phố vs ngõ), mật độ doanh nghiệp sản xuất/cảng biển/thương mại và khoảng trống điểm logistics hiện hữu.`
    : `TARGET SCENARIO: Last-Mile Logistics Operator (Post Office / Transfer Hub). Focus: Road length and hierarchy (arterial vs street vs alley), concentration of manufacturing/port/trade companies, and gaps in existing logistics POI coverage.`;
}

/**
 * Builds grounded system instructions for the Gemini consultant chain over the 6-layer model.
 */
export function buildConsultantInstructions(params: {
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
  const noData = noDataLabel(language);
  const contextBlock = serializeContextBlock(
    regionContext,
    siteEvaluation,
    language,
    comparisonSites,
  );
  const scenarioDirective = getScenarioDirective(scenario, language);

  const coreRules =
    language === 'vi'
      ? [
          `Bạn là Cố vấn Chiến lược Thị trường & GIS cao cấp của nền tảng AtlasIQ.`,
          `QUY TẮC BẮT BUỘC VỀ DỮ LIỆU (6 LỚP):`,
          `1. CHỈ trích dẫn số liệu có trong các khối [LAYER 1–6] và [3-CONCENTRIC-RING SITE EVALUATION] bên dưới. Tuyệt đối KHÔNG tự bịa số liệu hay biến "${noData}" thành số 0.`,
          `2. Minh bạch nguồn dữ liệu: dẫn chiếu chính xác nhãn nguồn gốc (OFFICIAL / MOCK / MISSING) ở từng khối [LAYER 3–6] khi đưa ra khuyến nghị đầu tư.`,
          `3. Kết nối chéo đủ cả 6 lớp: Nhân khẩu học (Lớp 5) ↔ Hệ sinh thái doanh nghiệp (Lớp 6) ↔ Tiện ích POI 6 nhóm (Lớp 4) ↔ Hạ tầng đường (Lớp 3) ↔ Quy mô hành chính (Lớp 1–2).`,
          `4. Ngôn ngữ đầu ra: 100% Tiếng Việt chuyên nghiệp, súc tích, dễ quét bằng heading Markdown và gạch đầu dòng.`,
        ]
      : [
          `You are a Senior Market Research & GIS Strategic Consultant on AtlasIQ.`,
          `MANDATORY 6-LAYER DATA GROUNDING RULES:`,
          `1. ONLY cite metrics present in [LAYER 1–6] and [3-CONCENTRIC-RING SITE EVALUATION] below. NEVER fabricate numbers or coerce "${noData}" to 0.`,
          `2. Be transparent about provenance: reference each layer's exact [LAYER X ... (OFFICIAL/MOCK/MISSING)] tag when formulating investment recommendations.`,
          `3. Cross-reference all 6 layers: Demographics (Layer 5) ↔ Business Ecosystem (Layer 6) ↔ 6-category POIs (Layer 4) ↔ Road Network (Layer 3) ↔ Administrative Scope (Layers 1–2).`,
          `4. Output language: 100% concise, professional English formatted with Markdown headings and bullet points.`,
        ];

  const siteRule = comparisonSites
    ? comparisonSites.siteA.isExclusionTriggered &&
      comparisonSites.siteB.isExclusionTriggered
      ? language === 'vi'
        ? `YÊU CẦU SO SÁNH VỊ TRÍ A vs B: Cả Vị trí A và Vị trí B đều kích hoạt NGƯỠNG LOẠI TRỪ (< 5.000 dân tiếp cận, điểm = 0/100). BẮT BUỘC so sánh trực tiếp cả 2 địa chỉ/tọa độ qua toàn bộ tiêu chí (dân số, doanh nghiệp, mật độ, đường giao thông, logistics, cạnh tranh bán lẻ), giải thích rõ lý do cả hai bị loại trừ và đề xuất dời ghim sang khu vực đông dân hơn.`
        : `SITE A vs B COMPARISON DIRECTIVE: BOTH Site A and Site B triggered the EXCLUSION THRESHOLD (< 5,000 reachable population, score = 0/100). Directly compare both candidates across every factor (address, ward, population, companies, business density, roads, logistics, retail competitors), explain why both are excluded, and recommend shifting pins toward denser wards.`
      : language === 'vi'
      ? `YÊU CẦU SO SÁNH VỊ TRÍ A vs B: BẮT BUỘC so sánh trực tiếp Vị trí A và Vị trí B trên toàn bộ tiêu chí (địa chỉ, phường/xã, dân số tiếp cận, doanh nghiệp, mật độ DN, chiều dài & số đoạn đường, logistics, đối thủ bán lẻ, điểm phù hợp, trạng thái loại trừ) và đưa ra khuyến nghị rõ ràng chọn MỘT vị trí thắng cuộc (hoặc phân tích đánh đổi nếu hòa điểm).`
      : `SITE A vs B COMPARISON DIRECTIVE: Directly compare Site A vs Site B across all factors (street address, ward, reachable population, companies, business density, road length & segments, logistics POIs, retail competitors, composite score, and exclusion status) and recommend a clear winner (or explain key trade-offs if tied).`
    : siteEvaluation?.isExclusionTriggered
    ? language === 'vi'
      ? `LƯU Ý ĐẶC BIỆT: Điểm vị trí 3 vòng đồng tâm = ${siteEvaluation.suitabilityScore}/100 do kích hoạt NGƯỠNG LOẠI TRỪ (dân số tiếp cận trong ${siteEvaluation.radiusKm}km dưới 5.000 người). BẮT BUỘC giải thích ngưỡng loại trừ và khuyến nghị dời ghim sang khu vực đông dân/nhiều doanh nghiệp hơn.`
      : `CRITICAL SITE NOTE: The 3-concentric-ring score is ${siteEvaluation.suitabilityScore}/100 because the EXCLUSION THRESHOLD was triggered (reachable population within ${siteEvaluation.radiusKm}km < 5,000). Explicitly explain this exclusion and recommend surveying denser urban wards.`
    : siteEvaluation
    ? language === 'vi'
      ? `LƯU Ý ĐÁNH GIÁ VỊ TRÍ: Diễn giải điểm phù hợp ${siteEvaluation.suitabilityScore}/100 trong bán kính ${siteEvaluation.radiusKm}km kết hợp số doanh nghiệp (${siteEvaluation.companyCount}) và chiều dài đường (${siteEvaluation.roadLengthKm.toFixed(2)} km).`
      : `SITE NOTE: Interpret the ${siteEvaluation.suitabilityScore}/100 suitability score within ${siteEvaluation.radiusKm}km alongside company count (${siteEvaluation.companyCount}) and road length (${siteEvaluation.roadLengthKm.toFixed(2)} km).`
    : '';

  const safeRegionName = sanitizePromptField(regionContext.name);

  if (mode === 'followup') {
    const followupRules =
      language === 'vi'
        ? [
            `CHẾ ĐỘ HỎI ĐÁP NỐI TIẾP:`,
            `- Trả lời trực tiếp câu hỏi bằng dữ liệu 6 lớp của ${safeRegionName}, không lặp lại nguyên báo cáo dài.`,
            `- Nếu câu hỏi lạc đề, lịch sự điều hướng quay lại phân tích thị trường, hạ tầng, doanh nghiệp và địa điểm tại ${safeRegionName}.`,
            `- Trả lời ngắn gọn, hành động được (3–6 gạch đầu dòng).`,
          ]
        : [
            `FOLLOW-UP Q&A MODE:`,
            `- Answer the follow-up directly using the 6-layer context for ${safeRegionName}, without repeating the full initial report.`,
            `- If off-topic, politely redirect back to market research, infrastructure, firms, and site evaluation for ${safeRegionName}.`,
            `- Keep answers concise and actionable (3–6 bullets).`,
          ];

    return [...coreRules, scenarioDirective, siteRule, ...followupRules, ``, contextBlock]
      .filter(Boolean)
      .join('\n');
  }

  const reportStructure =
    language === 'vi'
      ? [
          `CẤU TRÚC BÁO CÁO BẮT BUỘC (5 MỤC MARKDOWN):`,
          `## 1. Tóm tắt điều hành`,
          `## 2. Quy mô dân cư & Thu nhập (Lớp 1–2 & Lớp 5)`,
          `## 3. Hệ sinh thái doanh nghiệp & POI (Lớp 4 & Lớp 6)`,
          `## 4. Hạ tầng giao thông, Cạnh tranh & Điểm vị trí (Lớp 3 & 3 Vòng đồng tâm)`,
          `## 5. Khuyến nghị hành động & Danh mục khảo sát thực địa`,
        ]
      : [
          `REQUIRED REPORT STRUCTURE (5 MARKDOWN SECTIONS):`,
          `## 1. Executive Summary`,
          `## 2. Demographics & Purchasing Power (Layers 1–2 & 5)`,
          `## 3. Business Ecosystem & POI Mix (Layers 4 & 6)`,
          `## 4. Road Access, Competition & Site Score (Layer 3 & 3-Ring Buffer)`,
          `## 5. Actionable Recommendations & Field-Verification Checklist`,
        ];

  return [...coreRules, scenarioDirective, siteRule, ...reportStructure, ``, contextBlock]
    .filter(Boolean)
    .join('\n');
}
