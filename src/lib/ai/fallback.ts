import type { Language } from '@/lib/i18n/translations';
import type {
  BusinessScenario,
  ConsultationRegionContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';

function noData(language: Language): string {
  return language === 'vi' ? 'Chưa có dữ liệu' : 'No data';
}

function fmt(
  value: number | null,
  language: Language,
  suffix = ''
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return noData(language);
  }
  return `${value.toLocaleString('en-US')}${suffix}`;
}

function scenarioTitle(scenario: BusinessScenario, language: Language): string {
  if (language === 'vi') {
    if (scenario === 'o2o_showroom') return 'Showroom O2O / Trạm giao nhanh';
    if (scenario === 'sme_retail') return 'Chuỗi bán lẻ SME (Mỹ phẩm, Thời trang, FMCG)';
    return 'Vận hành Logistics chặng cuối / Bưu cục';
  }
  if (scenario === 'o2o_showroom') return 'O2O Showroom / Satellite Express Hub';
  if (scenario === 'sme_retail') return 'SME Retail Chain (Cosmetics, Fashion, FMCG)';
  return 'Last-Mile Logistics / Transfer Hub';
}

function provenanceNote(region: ConsultationRegionContext, language: Language): string {
  const flags = [
    region.demographics.provenance,
    region.ecommerce.provenance,
    region.poiSummary.provenance,
  ];
  const hasMissing = flags.includes('missing');
  const hasEstimated = flags.includes('estimated');

  if (language === 'vi') {
    if (hasMissing && hasEstimated) {
      return 'Lưu ý độ tin cậy: Một phần dữ liệu là ước tính và có lớp chưa có dữ liệu.';
    }
    if (hasMissing) {
      return 'Lưu ý độ tin cậy: Một số lớp dữ liệu hiện ở trạng thái Chưa có dữ liệu — tránh suy diễn thành 0.';
    }
    if (hasEstimated) {
      return 'Lưu ý độ tin cậy: Bao gồm chỉ báo ước tính/tổng hợp từ vùng mẫu.';
    }
    return 'Nguồn dữ liệu: Số liệu chính thức đã chuẩn hóa.';
  }

  if (hasMissing && hasEstimated) {
    return 'Confidence note: Includes estimated figures alongside missing layers.';
  }
  if (hasMissing) {
    return 'Confidence note: Some data layers report No data — do not treat missing figures as 0.';
  }
  if (hasEstimated) {
    return 'Confidence note: Includes estimated/interpolated regional aggregates.';
  }
  return 'Data provenance: Standardized official figures.';
}

/**
 * Deterministic structured Markdown strategic report shared by server (429/503) and client (offline/timeout).
 * Enforces strict null-safety ("Chưa có dữ liệu" / "No data") and scenario-specific recommendations.
 */
export function buildFallbackReport(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
}): string {
  const { language, scenario, regionContext, siteEvaluation } = params;
  const demo = regionContext.demographics;
  const ecom = regionContext.ecommerce;
  const poi = regionContext.poiSummary;
  const label = scenarioTitle(scenario, language);
  const confidence = provenanceNote(regionContext, language);

  const popText = fmt(demo.population, language);
  const densityText = fmt(demo.density, language, language === 'vi' ? ' người/km²' : ' people/km²');
  const genZText = fmt(demo.ageGroups?.genZ ?? null, language, '%');
  const workingText = fmt(demo.ageGroups?.workingAge ?? null, language, '%');
  const urbanText = fmt(demo.urbanizationRate, language, '%');
  const ebiText = ecom.ebiScore !== null ? `${ecom.ebiScore}/100` : noData(language);
  const incomeText = fmt(ecom.avgMonthlyIncome, language, ' VND');
  const ordersText = fmt(ecom.monthlyOnlineOrders, language, language === 'vi' ? ' đơn/tháng' : ' orders/mo');
  const aovText = fmt(ecom.avgOrderValue, language, ' VND');
  const logisticsText = fmt(poi.logisticsCount, language);
  const retailText = fmt(poi.retailCount, language);

  const topCategoriesBullets =
    ecom.topCategories && ecom.topCategories.length > 0
      ? ecom.topCategories
          .map((cat) =>
            language === 'vi'
              ? `- **${cat.category}**: Thị phần ${cat.marketShare}%, tốc độ tăng trưởng +${cat.growthRate}%.`
              : `- **${cat.category}**: ${cat.marketShare}% market share, +${cat.growthRate}% growth rate.`
          )
          .join('\n')
      : language === 'vi'
      ? `- Ngành hàng nổi bật: ${noData(language)} (cần đối chiếu khảo sát bán lẻ địa phương).`
      : `- Top categories: ${noData(language)} (requires local retail category audit).`;

  const siteSection = siteEvaluation
    ? language === 'vi'
      ? siteEvaluation.isExclusionTriggered
        ? `- **Đánh giá vị trí vòng đồng tâm (${siteEvaluation.radiusKm}km)**: Điểm phù hợp **${siteEvaluation.suitabilityScore}/100** (**Ngưỡng loại trừ đã kích hoạt**). Dân số tiếp cận ước tính là **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}** (< 5.000 người), kèm ${siteEvaluation.logisticsHubCount} điểm logistics và ${siteEvaluation.competitorCount} đối thủ bán lẻ. Không khuyến nghị mở điểm trực tiếp tại tọa độ này; cần khảo sát vị trí thay thế hoặc mở rộng vùng phục vụ.`
        : `- **Đánh giá vị trí vòng đồng tâm (${siteEvaluation.radiusKm}km)**: Điểm phù hợp **${siteEvaluation.suitabilityScore}/100**, dân số tiếp cận **~${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, hạ tầng logistics lân cận **${siteEvaluation.logisticsHubCount}** và đối thủ bán lẻ **${siteEvaluation.competitorCount}**.`
      : siteEvaluation.isExclusionTriggered
      ? `- **3-Concentric-Ring Site Evaluation (${siteEvaluation.radiusKm}km)**: Suitability score **${siteEvaluation.suitabilityScore}/100** (**Exclusion Threshold Triggered**). Reachable population is **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}** (< 5,000 minimum threshold), with ${siteEvaluation.logisticsHubCount} logistics hubs and ${siteEvaluation.competitorCount} retail competitors. Do NOT open on-site; survey an alternative location or broader catchment.`
      : `- **3-Concentric-Ring Site Evaluation (${siteEvaluation.radiusKm}km)**: Suitability score **${siteEvaluation.suitabilityScore}/100**, reachable population **~${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, nearby logistics hubs **${siteEvaluation.logisticsHubCount}**, retail competitors **${siteEvaluation.competitorCount}**.`
    : language === 'vi'
    ? `- Đánh giá vị trí vòng đồng tâm: ${noData(language)} (chưa đính kèm điểm đánh giá vị trí).`
    : `- 3-Concentric-Ring Site Evaluation: ${noData(language)} (no site evaluation attached).`;

  const scenarioActionLines = (() => {
    if (scenario === 'o2o_showroom') {
      return language === 'vi'
        ? [
            `- Ưu tiên mô hình showroom trải nghiệm gọn kết hợp kho vệ tinh để tận dụng chỉ số EBI (${ebiText}) và AOV (${aovText}).`,
            `- Thiết lập kịch bản giao nhanh nội vùng / nhận hàng tại điểm (BOPIS) cho nhóm ngành hàng quay vòng nhanh.`,
            `- Kiểm chứng thực địa: chi phí thuê mặt bằng tầng trệt, luồng đỗ xe giao nhận 2 bánh và SLA đơn vị vận chuyển chặng cuối.`,
          ]
        : [
            `- Prioritize a compact O2O experience showroom paired with micro-fulfillment stock aligned to EBI (${ebiText}) and AOV (${aovText}).`,
            `- Deploy 2-hour express local delivery and Buy-Online-Pick-Up-In-Store (BOPIS) workflows for high-velocity SKUs.`,
            `- Field verification: street-level rent economics, two-wheeler courier staging space, and carrier cutoff SLAs.`,
          ];
    }
    if (scenario === 'sme_retail') {
      return language === 'vi'
        ? [
            `- Định vị mức giá và danh mục theo tỷ trọng Gen Z (${genZText}), nhóm lao động (${workingText}) và thu nhập bình quân (${incomeText}).`,
            `- Cân đối mật độ TTTM/siêu thị (${retailText}) để tránh mở cửa hàng trùng tệp ngay sát điểm bão hòa.`,
            `- Kiểm chứng thực địa: lưu lượng khách bộ hành giờ cao điểm, mức giá đối thủ trực tiếp và khả năng gửi/nhận hàng hoàn qua bưu cục gần nhất.`,
          ]
        : [
            `- Calibrate pricing tiers and merchandising to Gen Z (${genZText}), working-age (${workingText}), and average income (${incomeText}) signals.`,
            `- Benchmark mall/supermarket density (${retailText}) to avoid direct overlap in saturated commercial corridors.`,
            `- Field verification: peak-hour footfall counts, adjacent competitor price ladders, and nearby parcel drop-off convenience.`,
          ];
    }
    return language === 'vi'
      ? [
          `- Đối chiếu mật độ dân cư (${densityText}) và tần suất đặt hàng (${ordersText}) với số lượng kho/bưu cục hiện hữu (${logisticsText}) để chọn cụm thiếu điểm phục vụ.`,
          `- Thiết kế trạm trung chuyển quy mô linh hoạt theo lưu lượng đơn thực tế và bán kính thu gom 2–3km.`,
          `- Kiểm chứng thực địa: giờ cấm tải xe van/tải nhẹ, bán kính quay đầu xe và chi phí mặt bằng kho trung chuyển.`,
        ]
      : [
          `- Contrast population density (${densityText}) and order frequency (${ordersText}) against existing logistics hubs (${logisticsText}) to target underserved clusters.`,
          `- Right-size parcel sorting/transfer capacity around a 2–3km pickup and last-mile dispatch catchment.`,
          `- Field verification: commercial truck restriction hours, loading bay access, and warehouse lease terms.`,
        ];
  })();

  if (language === 'vi') {
    return [
      `## 1. Tóm tắt điều hành`,
      `- **Khu vực**: ${regionContext.name} (${regionContext.code}, cấp \`${regionContext.level}\`) — **Kịch bản**: ${label}.`,
      `- **Quy mô & Sức cầu đại diện**: Dân số **${popText}**, mật độ **${densityText}**, chỉ số EBI **${ebiText}**, AOV **${aovText}**.`,
      `- ${confidence}`,
      ``,
      `## 2. Đánh giá thị trường (Nhu cầu – Mong muốn – Sức cầu – Hành vi)`,
      `- **Nhu cầu (Needs)**: Quy mô dân số **${popText}** và tỷ lệ đô thị hóa **${urbanText}** phản ánh nền tảng nhu cầu tiêu dùng địa bàn (chỉ báo quy mô, không đồng nhất hoàn toàn với sức mua trực tuyến).`,
      `- **Mong muốn (Wants)**: Nhóm Gen Z (18–25) chiếm **${genZText}**, độ tuổi lao động (26–45) chiếm **${workingText}** cho thấy mức độ tiếp nhận xu hướng mua sắm số và sản phẩm theo phong cách sống.`,
      `- **Sức cầu (Demand — Proxy)**: Thu nhập bình quân **${incomeText}**, chỉ số EBI **${ebiText}** đóng vai trò chỉ báo đại diện cho khả năng chi trả và mức độ sẵn sàng TMĐT.`,
      `- **Hành vi (Behavior)**: Tần suất mua sắm trực tuyến **${ordersText}** với giá trị đơn trung bình **${aovText}**.`,
      ``,
      `## 3. Ngành hàng & Phân khúc ưu tiên`,
      topCategoriesBullets,
      ``,
      `## 4. Hạ tầng Logistics, Cạnh tranh & Điểm vị trí`,
      `- **Kho bãi / Bưu cục (Lớp 4)**: **${logisticsText}**${!poi.hasPoiCoverage ? ' (ngoài phạm vi dữ liệu POI mẫu)' : ''}.`,
      `- **TTTM / Siêu thị cạnh tranh (Lớp 4)**: **${retailText}**${!poi.hasPoiCoverage ? ' (ngoài phạm vi dữ liệu POI mẫu)' : ''}.`,
      siteSection,
      ``,
      `## 5. Khuyến nghị hành động & Danh mục cần khảo sát thực địa`,
      ...scenarioActionLines,
    ].join('\n');
  }

  return [
    `## 1. Executive Summary`,
    `- **Region**: ${regionContext.name} (${regionContext.code}, tier \`${regionContext.level}\`) — **Scenario**: ${label}.`,
    `- **Scale & Demand Proxies**: Population **${popText}**, density **${densityText}**, EBI **${ebiText}**, AOV **${aovText}**.`,
    `- ${confidence}`,
    ``,
    `## 2. Market Evaluation (Needs – Wants – Demand – Behavior)`,
    `- **Needs**: Population of **${popText}** and urbanization rate of **${urbanText}** establish baseline consumer scale (macro scale indicator, not 1:1 online demand).`,
    `- **Wants**: Gen Z (18–25) share at **${genZText}** and working-age (26–45) at **${workingText}** shape preference for digital-first brands and convenience.`,
    `- **Demand (Proxies)**: Average monthly income of **${incomeText}** and EBI score of **${ebiText}** serve as quantitative demand proxies for online purchasing power.`,
    `- **Behavior**: Observed order frequency of **${ordersText}** with an average order value of **${aovText}**.`,
    ``,
    `## 3. Priority Segments & Product Categories`,
    topCategoriesBullets,
    ``,
    `## 4. Logistics Infrastructure, Competition & Site Score`,
    `- **Logistics Hubs / Post Offices (Layer 4)**: **${logisticsText}**${!poi.hasPoiCoverage ? ' (outside demo POI dataset coverage)' : ''}.`,
    `- **Competing Malls / Supermarkets (Layer 4)**: **${retailText}**${!poi.hasPoiCoverage ? ' (outside demo POI dataset coverage)' : ''}.`,
    siteSection,
    ``,
    `## 5. Actionable Recommendations & Field-Verification Checklist`,
    ...scenarioActionLines,
  ].join('\n');
}
