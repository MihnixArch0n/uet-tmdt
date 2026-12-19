import type { Language } from './translations';

export const SITE_SCORING_PRESETS: Record<
  'balanced' | 'retail' | 'logistics' | 'tourism',
  {
    label: Record<Language, string>;
    weights: { wPop: number; wBiz: number; wLog: number; wRoad: number; wComp: number };
  }
> = {
  balanced: {
    label: { vi: 'Cân bằng', en: 'Balanced' },
    weights: { wPop: 0.3, wBiz: 0.25, wLog: 0.2, wRoad: 0.2, wComp: 0.15 },
  },
  retail: {
    label: { vi: 'Bán lẻ O2O', en: 'O2O Retail' },
    weights: { wPop: 0.4, wBiz: 0.2, wLog: 0.15, wRoad: 0.2, wComp: 0.2 },
  },
  logistics: {
    label: { vi: 'Kho vận & Giao nhận', en: 'Logistics Hub' },
    weights: { wPop: 0.2, wBiz: 0.25, wLog: 0.3, wRoad: 0.3, wComp: 0.1 },
  },
  tourism: {
    label: { vi: 'Du lịch & F&B', en: 'Tourism & F&B' },
    weights: { wPop: 0.25, wBiz: 0.3, wLog: 0.2, wRoad: 0.2, wComp: 0.15 },
  },
};

export const SITE_WEIGHT_LABELS: Record<
  'wPop' | 'wBiz' | 'wLog' | 'wRoad' | 'wComp',
  Record<Language, string>
> = {
  wPop: { vi: 'Dân số (P)', en: 'Population (P)' },
  wBiz: { vi: 'Doanh nghiệp (B)', en: 'Business Density (B)' },
  wLog: { vi: 'POI & Logistics (L)', en: 'POIs & Logistics (L)' },
  wRoad: { vi: 'Hạ tầng đường (R)', en: 'Road Access (R)' },
  wComp: { vi: 'Trừ cạnh tranh (C)', en: 'Competition Penalty (C)' },
};
