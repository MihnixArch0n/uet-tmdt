import type { Language } from '@/lib/i18n/translations';
import {
  getCompanyIndustryLabel,
  getPoiCategoryLabel,
  getRoadClassLabel,
} from '@/lib/i18n/categoryTranslations';
import {
  formatMetricOrMissing,
  getScenarioLabel,
  noDataLabel,
} from '@/lib/ai/format';
import type {
  BusinessScenario,
  ConsultationRegionContext,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
} from '@/types/market';

const fmt = formatMetricOrMissing;
const noData = noDataLabel;

/**
 * Deterministic structured Markdown strategic report grounded in all 6 active GIS layers.
 * Used by server (429/503) and client (offline/timeout) fallback paths.
 */
export function buildFallbackReport(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
}): string {
  const { language, scenario, regionContext, siteEvaluation } = params;
  const demo = regionContext.demographics;
  const companies = regionContext.companySummary;
  const pois = regionContext.poiSummary;
  const roads = regionContext.roadSummary;
  const label = getScenarioLabel(scenario, language, 'full');

  const areaText = fmt(regionContext.areaKm2 ?? demo.areaKm2 ?? null, language, ' km²');
  const popText = fmt(demo.population, language);
  const densityText = fmt(demo.density, language, language === 'vi' ? ' người/km²' : ' ppl/km²');
  const householdsText = fmt(demo.households, language);
  const genZText = fmt(demo.ageGroups?.genZ ?? null, language, '%');
  const workingText = fmt(demo.ageGroups?.workingAge ?? null, language, '%');
  const urbanText = fmt(demo.urbanizationRate, language, '%');
  const incomeText = fmt(demo.avgMonthlyIncome, language, ' VND');

  const topIndustries = [...ALL_COMPANY_INDUSTRIES]
    .map((ind) => ({ ind, count: companies.byIndustry[ind] ?? 0 }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const topIndustryText =
    topIndustries.length > 0
      ? topIndustries
          .map((item) => `${getCompanyIndustryLabel(item.ind, language)} (${item.count})`)
          .join(', ')
      : noData(language);

  const poiBullets = ALL_POI_CATEGORIES.map((cat) => {
    const count = pois.byCategory[cat] ?? 0;
    return `- **${getPoiCategoryLabel(cat, language)}**: **${count}**`;
  }).join('\n');

  const roadSummaryLine = ALL_ROAD_CLASSES.map(
    (cls) => `${getRoadClassLabel(cls, language)}: **${roads.byClass[cls] ?? 0}**`,
  ).join(' · ');

  const siteLine = siteEvaluation
    ? language === 'vi'
      ? siteEvaluation.isExclusionTriggered
        ? `- **Điểm vị trí 3 vòng (${siteEvaluation.radiusKm}km)**: **0/100** (**Kích hoạt ngưỡng loại trừ**). Dân số tiếp cận **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}** (< 5.000 người), **${siteEvaluation.companyCount}** doanh nghiệp, **${siteEvaluation.roadLengthKm.toFixed(2)} km** đường (${siteEvaluation.roadSegmentsCount} đoạn), **${siteEvaluation.logisticsHubCount}** logistics, **${siteEvaluation.competitorCount}** bán lẻ. Khuyến nghị dời ghim sang khu vực đông dân hơn.`
        : `- **Điểm vị trí 3 vòng (${siteEvaluation.radiusKm}km)**: **${siteEvaluation.suitabilityScore}/100**, dân số tiếp cận **~${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, **${siteEvaluation.companyCount}** doanh nghiệp (${siteEvaluation.businessDensity.toFixed(2)} DN/km²), **${siteEvaluation.roadLengthKm.toFixed(2)} km** đường (${siteEvaluation.roadSegmentsCount} đoạn), **${siteEvaluation.logisticsHubCount}** logistics, **${siteEvaluation.competitorCount}** bán lẻ.`
      : siteEvaluation.isExclusionTriggered
      ? `- **3-Ring Site Evaluation (${siteEvaluation.radiusKm}km)**: **0/100** (**Exclusion Threshold Triggered**). Reachable population is **${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}** (< 5,000), with **${siteEvaluation.companyCount}** companies, **${siteEvaluation.roadLengthKm.toFixed(2)} km** roads (${siteEvaluation.roadSegmentsCount} segments), **${siteEvaluation.logisticsHubCount}** logistics, and **${siteEvaluation.competitorCount}** retail competitors. Shift candidate pin toward denser urban wards.`
      : `- **3-Ring Site Evaluation (${siteEvaluation.radiusKm}km)**: **${siteEvaluation.suitabilityScore}/100**, reachable population **~${siteEvaluation.estimatedPopulation.toLocaleString('en-US')}**, **${siteEvaluation.companyCount}** companies (${siteEvaluation.businessDensity.toFixed(2)}/km²), **${siteEvaluation.roadLengthKm.toFixed(2)} km** roads (${siteEvaluation.roadSegmentsCount} segments), **${siteEvaluation.logisticsHubCount}** logistics, **${siteEvaluation.competitorCount}** retail.`
    : language === 'vi'
    ? `- Điểm vị trí 3 vòng đồng tâm: ${noData(language)} (chưa đính kèm ghim đánh giá).`
    : `- 3-Ring Site Evaluation: ${noData(language)} (no candidate pin attached).`;

  const actionLines = (() => {
    if (scenario === 'o2o_showroom') {
      return language === 'vi'
        ? [
            `- Định vị showroom O2O gắn với cụm doanh nghiệp hàng đầu (${topIndustryText}) và tệp thu nhập bình quân **${incomeText}**.`,
            `- Kiểm tra khả năng giao nhanh 2h dọc các tuyến đường trục chính (${roads.byClass.arterial ?? 0} đoạn) và ${pois.logisticsCount} điểm logistics hiện hữu.`,
            `- Khảo sát thực địa: chi phí thuê tầng trệt, chỗ đỗ xe máy giao nhận, giờ cấm tải và hiệu quả hiển thị mặt tiền.`,
          ]
        : [
            `- Position the O2O showroom near dominant company clusters (${topIndustryText}) and **${incomeText}** average monthly income.`,
            `- Validate 2-hour express fulfillment along arterial corridors (${roads.byClass.arterial ?? 0} segments) and ${pois.logisticsCount} logistics POIs.`,
            `- Field checks: street-level lease rate, courier staging space, truck curfew hours, and frontage visibility.`,
          ];
    }
    if (scenario === 'sme_retail') {
      return language === 'vi'
        ? [
            `- Tối ưu danh mục sản phẩm theo tỷ trọng Gen Z (**${genZText}**), lao động (**${workingText}**) và quy mô hộ gia đình (**${householdsText}**).`,
            `- Tận dụng lưu lượng tự nhiên từ F&B (**${pois.byCategory.fnb ?? 0}**), giáo dục (**${pois.byCategory.education ?? 0}**), du lịch (**${pois.byCategory.tourism_service ?? 0}**) trong khi tránh trùng trực tiếp với **${pois.retailCount}** điểm bán lẻ hiện hữu.`,
            `- Khảo sát thực địa: lưu lượng bộ hành giờ cao điểm, mức giá đối thủ lân cận và tiện ích gửi/nhận hàng.`,
          ]
        : [
            `- Tailor merchandising to Gen Z (**${genZText}**), working-age (**${workingText}**), and household base (**${householdsText}**).`,
            `- Capture footfall from F&B (**${pois.byCategory.fnb ?? 0}**), education (**${pois.byCategory.education ?? 0}**), and tourism (**${pois.byCategory.tourism_service ?? 0}**) while avoiding direct saturation against **${pois.retailCount}** retail POIs.`,
            `- Field checks: peak-hour footfall counts, neighbor price ladders, and parcel drop-off convenience.`,
          ];
    }
    return language === 'vi'
      ? [
          `- Đối chiếu mật độ doanh nghiệp (**${companies.totalCompanies}** DN) với **${pois.logisticsCount}** điểm logistics hiện hữu để chọn cụm thiếu hạ tầng giao nhận.`,
          `- Thiết kế đội xe phù hợp với cấu trúc mạng lưới đường **${roads.totalLengthKm.toFixed(1)} km** (${roadSummaryLine}).`,
          `- Khảo sát thực địa: bán kính quay đầu xe van/tải nhẹ, giờ cấm tải và chi phí mặt bằng kho trung chuyển.`,
        ]
      : [
          `- Contrast active business base (**${companies.totalCompanies}** firms) against **${pois.logisticsCount}** existing logistics POIs to pinpoint underserved zones.`,
          `- Right-size fleet mix to the **${roads.totalLengthKm.toFixed(1)} km** road network (${roadSummaryLine}).`,
          `- Field checks: van/truck turning radius, restriction hours, and transfer hub lease economics.`,
        ];
  })();

  if (language === 'vi') {
    return [
      `## 1. Tóm tắt điều hành`,
      `- **Phạm vi**: ${regionContext.name} (\`${regionContext.code}\`, cấp \`${regionContext.level}\`, diện tích **${areaText}**) — **Kịch bản**: ${label}.`,
      `- **Tổng quan 6 lớp**: Dân số **${popText}** | Đường **${roads.totalLengthKm.toFixed(1)} km** (${roads.totalSegments} đoạn) | POI **${pois.totalPois}** | Doanh nghiệp **${companies.totalCompanies}**.`,
      `- *Lưu ý nguồn dữ liệu*: Ranh giới hành chính & POI OSM là dữ liệu chính thức; đường giao thông, nhân khẩu phường, doanh nghiệp và POI bổ sung là dữ liệu mẫu đúng schema.`,
      ``,
      `## 2. Quy mô dân cư & Thu nhập (Lớp 1–2 & Lớp 5)`,
      `- Dân số **${popText}** (${densityText}), **${householdsText}** hộ gia đình, tỷ lệ đô thị hóa **${urbanText}**.`,
      `- Cơ cấu độ tuổi trọng tâm: Gen Z (18–25) **${genZText}**, độ tuổi lao động (26–45) **${workingText}**.`,
      `- Thu nhập bình quân/tháng: **${incomeText}**.`,
      ``,
      `## 3. Hệ sinh thái doanh nghiệp & POI (Lớp 4 & Lớp 6)`,
      `- **Doanh nghiệp (${companies.totalCompanies})**: Ngành dẫn đầu — ${topIndustryText}.`,
      poiBullets,
      ``,
      `## 4. Hạ tầng giao thông, Cạnh tranh & Điểm vị trí`,
      `- **Mạng lưới đường**: **${roads.totalLengthKm.toFixed(1)} km** trên **${roads.totalSegments}** đoạn (${roadSummaryLine}).`,
      siteLine,
      ``,
      `## 5. Khuyến nghị hành động & Danh mục khảo sát thực địa`,
      ...actionLines,
    ].join('\n');
  }

  return [
    `## 1. Executive Summary`,
    `- **Scope**: ${regionContext.name} (\`${regionContext.code}\`, \`${regionContext.level}\`, area **${areaText}**) — **Scenario**: ${label}.`,
    `- **6-Layer Snapshot**: Population **${popText}** | Roads **${roads.totalLengthKm.toFixed(1)} km** (${roads.totalSegments} segments) | POIs **${pois.totalPois}** | Companies **${companies.totalCompanies}**.`,
    `- *Data transparency*: Administrative boundaries & OSM POIs are official; roads, ward demographics, companies, and supplemental POIs are schema-matched mock datasets.`,
    ``,
    `## 2. Demographics & Purchasing Power (Layers 1–2 & 5)`,
    `- Population **${popText}** (${densityText}), **${householdsText}** households, urbanization **${urbanText}**.`,
    `- Target age cohorts: Gen Z (18–25) **${genZText}**, working-age (26–45) **${workingText}**.`,
    `- Average monthly income: **${incomeText}**.`,
    ``,
    `## 3. Business Ecosystem & POI Mix (Layers 4 & 6)`,
    `- **Companies (${companies.totalCompanies})**: Top industries — ${topIndustryText}.`,
    poiBullets,
    ``,
    `## 4. Road Access, Competition & Site Score`,
    `- **Road Network**: **${roads.totalLengthKm.toFixed(1)} km** across **${roads.totalSegments}** segments (${roadSummaryLine}).`,
    siteLine,
    ``,
    `## 5. Actionable Recommendations & Field-Verification Checklist`,
    ...actionLines,
  ].join('\n');
}
