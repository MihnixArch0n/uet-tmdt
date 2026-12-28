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
  SiteComparisonPayload,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
} from '@/types/market';

const fmt = formatMetricOrMissing;
const noData = noDataLabel;

function formatSiteAddressLabel(site: SiteEvaluationPayload): string {
  const parts: string[] = [];
  if (site.resolvedAddress) parts.push(site.resolvedAddress);
  if (site.resolvedRegionName) parts.push(site.resolvedRegionName);
  if (parts.length > 0) return parts.join(' — ');
  return `[${site.center[0].toFixed(4)}, ${site.center[1].toFixed(4)}]`;
}

export function resolveSiteComparisonWinner(
  comparisonSites: SiteComparisonPayload,
): 'A' | 'B' | 'tie' {
  const { siteA, siteB } = comparisonSites;
  if (siteA.isExclusionTriggered && siteB.isExclusionTriggered) return 'tie';
  if (siteA.isExclusionTriggered) return 'B';
  if (siteB.isExclusionTriggered) return 'A';
  if (siteA.suitabilityScore > siteB.suitabilityScore) return 'A';
  if (siteB.suitabilityScore > siteA.suitabilityScore) return 'B';
  return 'tie';
}

function buildDataTransparencyLine(
  regionContext: ConsultationRegionContext,
  language: Language,
): string {
  const demoProv = regionContext.demographics.provenance;
  const roadProv = regionContext.roadSummary.provenance;
  const poiProv = regionContext.poiSummary.provenance;
  const companyProv = regionContext.companySummary.provenance;

  const allOfficial =
    demoProv === 'official' &&
    roadProv === 'official' &&
    poiProv === 'official' &&
    companyProv === 'official';

  if (allOfficial) {
    return language === 'vi'
      ? `- *Lưu ý nguồn dữ liệu*: Cả 6 lớp đều sử dụng dữ liệu thực chính thức (ranh giới hành chính NQ 1675/NQ-UBTVQH15, GSO 2025, đường giao thông & POI OSM kèm bản ghi xác minh, và doanh nghiệp đăng ký thuế chính thức).`
      : `- *Data transparency*: All 6 layers use official real data (NQ 1675/NQ-UBTVQH15 administrative boundaries, GSO 2025 demographics, OSM roads & POIs with verified records, and official tax-registry companies).`;
  }

  const entries =
    language === 'vi'
      ? [
          { prov: roadProv, label: 'đường giao thông' },
          { prov: poiProv, label: 'POI' },
          { prov: demoProv, label: 'nhân khẩu học' },
          { prov: companyProv, label: 'doanh nghiệp' },
        ]
      : [
          { prov: roadProv, label: 'roads' },
          { prov: poiProv, label: 'POIs' },
          { prov: demoProv, label: 'demographics' },
          { prov: companyProv, label: 'companies' },
        ];

  const officialLabels = entries
    .filter((entry) => entry.prov === 'official')
    .map((entry) => entry.label);
  const mockLabels = entries
    .filter((entry) => entry.prov === 'mock')
    .map((entry) => entry.label);
  const missingLabels = entries
    .filter((entry) => entry.prov === 'missing')
    .map((entry) => entry.label);

  const parts: string[] = [];
  if (language === 'vi') {
    if (officialLabels.length > 0) {
      parts.push(`dữ liệu chính thức: ${officialLabels.join(', ')}`);
    }
    if (mockLabels.length > 0) {
      parts.push(`dữ liệu mẫu đúng schema: ${mockLabels.join(', ')}`);
    }
    if (missingLabels.length > 0) {
      parts.push(`chưa có dữ liệu: ${missingLabels.join(', ')}`);
    }
    return `- *Lưu ý nguồn dữ liệu*: Ranh giới hành chính là dữ liệu chính thức; ${parts.join('; ')}.`;
  }

  if (officialLabels.length > 0) {
    parts.push(`official: ${officialLabels.join(', ')}`);
  }
  if (mockLabels.length > 0) {
    parts.push(`schema-matched mock: ${mockLabels.join(', ')}`);
  }
  if (missingLabels.length > 0) {
    parts.push(`missing: ${missingLabels.join(', ')}`);
  }
  return `- *Data transparency*: Administrative boundaries are official; ${parts.join('; ')}.`;
}

function formatRegionLevelLabel(
  level: ConsultationRegionContext['level'],
  language: Language,
): string {
  if (level === 'province') {
    return language === 'vi' ? 'tỉnh/TP' : 'province';
  }
  return language === 'vi' ? 'phường/xã' : 'ward';
}

export function buildSiteComparisonMarkdown(
  comparisonSites: SiteComparisonPayload,
  language: Language,
): string {
  const { siteA, siteB } = comparisonSites;
  const numberLocale = language === 'vi' ? 'vi-VN' : 'en-US';
  const winner = resolveSiteComparisonWinner(comparisonSites);
  const labelA = formatSiteAddressLabel(siteA);
  const labelB = formatSiteAddressLabel(siteB);
  const scoreDiff = Math.abs(siteA.suitabilityScore - siteB.suitabilityScore);

  const scoreCell = (site: SiteEvaluationPayload) =>
    site.isExclusionTriggered
      ? language === 'vi'
        ? `**0/100** (Loại trừ < 5.000 dân)`
        : `**0/100** (Excluded < 5,000 pop)`
      : `**${site.suitabilityScore}/100**`;

  if (language === 'vi') {
    let recommendation: string;
    if (siteA.isExclusionTriggered && siteB.isExclusionTriggered) {
      recommendation = `**Kết luận so sánh**: Cả **Vị trí A** và **Vị trí B** đều bị **loại trừ** do dân số tiếp cận dưới 5.000 người (điểm 0/100). Khuyến nghị khảo sát và dời ghim sang các phường trung tâm có mật độ dân cư và doanh nghiệp cao hơn.`;
    } else if (winner === 'A') {
      recommendation = siteB.isExclusionTriggered
        ? `**Khuyến nghị ưu tiên: Vị trí A (${labelA})** — đạt **${siteA.suitabilityScore}/100**, trong khi Vị trí B bị loại trừ (< 5.000 dân tiếp cận).`
        : `**Khuyến nghị ưu tiên: Vị trí A (${labelA})** — vượt Vị trí B **+${scoreDiff}** điểm (**${siteA.suitabilityScore}** vs **${siteB.suitabilityScore}/100**), dân số **~${siteA.estimatedPopulation.toLocaleString(numberLocale)}** và **${siteA.companyCount.toLocaleString(numberLocale)}** doanh nghiệp trong bán kính ${siteA.radiusKm}km.`;
    } else if (winner === 'B') {
      recommendation = siteA.isExclusionTriggered
        ? `**Khuyến nghị ưu tiên: Vị trí B (${labelB})** — đạt **${siteB.suitabilityScore}/100**, trong khi Vị trí A bị loại trừ (< 5.000 dân tiếp cận).`
        : `**Khuyến nghị ưu tiên: Vị trí B (${labelB})** — vượt Vị trí A **+${scoreDiff}** điểm (**${siteB.suitabilityScore}** vs **${siteA.suitabilityScore}/100**), dân số **~${siteB.estimatedPopulation.toLocaleString(numberLocale)}** và **${siteB.companyCount.toLocaleString(numberLocale)}** doanh nghiệp trong bán kính ${siteB.radiusKm}km.`;
    } else {
      recommendation = `**Kết luận so sánh**: Vị trí A và Vị trí B **hòa điểm** (**${siteA.suitabilityScore}/100**). Cân nhắc lựa chọn theo mức cạnh tranh bán lẻ (**${siteA.competitorCount.toLocaleString(numberLocale)}** vs **${siteB.competitorCount.toLocaleString(numberLocale)}**), hạ tầng đường (**${siteA.roadLengthKm.toFixed(1)}** vs **${siteB.roadLengthKm.toFixed(1)} km**) và chi phí thuê thực tế.`;
    }

    return [
      `### So sánh ứng viên: Vị trí A vs Vị trí B`,
      `| Tiêu chí | Vị trí A | Vị trí B |`,
      `| :--- | :--- | :--- |`,
      `| Địa chỉ / Khu vực | ${labelA} | ${labelB} |`,
      `| Điểm phù hợp | ${scoreCell(siteA)} | ${scoreCell(siteB)} |`,
      `| Dân số tiếp cận (${siteA.radiusKm}km) | ~${siteA.estimatedPopulation.toLocaleString(numberLocale)} | ~${siteB.estimatedPopulation.toLocaleString(numberLocale)} |`,
      `| Doanh nghiệp (Mật độ) | ${siteA.companyCount.toLocaleString(numberLocale)} (${siteA.businessDensity.toFixed(2)} DN/km²) | ${siteB.companyCount.toLocaleString(numberLocale)} (${siteB.businessDensity.toFixed(2)} DN/km²) |`,
      `| Mạng lưới đường | ${siteA.roadLengthKm.toFixed(2)} km (${siteA.roadSegmentsCount.toLocaleString(numberLocale)} đoạn) | ${siteB.roadLengthKm.toFixed(2)} km (${siteB.roadSegmentsCount.toLocaleString(numberLocale)} đoạn) |`,
      `| Điểm Logistics | ${siteA.logisticsHubCount.toLocaleString(numberLocale)} | ${siteB.logisticsHubCount.toLocaleString(numberLocale)} |`,
      `| Bán lẻ cạnh tranh | ${siteA.competitorCount.toLocaleString(numberLocale)} | ${siteB.competitorCount.toLocaleString(numberLocale)} |`,
      ``,
      recommendation,
    ].join('\n');
  }

  let recommendation: string;
  if (siteA.isExclusionTriggered && siteB.isExclusionTriggered) {
    recommendation = `**Comparison Verdict**: BOTH **Site A** and **Site B** are **excluded** because reachable population is below 5,000 (score 0/100). Shift candidate pins toward denser urban wards.`;
  } else if (winner === 'A') {
    recommendation = siteB.isExclusionTriggered
      ? `**Recommended Winner: Site A (${labelA})** — scores **${siteA.suitabilityScore}/100**, whereas Site B is excluded (< 5,000 reachable pop).`
      : `**Recommended Winner: Site A (${labelA})** — leads Site B by **+${scoreDiff}** points (**${siteA.suitabilityScore}** vs **${siteB.suitabilityScore}/100**), with **~${siteA.estimatedPopulation.toLocaleString(numberLocale)}** reachable pop and **${siteA.companyCount.toLocaleString(numberLocale)}** companies inside ${siteA.radiusKm}km.`;
  } else if (winner === 'B') {
    recommendation = siteA.isExclusionTriggered
      ? `**Recommended Winner: Site B (${labelB})** — scores **${siteB.suitabilityScore}/100**, whereas Site A is excluded (< 5,000 reachable pop).`
      : `**Recommended Winner: Site B (${labelB})** — leads Site A by **+${scoreDiff}** points (**${siteB.suitabilityScore}** vs **${siteA.suitabilityScore}/100**), with **~${siteB.estimatedPopulation.toLocaleString(numberLocale)}** reachable pop and **${siteB.companyCount.toLocaleString(numberLocale)}** companies inside ${siteB.radiusKm}km.`;
  } else {
    recommendation = `**Comparison Verdict**: Site A and Site B are **tied** at **${siteA.suitabilityScore}/100**. Break the tie using retail saturation (**${siteA.competitorCount.toLocaleString(numberLocale)}** vs **${siteB.competitorCount.toLocaleString(numberLocale)}**), road access (**${siteA.roadLengthKm.toFixed(1)}** vs **${siteB.roadLengthKm.toFixed(1)} km**), and field lease quotes.`;
  }

  return [
    `### Candidate Comparison: Site A vs Site B`,
    `| Metric | Site A | Site B |`,
    `| :--- | :--- | :--- |`,
    `| Address / Area | ${labelA} | ${labelB} |`,
    `| Suitability Score | ${scoreCell(siteA)} | ${scoreCell(siteB)} |`,
    `| Reachable Pop (${siteA.radiusKm}km) | ~${siteA.estimatedPopulation.toLocaleString(numberLocale)} | ~${siteB.estimatedPopulation.toLocaleString(numberLocale)} |`,
    `| Companies (Density) | ${siteA.companyCount.toLocaleString(numberLocale)} (${siteA.businessDensity.toFixed(2)}/km²) | ${siteB.companyCount.toLocaleString(numberLocale)} (${siteB.businessDensity.toFixed(2)}/km²) |`,
    `| Road Access | ${siteA.roadLengthKm.toFixed(2)} km (${siteA.roadSegmentsCount.toLocaleString(numberLocale)} segments) | ${siteB.roadLengthKm.toFixed(2)} km (${siteB.roadSegmentsCount.toLocaleString(numberLocale)} segments) |`,
    `| Logistics POIs | ${siteA.logisticsHubCount.toLocaleString(numberLocale)} | ${siteB.logisticsHubCount.toLocaleString(numberLocale)} |`,
    `| Retail Competitors | ${siteA.competitorCount.toLocaleString(numberLocale)} | ${siteB.competitorCount.toLocaleString(numberLocale)} |`,
    ``,
    recommendation,
  ].join('\n');
}

/**
 * Deterministic structured Markdown strategic report grounded in all 6 active GIS layers.
 * Used by server (429/503) and client (offline/timeout) fallback paths.
 */
export function buildFallbackReport(params: {
  language: Language;
  scenario: BusinessScenario;
  regionContext: ConsultationRegionContext;
  siteEvaluation: SiteEvaluationPayload | null;
  comparisonSites?: SiteComparisonPayload | null;
}): string {
  const { language, scenario, regionContext, siteEvaluation, comparisonSites } = params;
  const demo = regionContext.demographics;
  const companies = regionContext.companySummary;
  const pois = regionContext.poiSummary;
  const roads = regionContext.roadSummary;
  const label = getScenarioLabel(scenario, language, 'full');

  const numberLocale = language === 'vi' ? 'vi-VN' : 'en-US';
  const currency = language === 'vi' ? 'VNĐ' : 'VND';
  const levelLabel = formatRegionLevelLabel(regionContext.level, language);
  const dataTransparencyLine = buildDataTransparencyLine(regionContext, language);

  const areaText = fmt(regionContext.areaKm2 ?? demo.areaKm2 ?? null, language, ' km²');
  const popText = fmt(demo.population, language);
  const densityText = fmt(demo.density, language, language === 'vi' ? ' người/km²' : ' ppl/km²');
  const householdsText = fmt(demo.households, language);
  const age0To14Text = fmt(demo.ageGroups?.age0To14 ?? null, language, '%');
  const workingText = fmt(demo.ageGroups?.age15To64 ?? null, language, '%');
  const age65PlusText = fmt(demo.ageGroups?.age65Plus ?? null, language, '%');
  const urbanText = fmt(demo.urbanizationRate, language, '%');
  const incomeText = fmt(demo.avgMonthlyIncome, language, ` ${currency}`);

  const topIndustries = [...ALL_COMPANY_INDUSTRIES]
    .map((ind) => ({ ind, count: companies.byIndustry[ind] ?? 0 }))
    .filter((item) => item.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const topIndustryText =
    topIndustries.length > 0
      ? topIndustries
          .map(
            (item) =>
              `${getCompanyIndustryLabel(item.ind, language)} (${item.count.toLocaleString(numberLocale)})`,
          )
          .join(', ')
      : noData(language);

  const poiBullets = ALL_POI_CATEGORIES.map((cat) => {
    const count = pois.byCategory[cat] ?? 0;
    return `- **${getPoiCategoryLabel(cat, language)}**: **${count.toLocaleString(numberLocale)}**`;
  }).join('\n');

  const roadSummaryLine = ALL_ROAD_CLASSES.map(
    (cls) =>
      `${getRoadClassLabel(cls, language)}: **${(roads.byClass[cls] ?? 0).toLocaleString(numberLocale)}**`,
  ).join(' · ');

  const siteAddressSuffix = siteEvaluation?.resolvedAddress
    ? language === 'vi'
      ? ` — Địa chỉ: **${siteEvaluation.resolvedAddress}**${siteEvaluation.resolvedRegionName ? ` (${siteEvaluation.resolvedRegionName})` : ''}`
      : ` — Address: **${siteEvaluation.resolvedAddress}**${siteEvaluation.resolvedRegionName ? ` (${siteEvaluation.resolvedRegionName})` : ''}`
    : siteEvaluation?.resolvedRegionName
    ? language === 'vi'
      ? ` — Khu vực: **${siteEvaluation.resolvedRegionName}**`
      : ` — Area: **${siteEvaluation.resolvedRegionName}**`
    : '';

  const siteLine = siteEvaluation
    ? language === 'vi'
      ? siteEvaluation.isExclusionTriggered
        ? `- **Điểm vị trí 3 vòng (${siteEvaluation.radiusKm}km)${siteAddressSuffix}**: **0/100** (**Kích hoạt ngưỡng loại trừ**). Dân số tiếp cận **${siteEvaluation.estimatedPopulation.toLocaleString(numberLocale)}** (< 5.000 người), **${siteEvaluation.companyCount.toLocaleString(numberLocale)}** doanh nghiệp, **${siteEvaluation.roadLengthKm.toFixed(2)} km** đường (${siteEvaluation.roadSegmentsCount.toLocaleString(numberLocale)} đoạn), **${siteEvaluation.logisticsHubCount.toLocaleString(numberLocale)}** logistics, **${siteEvaluation.competitorCount.toLocaleString(numberLocale)}** bán lẻ. Khuyến nghị dời ghim sang khu vực đông dân hơn.`
        : `- **Điểm vị trí 3 vòng (${siteEvaluation.radiusKm}km)${siteAddressSuffix}**: **${siteEvaluation.suitabilityScore}/100**, dân số tiếp cận **~${siteEvaluation.estimatedPopulation.toLocaleString(numberLocale)}**, **${siteEvaluation.companyCount.toLocaleString(numberLocale)}** doanh nghiệp (${siteEvaluation.businessDensity.toFixed(2)} DN/km²), **${siteEvaluation.roadLengthKm.toFixed(2)} km** đường (${siteEvaluation.roadSegmentsCount.toLocaleString(numberLocale)} đoạn), **${siteEvaluation.logisticsHubCount.toLocaleString(numberLocale)}** logistics, **${siteEvaluation.competitorCount.toLocaleString(numberLocale)}** bán lẻ.`
      : siteEvaluation.isExclusionTriggered
      ? `- **3-Ring Site Evaluation (${siteEvaluation.radiusKm}km)${siteAddressSuffix}**: **0/100** (**Exclusion Threshold Triggered**). Reachable population is **${siteEvaluation.estimatedPopulation.toLocaleString(numberLocale)}** (< 5,000), with **${siteEvaluation.companyCount.toLocaleString(numberLocale)}** companies, **${siteEvaluation.roadLengthKm.toFixed(2)} km** roads (${siteEvaluation.roadSegmentsCount.toLocaleString(numberLocale)} segments), **${siteEvaluation.logisticsHubCount.toLocaleString(numberLocale)}** logistics, and **${siteEvaluation.competitorCount.toLocaleString(numberLocale)}** retail competitors. Shift candidate pin toward denser urban wards.`
      : `- **3-Ring Site Evaluation (${siteEvaluation.radiusKm}km)${siteAddressSuffix}**: **${siteEvaluation.suitabilityScore}/100**, reachable population **~${siteEvaluation.estimatedPopulation.toLocaleString(numberLocale)}**, **${siteEvaluation.companyCount.toLocaleString(numberLocale)}** companies (${siteEvaluation.businessDensity.toFixed(2)}/km²), **${siteEvaluation.roadLengthKm.toFixed(2)} km** roads (${siteEvaluation.roadSegmentsCount.toLocaleString(numberLocale)} segments), **${siteEvaluation.logisticsHubCount.toLocaleString(numberLocale)}** logistics, **${siteEvaluation.competitorCount.toLocaleString(numberLocale)}** retail.`
    : language === 'vi'
    ? `- Điểm vị trí 3 vòng đồng tâm: ${noData(language)} (chưa đính kèm ghim đánh giá).`
    : `- 3-Ring Site Evaluation: ${noData(language)} (no candidate pin attached).`;

  const comparisonBlock = comparisonSites
    ? `\n\n${buildSiteComparisonMarkdown(comparisonSites, language)}`
    : '';

  const actionLines = (() => {
    if (scenario === 'o2o_showroom') {
      return language === 'vi'
        ? [
            `- Định vị showroom O2O gắn với cụm doanh nghiệp hàng đầu (${topIndustryText}) và tệp thu nhập bình quân **${incomeText}**.`,
            `- Kiểm tra khả năng giao nhanh 2h dọc các tuyến đường trục chính (${(roads.byClass.arterial ?? 0).toLocaleString(numberLocale)} đoạn) và ${pois.logisticsCount.toLocaleString(numberLocale)} điểm logistics hiện hữu.`,
            `- Khảo sát thực địa: chi phí thuê tầng trệt, chỗ đỗ xe máy giao nhận, giờ cấm tải và hiệu quả hiển thị mặt tiền.`,
          ]
        : [
            `- Position the O2O showroom near dominant company clusters (${topIndustryText}) and **${incomeText}** average monthly income.`,
            `- Validate 2-hour express fulfillment along arterial corridors (${(roads.byClass.arterial ?? 0).toLocaleString(numberLocale)} segments) and ${pois.logisticsCount.toLocaleString(numberLocale)} logistics POIs.`,
            `- Field checks: street-level lease rate, courier staging space, truck curfew hours, and frontage visibility.`,
          ];
    }
    if (scenario === 'sme_retail') {
      return language === 'vi'
        ? [
            `- Tối ưu danh mục sản phẩm theo tỷ trọng nhóm tuổi lao động 15–64 (**${workingText}**), nhóm trẻ 0–14 (**${age0To14Text}**), nhóm 65+ (**${age65PlusText}**) và quy mô hộ gia đình (**${householdsText}**).`,
            `- Tận dụng lưu lượng tự nhiên từ F&B (**${(pois.byCategory.fnb ?? 0).toLocaleString(numberLocale)}**), giáo dục (**${(pois.byCategory.education ?? 0).toLocaleString(numberLocale)}**), du lịch (**${(pois.byCategory.tourism_service ?? 0).toLocaleString(numberLocale)}**) trong khi tránh trùng trực tiếp với **${pois.retailCount.toLocaleString(numberLocale)}** điểm bán lẻ hiện hữu.`,
            `- Khảo sát thực địa: lưu lượng bộ hành giờ cao điểm, mức giá đối thủ lân cận và tiện ích gửi/nhận hàng.`,
          ]
        : [
            `- Tailor merchandising to the 15–64 working-age cohort (**${workingText}**), youth 0–14 (**${age0To14Text}**), seniors 65+ (**${age65PlusText}**), and household base (**${householdsText}**).`,
            `- Capture footfall from F&B (**${(pois.byCategory.fnb ?? 0).toLocaleString(numberLocale)}**), education (**${(pois.byCategory.education ?? 0).toLocaleString(numberLocale)}**), and tourism (**${(pois.byCategory.tourism_service ?? 0).toLocaleString(numberLocale)}**) while avoiding direct saturation against **${pois.retailCount.toLocaleString(numberLocale)}** retail POIs.`,
            `- Field checks: peak-hour footfall counts, neighbor price ladders, and parcel drop-off convenience.`,
          ];
    }
    return language === 'vi'
      ? [
          `- Đối chiếu mật độ doanh nghiệp (**${companies.totalCompanies.toLocaleString(numberLocale)}** DN) với **${pois.logisticsCount.toLocaleString(numberLocale)}** điểm logistics hiện hữu để chọn cụm thiếu hạ tầng giao nhận.`,
          `- Thiết kế đội xe phù hợp với cấu trúc mạng lưới đường **${roads.totalLengthKm.toFixed(1)} km** (${roadSummaryLine}).`,
          `- Khảo sát thực địa: bán kính quay đầu xe van/tải nhẹ, giờ cấm tải và chi phí mặt bằng kho trung chuyển.`,
        ]
      : [
          `- Contrast active business base (**${companies.totalCompanies.toLocaleString(numberLocale)}** firms) against **${pois.logisticsCount.toLocaleString(numberLocale)}** existing logistics POIs to pinpoint underserved zones.`,
          `- Right-size fleet mix to the **${roads.totalLengthKm.toFixed(1)} km** road network (${roadSummaryLine}).`,
          `- Field checks: van/truck turning radius, restriction hours, and transfer hub lease economics.`,
        ];
  })();

  if (language === 'vi') {
    return [
      `## 1. Tóm tắt điều hành`,
      `- **Phạm vi**: ${regionContext.name} (\`${regionContext.code}\`, cấp ${levelLabel}, diện tích **${areaText}**) — **Kịch bản**: ${label}.`,
      `- **Tổng quan 6 lớp**: Dân số **${popText}** | Đường **${roads.totalLengthKm.toFixed(1)} km** (${roads.totalSegments.toLocaleString(numberLocale)} đoạn) | POI **${pois.totalPois.toLocaleString(numberLocale)}** | Doanh nghiệp **${companies.totalCompanies.toLocaleString(numberLocale)}**.`,
      dataTransparencyLine,
      ``,
      `## 2. Quy mô dân cư & Thu nhập (Lớp 1–2 & Lớp 5)`,
      `- Dân số **${popText}** (${densityText}), **${householdsText}** hộ gia đình, tỷ lệ đô thị hóa **${urbanText}**.`,
      `- Cơ cấu nhóm tuổi (NSO): 0–14 tuổi **${age0To14Text}**, 15–64 tuổi **${workingText}**, 65+ tuổi **${age65PlusText}**.`,
      `- Thu nhập bình quân/tháng: **${incomeText}**.`,
      ``,
      `## 3. Hệ sinh thái doanh nghiệp & POI (Lớp 4 & Lớp 6)`,
      `- **Doanh nghiệp (${companies.totalCompanies.toLocaleString(numberLocale)})**: Ngành dẫn đầu — ${topIndustryText}.`,
      poiBullets,
      ``,
      `## 4. Hạ tầng giao thông, Cạnh tranh & Điểm vị trí`,
      `- **Mạng lưới đường**: **${roads.totalLengthKm.toFixed(1)} km** trên **${roads.totalSegments.toLocaleString(numberLocale)}** đoạn (${roadSummaryLine}).`,
      `${siteLine}${comparisonBlock}`,
      ``,
      `## 5. Khuyến nghị hành động & Danh mục khảo sát thực địa`,
      ...actionLines,
    ].join('\n');
  }

  return [
    `## 1. Executive Summary`,
    `- **Scope**: ${regionContext.name} (\`${regionContext.code}\`, ${levelLabel}, area **${areaText}**) — **Scenario**: ${label}.`,
    `- **6-Layer Snapshot**: Population **${popText}** | Roads **${roads.totalLengthKm.toFixed(1)} km** (${roads.totalSegments.toLocaleString(numberLocale)} segments) | POIs **${pois.totalPois.toLocaleString(numberLocale)}** | Companies **${companies.totalCompanies.toLocaleString(numberLocale)}**.`,
    dataTransparencyLine,
    ``,
    `## 2. Demographics & Purchasing Power (Layers 1–2 & 5)`,
    `- Population **${popText}** (${densityText}), **${householdsText}** households, urbanization **${urbanText}**.`,
    `- Age structure (NSO): 0–14 yrs **${age0To14Text}**, 15–64 yrs **${workingText}**, 65+ yrs **${age65PlusText}**.`,
    `- Average monthly income: **${incomeText}**.`,
    ``,
    `## 3. Business Ecosystem & POI Mix (Layers 4 & 6)`,
    `- **Companies (${companies.totalCompanies.toLocaleString(numberLocale)})**: Top industries — ${topIndustryText}.`,
    poiBullets,
    ``,
    `## 4. Road Access, Competition & Site Score`,
    `- **Road Network**: **${roads.totalLengthKm.toFixed(1)} km** across **${roads.totalSegments.toLocaleString(numberLocale)}** segments (${roadSummaryLine}).`,
    `${siteLine}${comparisonBlock}`,
    ``,
    `## 5. Actionable Recommendations & Field-Verification Checklist`,
    ...actionLines,
  ].join('\n');
}
