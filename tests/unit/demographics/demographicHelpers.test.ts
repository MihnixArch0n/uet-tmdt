import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgeChartData,
  buildGenderChartData,
  buildUrbanRuralData,
  computeCoreShoppers,
  computeSexRatioPer100Female,
  DemographicRecord,
  formatAreaKm2,
  formatCount,
  formatCurrencyVnd,
  formatPercent,
  getMissingDataLabel,
  getProvenanceLabel,
  isFiniteNumber,
  resolveDemographicProvenance,
  resolveEcommerceProvenance,
} from '@/components/analytics/demographicHelpers';
import {
  buildLinearGradientCss,
  parseAdminLevel,
  parseCenter,
  POPULATION_DENSITY_STOPS,
  POPULATION_TOTAL_STOPS,
} from '@/components/layers/populationConstants';
import type { EcommerceMetric } from '@/types/market';

const FULL_PROVINCE: DemographicRecord = {
  code: '01',
  areaKm2: 3359.84,
  population: 8857530,
  density: 2636.3,
  genderRatio: { male: 49.6, female: 50.4 },
  ageGroups: { under18: 22.5, genZ: 18.2, workingAge: 44.8, above45: 14.5 },
  urbanizationRate: 49.2,
  dataSource: 'official',
  sourceLabel: 'Cục Thống kê / GSO (Niên giám 2025)',
  referenceYear: 2025,
  estimatedFields: ['ageGroups'],
};

describe('demographicHelpers — null safety & formatting', () => {
  it('validates finite numbers and rejects null/undefined/NaN/Infinity', () => {
    assert.equal(isFiniteNumber(0), true);
    assert.equal(isFiniteNumber(42.5), true);
    assert.equal(isFiniteNumber(null), false);
    assert.equal(isFiniteNumber(undefined), false);
    assert.equal(isFiniteNumber(Number.NaN), false);
    assert.equal(isFiniteNumber(Number.POSITIVE_INFINITY), false);
    assert.equal(isFiniteNumber('123'), false);
  });

  it('formats null and undefined as explicit missing labels instead of 0', () => {
    assert.equal(getMissingDataLabel('vi'), 'Chưa có dữ liệu');
    assert.equal(getMissingDataLabel('en'), 'No data');

    assert.equal(formatCount(null, 'vi'), 'Chưa có dữ liệu');
    assert.equal(formatCount(undefined, 'en'), 'No data');
    assert.equal(formatCount(0, 'en'), '0');
    assert.equal(formatCount(12500, 'en'), '12,500');

    assert.equal(formatPercent(null, 'vi'), 'Chưa có dữ liệu');
    assert.equal(formatPercent(undefined, 'en'), 'No data');
    assert.equal(formatPercent(0, 'vi'), '0%');
    assert.equal(formatPercent(49.26, 'vi', 1), '49.3%');

    assert.equal(formatCurrencyVnd(null, 'vi'), 'Chưa có dữ liệu');
    assert.equal(formatCurrencyVnd(undefined, 'en'), 'No data');
    assert.equal(formatCurrencyVnd(8374000, 'vi'), '8.4 tr VNĐ');
    assert.equal(formatCurrencyVnd(8374000, 'en'), '8.4 M VND');
    assert.equal(formatCurrencyVnd(310000, 'vi'), '310 k VNĐ');
    assert.equal(formatCurrencyVnd(310000, 'en'), '310 k VND');

    assert.equal(formatAreaKm2(null, 'vi'), 'Chưa có dữ liệu');
    assert.equal(formatAreaKm2(undefined, 'en'), 'No data');
    assert.equal(formatAreaKm2(2.97, 'en'), '2.97 km²');
    assert.equal(formatAreaKm2(3359.84, 'en'), '3,359.84 km²');
  });
});

describe('demographicHelpers — resolveDemographicProvenance & provenance labels', () => {
  it('returns missing when demographic record is null', () => {
    assert.equal(resolveDemographicProvenance(null, 'province'), 'missing');
    assert.equal(resolveDemographicProvenance(null, 'ward'), 'missing');
  });

  it('respects explicit dataSource metadata over admin level inference', () => {
    const officialWard: DemographicRecord = {
      ...FULL_PROVINCE,
      code: '00157',
      dataSource: 'official',
    };
    const estimatedProvince: DemographicRecord = {
      ...FULL_PROVINCE,
      dataSource: 'estimated',
    };

    assert.equal(resolveDemographicProvenance(officialWard, 'ward'), 'official');
    assert.equal(resolveDemographicProvenance(estimatedProvince, 'province'), 'estimated');
  });

  it('infers official for country/province and estimated for ward when dataSource is omitted', () => {
    const noSource: DemographicRecord = {
      code: '00004',
      population: 500000,
      density: 60,
      genderRatio: { male: 50, female: 50 },
      ageGroups: null,
      urbanizationRate: 20,
    };

    assert.equal(resolveDemographicProvenance(noSource, 'country'), 'official');
    assert.equal(resolveDemographicProvenance(noSource, 'province'), 'official');
    assert.equal(resolveDemographicProvenance(noSource, 'ward'), 'estimated');
    assert.equal(resolveDemographicProvenance(noSource, undefined), 'estimated');
  });

  it('resolves ecommerce provenance and localized provenance labels', () => {
    const sampleEcom: EcommerceMetric = {
      code: '01',
      ebiScore: 87.5,
      avgMonthlyIncome: 8374250,
      totalRetailSales: 780610.2,
      monthlyOnlineOrders: 4.9,
      avgOrderValue: 310000,
      topCategories: [],
    };
    assert.equal(resolveEcommerceProvenance(null, 'province'), 'missing');
    assert.equal(resolveEcommerceProvenance(sampleEcom, 'province'), 'official');
    assert.equal(resolveEcommerceProvenance(sampleEcom, 'ward'), 'estimated');

    assert.equal(getProvenanceLabel('official', 'vi'), 'Số liệu chính thức');
    assert.equal(getProvenanceLabel('estimated', 'vi'), 'Số liệu ước tính');
    assert.equal(getProvenanceLabel('missing', 'vi'), 'Chưa có dữ liệu');
    assert.equal(getProvenanceLabel('official', 'en'), 'Official data');
    assert.equal(getProvenanceLabel('estimated', 'en'), 'Estimated data');
    assert.equal(getProvenanceLabel('missing', 'en'), 'No data');
  });
});

describe('demographicHelpers — computeCoreShoppers & buildAgeChartData', () => {
  it('computes core 18-45 cohort percentage and headcount when complete', () => {
    const result = computeCoreShoppers(FULL_PROVINCE);
    assert.equal(result.pct, 63);
    assert.equal(result.count, Math.round((8857530 * 63) / 100));
  });

  it('returns null coreShoppers when ageGroups is null or partially missing genZ/workingAge', () => {
    const nullAge: DemographicRecord = { ...FULL_PROVINCE, ageGroups: null };
    assert.deepEqual(computeCoreShoppers(nullAge), { pct: null, count: null });

    const partialAge: DemographicRecord = {
      ...FULL_PROVINCE,
      ageGroups: { under18: 20, genZ: null, workingAge: 45, above45: 15 },
    };
    assert.deepEqual(computeCoreShoppers(partialAge), { pct: null, count: null });

    const missingPop: DemographicRecord = { ...FULL_PROVINCE, population: null };
    assert.deepEqual(computeCoreShoppers(missingPop), { pct: 63, count: null });
  });

  it('builds 4 age bars cleanly and flags partially missing ageGroups without fabricating zeros', () => {
    const complete = buildAgeChartData(FULL_PROVINCE, 'vi');
    assert.equal(complete.data.length, 4);
    assert.equal(complete.hasPartialMissing, false);

    const missingAll = buildAgeChartData({ ...FULL_PROVINCE, ageGroups: null }, 'vi');
    assert.equal(missingAll.data.length, 0);
    assert.equal(missingAll.hasPartialMissing, false);

    const partial = buildAgeChartData(
      {
        ...FULL_PROVINCE,
        population: null,
        ageGroups: { under18: 21.0, genZ: null, workingAge: 44.0, above45: null },
      },
      'en'
    );
    assert.equal(partial.data.length, 2);
    assert.equal(partial.hasPartialMissing, true);
    assert.deepEqual(
      partial.data.map((d) => d.key),
      ['under18', 'workingAge']
    );
    assert.equal(partial.data[0].count, null);
  });
});

describe('demographicHelpers — gender ratio & urbanization edge cases', () => {
  it('handles female === 0 safely without dividing by zero or returning Infinity', () => {
    const zeroFemale: DemographicRecord = {
      ...FULL_PROVINCE,
      genderRatio: { male: 100, female: 0 },
    };
    assert.equal(computeSexRatioPer100Female(zeroFemale), null);

    const negativeFemale: DemographicRecord = {
      ...FULL_PROVINCE,
      genderRatio: { male: 50, female: -5 },
    };
    assert.equal(computeSexRatioPer100Female(negativeFemale), null);

    const validRatio = computeSexRatioPer100Female({
      ...FULL_PROVINCE,
      genderRatio: { male: 49.8, female: 50.2 },
    });
    assert.equal(validRatio, '99.2');
  });

  it('returns empty gender chart data when genderRatio or either side is null', () => {
    assert.deepEqual(buildGenderChartData(null, 'vi'), []);
    assert.deepEqual(buildGenderChartData({ ...FULL_PROVINCE, genderRatio: null }, 'vi'), []);
    assert.deepEqual(
      buildGenderChartData(
        { ...FULL_PROVINCE, genderRatio: { male: 50, female: null } },
        'vi'
      ),
      []
    );

    const valid = buildGenderChartData(FULL_PROVINCE, 'vi');
    assert.equal(valid.length, 2);
    assert.equal(valid[0].name, 'Nam');
    assert.equal(valid[1].name, 'Nữ');
  });

  it('returns empty urban/rural data when urbanizationRate is null instead of coercing to 0', () => {
    assert.deepEqual(
      buildUrbanRuralData({ ...FULL_PROVINCE, urbanizationRate: null }, 'vi'),
      []
    );

    const urban100 = buildUrbanRuralData(
      { ...FULL_PROVINCE, population: 10000, urbanizationRate: 100 },
      'en'
    );
    assert.equal(urban100.length, 2);
    assert.equal(urban100[0].pct, 100);
    assert.equal(urban100[0].count, 10000);
    assert.equal(urban100[1].pct, 0);
    assert.equal(urban100[1].count, 0);
  });
});

describe('populationConstants — shared scales & geometry helpers', () => {
  it('maintains ascending stops and valid CSS linear gradients for MapLegend sync', () => {
    for (let i = 1; i < POPULATION_DENSITY_STOPS.length; i++) {
      assert.ok(POPULATION_DENSITY_STOPS[i].value > POPULATION_DENSITY_STOPS[i - 1].value);
    }
    for (let i = 1; i < POPULATION_TOTAL_STOPS.length; i++) {
      assert.ok(POPULATION_TOTAL_STOPS[i].value > POPULATION_TOTAL_STOPS[i - 1].value);
    }
    assert.equal(POPULATION_TOTAL_STOPS[POPULATION_TOTAL_STOPS.length - 1]?.value, 14_000_000);
    assert.equal(POPULATION_TOTAL_STOPS[POPULATION_TOTAL_STOPS.length - 1]?.label, '14M+');
    const gradient = buildLinearGradientCss(POPULATION_DENSITY_STOPS);
    assert.ok(gradient.startsWith('linear-gradient(to right, '));
    assert.ok(gradient.includes('#c2410c'));
  });

  it('parses GeoJSON centers and admin levels safely with fallback', () => {
    assert.deepEqual(parseCenter([105.85, 21.03], [0, 0]), [105.85, 21.03]);
    assert.deepEqual(parseCenter('[106.66, 10.76]', [0, 0]), [106.66, 10.76]);
    assert.deepEqual(parseCenter('invalid-json', [106, 16]), [106, 16]);
    assert.equal(parseAdminLevel('ward'), 'ward');
    assert.equal(parseAdminLevel('unknown'), 'province');
  });
});
