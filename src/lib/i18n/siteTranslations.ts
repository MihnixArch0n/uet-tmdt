import type { PoiCategory } from '@/types/market';
import type { SitePresetId } from '@/types/site-selection';

export interface SiteSelectionDictionary {
  panelTitle: string;
  radiusBadge: string;
  suitabilityScore: string;
  exclusionBadge: string;
  exclusionNotice: string;
  resolvedRegion: string;
  nationalFallback: string;
  offshoreLocation: string;
  estPopulation3km: string;
  logisticsCount3km: string;
  competitorCount3km: string;
  ringBreakdownTitle: string;
  ringHeaders: {
    ring: string;
    population: string;
    logistics: string;
    retail: string;
  };
  ringLabels: {
    1: string;
    2: string;
    3: string;
  };
  normalizedTitle: string;
  factors: {
    population: string;
    ebi: string;
    logistics: string;
    competition: string;
  };
  presetsTitle: string;
  presets: Record<SitePresetId, string>;
  weightsTitle: string;
  resetWeights: string;
  weightLabels: {
    population: string;
    ebi: string;
    logistics: string;
    competition: string;
  };
  findingsTitle: string;
  analyzeWithAi: string;
  clearSite: string;
  clickHint: string;
  poiPopup: {
    logisticsGroup: string;
    retailGroup: string;
    brand: string;
    address: string;
    regionCode: string;
    evaluateHere: string;
    categories: Record<PoiCategory, string>;
  };
}

export const siteTranslations: Record<'vi' | 'en', SiteSelectionDictionary> = {
  vi: {
    panelTitle: 'Đánh Giá Vị Trí Vòng Đồng Tâm',
    radiusBadge: '0–3 km',
    suitabilityScore: 'Điểm phù hợp tổng hợp',
    exclusionBadge: 'Bị loại (< 5.000 dân)',
    exclusionNotice:
      'Dân số tiếp cận trong bán kính 3km dưới ngưỡng tối thiểu 5.000 người. Điểm vị trí tự động bằng 0.',
    resolvedRegion: 'Khu vực tham chiếu',
    nationalFallback: 'Trung bình toàn quốc',
    offshoreLocation: 'Ngoài phạm vi dân cư / vùng biển',
    estPopulation3km: 'Dân số 3km',
    logisticsCount3km: 'Kho / Bưu cục',
    competitorCount3km: 'Đối thủ bán lẻ',
    ringBreakdownTitle: 'Phân tách 3 vòng đồng tâm',
    ringHeaders: {
      ring: 'Vòng',
      population: 'Dân số',
      logistics: 'Kho vận',
      retail: 'Bán lẻ',
    },
    ringLabels: {
      1: '0–1 km (Lõi)',
      2: '1–2 km (Cận)',
      3: '2–3 km (Ngoại)',
    },
    normalizedTitle: 'Chỉ số chuẩn hóa Min-Max [0–100]',
    factors: {
      population: 'Sức cầu dân số (D)',
      ebi: 'Sẵn sàng TMĐT (E)',
      logistics: 'Tiếp cận Logistics (L)',
      competition: 'Áp lực cạnh tranh (C)',
    },
    presetsTitle: 'Kịch bản trọng số',
    presets: {
      default: 'Mặc định',
      o2o_showroom: 'Showroom O2O',
      last_mile_logistics: 'Trạm Logistics',
      custom: 'Tùy chỉnh',
    },
    weightsTitle: 'Tinh chỉnh trọng số mô hình',
    resetWeights: 'Mặc định',
    weightLabels: {
      population: 'w1 · Dân số',
      ebi: 'w2 · Chỉ số EBI',
      logistics: 'w3 · Logistics',
      competition: 'w4 · Phạt cạnh tranh',
    },
    findingsTitle: 'Nhận định định lượng',
    analyzeWithAi: 'Phân tích với Cố Vấn AI',
    clearSite: 'Xóa điểm chọn',
    clickHint: 'Nhấp bất kỳ vị trí nào trên bản đồ để chấm điểm mới.',
    poiPopup: {
      logisticsGroup: 'Hạ tầng Logistics',
      retailGroup: 'Điểm bán lẻ',
      brand: 'Thương hiệu',
      address: 'Địa chỉ',
      regionCode: 'Mã vùng',
      evaluateHere: 'Đánh giá vị trí 3km tại đây',
      categories: {
        warehouse: 'Kho vận',
        post_office: 'Bưu cục',
        logistics_hub: 'Trung tâm Logistics',
        mall: 'TTTM',
        supermarket: 'Siêu thị',
      },
    },
  },
  en: {
    panelTitle: '3-Concentric-Ring Site Score',
    radiusBadge: '0–3 km',
    suitabilityScore: 'Composite Suitability Score',
    exclusionBadge: 'Excluded (< 5,000 pop)',
    exclusionNotice:
      'Total reachable population within 3km is below the 5,000 minimum threshold. Site suitability defaults to 0.',
    resolvedRegion: 'Reference Region',
    nationalFallback: 'National Baseline',
    offshoreLocation: 'Outside populated landmass',
    estPopulation3km: '3km Population',
    logisticsCount3km: 'Logistics POIs',
    competitorCount3km: 'Retail Competitors',
    ringBreakdownTitle: '3-Concentric-Ring Breakdown',
    ringHeaders: {
      ring: 'Ring',
      population: 'Pop.',
      logistics: 'Logistics',
      retail: 'Retail',
    },
    ringLabels: {
      1: '0–1 km (Core)',
      2: '1–2 km (Near)',
      3: '2–3 km (Outer)',
    },
    normalizedTitle: 'Min-Max Normalized Factors [0–100]',
    factors: {
      population: 'Population Demand (D)',
      ebi: 'E-Commerce EBI (E)',
      logistics: 'Logistics Access (L)',
      competition: 'Competition Penalty (C)',
    },
    presetsTitle: 'Scoring Scenario Presets',
    presets: {
      default: 'Balanced',
      o2o_showroom: 'O2O Showroom',
      last_mile_logistics: 'Last-Mile Hub',
      custom: 'Custom',
    },
    weightsTitle: 'Adjust Scoring Weights',
    resetWeights: 'Reset',
    weightLabels: {
      population: 'w1 · Population',
      ebi: 'w2 · EBI Index',
      logistics: 'w3 · Logistics',
      competition: 'w4 · Competition (-)',
    },
    findingsTitle: 'Quantitative Findings',
    analyzeWithAi: 'Analyze with AI Consultant',
    clearSite: 'Clear pin',
    clickHint: 'Click any point on the map to evaluate a candidate site.',
    poiPopup: {
      logisticsGroup: 'Logistics Infrastructure',
      retailGroup: 'Retail Competitor',
      brand: 'Brand',
      address: 'Address',
      regionCode: 'Region Code',
      evaluateHere: 'Evaluate 3km Site Here',
      categories: {
        warehouse: 'Warehouse',
        post_office: 'Post Office',
        logistics_hub: 'Logistics Hub',
        mall: 'Shopping Mall',
        supermarket: 'Supermarket',
      },
    },
  },
};
