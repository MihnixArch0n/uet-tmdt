import type { Language } from '@/lib/i18n/translations';
import type { BusinessScenario } from '@/types/ai-consultant';

/**
 * Returns the localized label for missing / null quantitative metrics.
 */
export function noDataLabel(language: Language): string {
  return language === 'vi' ? 'Chưa có dữ liệu' : 'No data';
}

/**
 * Formats a nullable numeric metric with optional suffix, preserving null/NaN as "No data" / "Chưa có dữ liệu".
 */
export function formatMetricOrMissing(
  value: number | null | undefined,
  language: Language,
  suffix = ''
): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return noDataLabel(language);
  }
  const locale = language === 'vi' ? 'vi-VN' : 'en-US';
  return `${value.toLocaleString(locale)}${suffix}`;
}

/**
 * Returns localized display titles for each target business scenario.
 */
export function getScenarioLabel(
  scenario: BusinessScenario,
  language: Language,
  variant: 'full' | 'short' = 'full'
): string {
  if (variant === 'short') {
    if (language === 'vi') {
      if (scenario === 'o2o_showroom') return 'Showroom O2O / Trạm giao nhanh';
      if (scenario === 'sme_retail') return 'Chuỗi bán lẻ SME';
      return 'Logistics chặng cuối / Bưu cục';
    }
    if (scenario === 'o2o_showroom') return 'O2O Showroom / Express Hub';
    if (scenario === 'sme_retail') return 'SME Retail Chain';
    return 'Last-Mile Logistics / Transfer Hub';
  }

  if (language === 'vi') {
    if (scenario === 'o2o_showroom') return 'Showroom O2O / Trạm giao nhanh';
    if (scenario === 'sme_retail') return 'Chuỗi bán lẻ SME (Mỹ phẩm, Thời trang, FMCG)';
    return 'Vận hành Logistics chặng cuối / Bưu cục';
  }
  if (scenario === 'o2o_showroom') return 'O2O Showroom / Satellite Express Hub';
  if (scenario === 'sme_retail') return 'SME Retail Chain (Cosmetics, Fashion, FMCG)';
  return 'Last-Mile Logistics / Transfer Hub';
}

export interface CachedJsonLoaderOptions {
  fetcher?: (input: string) => Promise<Response>;
  skipOnServer?: boolean;
}

/**
 * Creates a deduplicated JSON loader that caches only successful responses and clears
 * in-flight state on HTTP/network failure so transient errors are never cached permanently.
 */
export function createCachedJsonLoader<T>(
  url: string,
  options: CachedJsonLoaderOptions = {}
): () => Promise<T | null> {
  const { fetcher, skipOnServer = true } = options;
  let cachedValue: T | null = null;
  let inFlightPromise: Promise<T | null> | null = null;

  return async (): Promise<T | null> => {
    if (skipOnServer && !fetcher && typeof window === 'undefined') {
      return null;
    }
    if (cachedValue !== null) {
      return cachedValue;
    }
    if (!inFlightPromise) {
      const doFetch = fetcher ?? ((target: string) => fetch(target));
      inFlightPromise = doFetch(url)
        .then(async (res) => {
          if (!res.ok) {
            return null;
          }
          const data = (await res.json()) as T | null;
          if (data !== null && data !== undefined) {
            cachedValue = data;
          }
          return data ?? null;
        })
        .catch(() => null)
        .finally(() => {
          inFlightPromise = null;
        });
    }
    return inFlightPromise;
  };
}
