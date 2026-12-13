import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMetricValue,
  getMetricValue,
  inferAdminLevelFromCode,
  normalizeCategoryTag,
  validateEcommerceRecords,
} from '@/lib/ecommerceData';
import {
  evaluateMarketFilters,
  hasActiveMarketFilters,
} from '@/lib/ecommerceFilter';
import { computeComparisonDelta } from '@/lib/ecommerceCompare';
import { useMapStore } from '@/store/useMapStore';
import type { EcommerceMetric, RegionProperties } from '@/types/market';

const SAMPLE_REGION_A: RegionProperties = {
  code: '01',
  name: 'Thành phố Hà Nội',
  level: 'province',
  center: [105.85, 21.03],
};

const SAMPLE_REGION_B: RegionProperties = {
  code: '79',
  name: 'Thành phố Hồ Chí Minh',
  level: 'province',
  center: [106.7, 10.78],
};

describe('ecommerceData — finite number, EBI 2026 fields & 3-tier code inference', () => {
  it('infers 3-tier administrative levels from official post-01/07/2025 GSO codes', () => {
    assert.equal(inferAdminLevelFromCode('VN'), 'country');
    assert.equal(inferAdminLevelFromCode('01'), 'province');
    assert.equal(inferAdminLevelFromCode('79'), 'province');
    assert.equal(inferAdminLevelFromCode('00004'), 'ward');
    assert.equal(inferAdminLevelFromCode('20333'), 'ward');
  });

  it('rejects NaN, Infinity, and -Infinity in getMetricValue and formatMetricValue', () => {
    const malformed = {
      code: '01',
      ebiScore: Number.POSITIVE_INFINITY,
      avgMonthlyIncome: Number.NaN,
      totalRetailSales: Number.NEGATIVE_INFINITY,
      monthlyOnlineOrders: 2,
      avgOrderValue: 150000,
      topCategories: [],
    } as EcommerceMetric;

    assert.equal(getMetricValue(malformed, 'ebiScore'), null);
    assert.equal(getMetricValue(malformed, 'avgMonthlyIncome'), null);
    assert.equal(getMetricValue(malformed, 'totalRetailSales'), null);

    assert.equal(formatMetricValue(Number.POSITIVE_INFINITY, 'ebiScore', 'en'), 'No data');
    assert.equal(formatMetricValue(Number.NaN, 'avgMonthlyIncome', 'vi'), 'Chưa có dữ liệu');
    assert.equal(formatMetricValue(Number.NEGATIVE_INFINITY, 'totalRetailSales', 'en'), 'No data');
  });

  it('rejects non-finite numeric fields and invalid ebiRank/ebiSubIndices in validateEcommerceRecords', () => {
    const res = validateEcommerceRecords([
      {
        code: '99',
        ebiScore: Number.POSITIVE_INFINITY,
        ebiRank: 35,
        ebiSubIndices: { humanResourcesInfra: 120, b2c: 50, b2b: 40 },
        avgMonthlyIncome: 10000000,
        totalRetailSales: Number.POSITIVE_INFINITY,
        monthlyOnlineOrders: 3,
        avgOrderValue: 200000,
        topCategories: [],
        estimatedFields: [''],
      },
    ]);
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('ebiScore')));
    assert.ok(res.errors.some((e) => e.includes('totalRetailSales')));
    assert.ok(res.errors.some((e) => e.includes('ebiRank')));
    assert.ok(res.errors.some((e) => e.includes('ebiSubIndices.humanResourcesInfra')));
    assert.ok(res.errors.some((e) => e.includes('estimatedFields')));
  });

  it('guards normalizeCategoryTag against non-string runtime values', () => {
    assert.equal(normalizeCategoryTag(undefined as unknown as string), 'Other');
    assert.equal(normalizeCategoryTag(null as unknown as string), 'Other');
    assert.equal(normalizeCategoryTag('Công nghệ & Điện tử'), 'Tech');
    assert.equal(normalizeCategoryTag('Mẹ & Bé'), 'Other');
  });
});

describe('ecommerceFilter — non-finite bounds & category matching', () => {
  const records: Record<string, EcommerceMetric> = {
    '01': {
      code: '01',
      ebiScore: 87.5,
      ebiRank: 2,
      ebiSubIndices: { humanResourcesInfra: 92.4, b2c: 92.6, b2b: 79.9 },
      avgMonthlyIncome: 8_374_250,
      totalRetailSales: 780_610.2,
      monthlyOnlineOrders: 4.9,
      avgOrderValue: 310_000,
      topCategories: [
        { category: 'Công nghệ & Điện tử', marketShare: 19, growthRate: 22.4 },
        { category: 'Mom & Baby', marketShare: 15, growthRate: 12 },
      ],
    },
    '48': {
      code: '48',
      ebiScore: 22.3,
      ebiRank: 3,
      ebiSubIndices: { humanResourcesInfra: 39.7, b2c: 15.9, b2b: 26.0 },
      avgMonthlyIncome: 5_596_400,
      totalRetailSales: 167_487.7,
      monthlyOnlineOrders: 2.9,
      avgOrderValue: 238_000,
      topCategories: [
        { category: 'Home Appliances', marketShare: 18, growthRate: 10 },
      ],
    },
  };

  it('treats NaN/Infinity bounds and blank selectedCategory as inactive', () => {
    assert.equal(
      hasActiveMarketFilters({
        minEbi: Number.NaN,
        maxEbi: Number.POSITIVE_INFINITY,
        minIncome: Number.NaN,
        maxIncome: Number.NEGATIVE_INFINITY,
        selectedCategory: '   ',
        selectedCategories: [],
      }),
      false
    );

    const res = evaluateMarketFilters(records, 'province', {
      minEbi: Number.NaN,
      maxEbi: Number.POSITIVE_INFINITY,
    });
    assert.equal(res.matchedCount, 2);
  });

  it('matches exact custom category names without collapsing unrelated Other categories', () => {
    const res = evaluateMarketFilters(records, 'province', {
      selectedCategory: 'Mom & Baby',
    });
    assert.equal(res.matchedCount, 1);
    assert.equal(res.matchedCodes.has('01'), true);
    assert.equal(res.matchedCodes.has('48'), false);
  });
});

describe('ecommerceCompare — non-finite metric edge cases', () => {
  it('returns na when either region has non-finite metric values', () => {
    const a: EcommerceMetric = {
      code: '01',
      ebiScore: Number.POSITIVE_INFINITY,
      avgMonthlyIncome: 8_000_000,
      monthlyOnlineOrders: 4,
      avgOrderValue: 250_000,
      topCategories: [],
    };
    const b: EcommerceMetric = {
      code: '79',
      ebiScore: 91.1,
      avgMonthlyIncome: 8_000_000,
      monthlyOnlineOrders: 5,
      avgOrderValue: 300_000,
      topCategories: [],
    };
    const delta = computeComparisonDelta(a, b, 'ebiScore');
    assert.equal(delta.leader, 'na');
    assert.equal(delta.absDiff, null);
    assert.equal(delta.pctDiff, null);
  });
});

describe('useMapStore — hydration safety, compare slots & 3-tier breadcrumb invariants', () => {
  afterEach(() => {
    useMapStore.setState({
      language: 'vi',
      theme: 'dark',
      compareRegions: [null, null],
      compareSlotRegions: [null, null],
      activeCompareSlot: 0,
      compareFeedback: null,
      activeAdminLevel: 'province',
      drillParentCode: null,
      breadcrumbTrail: [
        {
          code: 'VN',
          name: 'Việt Nam',
          level: 'country',
          center: [106.0, 16.0],
          zoom: 5.5,
        },
      ],
    });
  });

  it('defaults language to vi to match SSR document lang and guards storage calls when window is undefined', () => {
    assert.equal(useMapStore.getState().language, 'vi');
    useMapStore.getState().hydratePreferences();
    useMapStore.getState().setTheme('light');
    assert.equal(useMapStore.getState().theme, 'light');
    useMapStore.getState().toggleTheme();
    assert.equal(useMapStore.getState().theme, 'dark');
    useMapStore.getState().setLanguage('en');
    assert.equal(useMapStore.getState().language, 'en');
  });

  it('prevents duplicate regions across compare slots and supports swap/clear', () => {
    const store = useMapStore.getState();
    const first = store.assignCompareRegion(SAMPLE_REGION_A);
    assert.deepEqual(first, { ok: true });
    assert.deepEqual(useMapStore.getState().compareRegions, ['01', null]);

    const dup = store.assignCompareRegion(SAMPLE_REGION_A);
    assert.deepEqual(dup, { ok: false, reason: 'duplicate' });
    assert.equal(useMapStore.getState().compareFeedback, 'duplicate');

    const second = store.assignCompareRegion(SAMPLE_REGION_B);
    assert.deepEqual(second, { ok: true });
    assert.deepEqual(useMapStore.getState().compareRegions, ['01', '79']);

    store.swapCompareRegions();
    assert.deepEqual(useMapStore.getState().compareRegions, ['79', '01']);

    store.clearCompareSlot(0);
    assert.deepEqual(useMapStore.getState().compareRegions, [null, '01']);
  });

  it('resets safely in navigateToBreadcrumb if a non-parent level item is targeted', () => {
    useMapStore.setState({
      activeAdminLevel: 'ward',
      drillParentCode: '00004',
      breadcrumbTrail: [
        { code: 'VN', name: 'Việt Nam', level: 'country', center: [106.0, 16.0], zoom: 5.5 },
        { code: '00004', name: 'Phường Ba Đình', level: 'ward', center: [105.838, 21.038], zoom: 13.2 },
      ],
    });

    useMapStore.getState().navigateToBreadcrumb(1);
    const state = useMapStore.getState();
    assert.equal(state.activeAdminLevel, 'province');
    assert.equal(state.drillParentCode, null);
    assert.equal(state.breadcrumbTrail.length, 1);
  });
});
