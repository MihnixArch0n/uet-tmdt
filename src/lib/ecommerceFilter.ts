import type { AdminLevel, EcommerceMetric, FilterCriteria } from '@/types/market';
import {
  getMetricValue,
  inferAdminLevelFromCode,
  normalizeCategoryTag,
} from './ecommerceData';

export interface MarketFilterResult {
  matchedCodes: Set<string>;
  matchedCount: number;
  totalCount: number;
  matchingRecords: EcommerceMetric[];
}

function isFiniteBound(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * Returns true if any Layer 3 market filter criterion is actively constraining results.
 */
export function hasActiveMarketFilters(criteria: FilterCriteria): boolean {
  return (
    isFiniteBound(criteria.minEbi) ||
    isFiniteBound(criteria.maxEbi) ||
    isFiniteBound(criteria.minIncome) ||
    isFiniteBound(criteria.maxIncome) ||
    (Array.isArray(criteria.selectedCategories) && criteria.selectedCategories.length > 0) ||
    Boolean(criteria.selectedCategory?.trim())
  );
}

/**
 * Pure, unit-testable multi-criteria market filter engine.
 * Evaluates EBI range, Monthly Income range, and inclusive-OR product category tags.
 */
export function evaluateMarketFilters(
  recordsByCode: Record<string, EcommerceMetric>,
  adminLevel: AdminLevel | 'all',
  criteria: FilterCriteria
): MarketFilterResult {
  const scopedRecords = Object.values(recordsByCode).filter((rec) => {
    const level = inferAdminLevelFromCode(rec.code);
    if (level === 'country') return false;
    if (adminLevel === 'all') return true;
    return level === adminLevel;
  });

  const activeCategories = new Set<string>([
    ...(criteria.selectedCategories ?? []),
    ...(criteria.selectedCategory?.trim() ? [criteria.selectedCategory.trim()] : []),
  ]);

  const hasMinEbi = isFiniteBound(criteria.minEbi);
  const hasMaxEbi = isFiniteBound(criteria.maxEbi);
  const hasMinIncome = isFiniteBound(criteria.minIncome);
  const hasMaxIncome = isFiniteBound(criteria.maxIncome);

  const matchingRecords = scopedRecords.filter((rec) => {
    // 1. EBI range check (exclude null when EBI filter is active)
    if (hasMinEbi || hasMaxEbi) {
      const ebi = getMetricValue(rec, 'ebiScore');
      if (ebi === null) return false;
      if (hasMinEbi && ebi < criteria.minEbi!) return false;
      if (hasMaxEbi && ebi > criteria.maxEbi!) return false;
    }

    // 2. Average monthly income range check (exclude null when income filter is active)
    if (hasMinIncome || hasMaxIncome) {
      const income = getMetricValue(rec, 'avgMonthlyIncome');
      if (income === null) return false;
      if (hasMinIncome && income < criteria.minIncome!) return false;
      if (hasMaxIncome && income > criteria.maxIncome!) return false;
    }

    // 3. Multi-select product categories (inclusive OR)
    if (activeCategories.size > 0) {
      const categories = rec.topCategories ?? [];
      const regionTags = new Set(
        categories.map((cat) => normalizeCategoryTag(cat.category))
      );
      const rawNames = new Set(
        categories
          .map((cat) => (typeof cat.category === 'string' ? cat.category.trim().toLowerCase() : ''))
          .filter(Boolean)
      );
      let hasAny = false;
      for (const selected of activeCategories) {
        if (
          regionTags.has(selected as ReturnType<typeof normalizeCategoryTag>) ||
          rawNames.has(selected.toLowerCase())
        ) {
          hasAny = true;
          break;
        }
      }
      if (!hasAny) return false;
    }

    return true;
  });

  const matchedCodes = new Set(matchingRecords.map((r) => r.code));

  return {
    matchedCodes,
    matchedCount: matchingRecords.length,
    totalCount: scopedRecords.length,
    matchingRecords,
  };
}
