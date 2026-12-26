import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgeChartData,
  buildCompanyBandChartData,
  buildCompanyIndustryChartData,
  buildGenderChartData,
  buildPoiCategoryChartData,
  buildTopWardsChartData,
  computeSexRatioPer100Female,
  formatAreaKm2,
  formatCompactNumber,
  formatCoordinates,
  formatCount,
  formatCurrencyVnd,
  formatDensity,
  formatPercent,
  formatRoadLengthKm,
  getMissingDataLabel,
  isFiniteNumber,
} from '@/components/analytics/demographicHelpers';
import {
  buildLinearGradientCss,
  POPULATION_DENSITY_STOPS,
  POPULATION_TOTAL_STOPS,
} from '@/components/layers/populationConstants';
import type { WardDemographicMetric } from '@/types/market';

const SAMPLE_WARD: WardDemographicMetric = {
  code: '06673',
  name: 'Phường Hạ Long',
  level: 'ward',
  areaKm2: 12.5,
  population: 48000,
  density: 3840,
  households: 12800,
  genderRatio: { male: 49.6, female: 50.4 },
  ageGroups: { under18: 22.0, genZ: 18.5, workingAge: 45.0, above45: 14.5 },
  urbanizationRate: 92.4,
  avgMonthlyIncome: 8250000,
  dataSource: 'mock',
};

describe('demographicHelpers — null safety & formatters', () => {
  it('validates finite numbers strictly', () => {
    assert.equal(isFiniteNumber(0), true);
    assert.equal(isFiniteNumber(12.34), true);
    assert.equal(isFiniteNumber(null), false);
    assert.equal(isFiniteNumber(undefined), false);
    assert.equal(isFiniteNumber(Number.NaN), false);
    assert.equal(isFiniteNumber(Number.POSITIVE_INFINITY), false);
  });

  it('formats null/undefined explicitly as missing labels in VI/EN', () => {
    assert.equal(getMissingDataLabel('vi'), 'Chưa có dữ liệu');
    assert.equal(getMissingDataLabel('en'), 'No data');

    assert.equal(formatCount(null, 'vi'), 'Chưa có dữ liệu');
    assert.equal(formatCount(48000, 'en'), '48,000');
    assert.equal(formatCompactNumber(1_430_000, 'en'), '1.43M');
    assert.equal(formatCompactNumber(12_500, 'en'), '12.5k');
    assert.equal(formatDensity(3840, 'en'), '3,840 ppl/km²');
    assert.equal(formatAreaKm2(12.5, 'en'), '12.50 km²');
    assert.equal(formatRoadLengthKm(4.25, 'en'), '4.25 km');
    assert.equal(formatPercent(92.44, 'vi'), '92,4%');
    assert.equal(formatPercent(92.44, 'en'), '92.4%');
    assert.equal(formatCurrencyVnd(8_250_000, 'vi'), '8,25 tr VNĐ');
    assert.equal(formatCurrencyVnd(8_250_000, 'en'), '8.25 M VND');
    assert.equal(formatCurrencyVnd(450_000, 'en'), '450,000 VND');
    assert.equal(formatCoordinates([107.081234, 20.951234]), '20.95123, 107.08123');
  });
});

describe('demographicHelpers — chart builders', () => {
  it('builds age & gender chart data and computes sex ratio safely', () => {
    const age = buildAgeChartData(SAMPLE_WARD, 'en');
    assert.equal(age.length, 4);
    assert.equal(age[1].key, 'genZ');
    assert.equal(age[1].count, Math.round((48000 * 18.5) / 100));

    assert.deepEqual(buildAgeChartData({ ...SAMPLE_WARD, ageGroups: null }, 'vi'), []);

    const gender = buildGenderChartData(SAMPLE_WARD, 'vi');
    assert.equal(gender.length, 2);
    assert.equal(gender[0].name, 'Nam');
    assert.equal(gender[1].name, 'Nữ');

    assert.equal(computeSexRatioPer100Female(SAMPLE_WARD), 98.4);
    assert.equal(
      computeSexRatioPer100Female({ ...SAMPLE_WARD, genderRatio: { male: 100, female: 0 } }),
      null,
    );
  });

  it('sorts top wards by chosen metric and strips administrative prefixes', () => {
    const data = buildTopWardsChartData(
      [
        { code: '1', name: 'Phường Hạ Long', population: 40000, density: 2000 },
        { code: '2', name: 'Xã Hải Hà', population: 20000, density: 5000 },
        { code: '3', name: 'Đặc khu Vân Đồn', population: 50000, density: 300 },
      ],
      'density',
    );
    assert.equal(data[0].code, '2');
    assert.equal(data[0].shortName, 'Hải Hà');
    assert.equal(data[2].shortName, 'Vân Đồn');
  });

  it('builds POI category, company industry, and employee band datasets', () => {
    const poiData = buildPoiCategoryChartData(
      { retail: 10, logistics: 5, fnb: 0, education: 2, healthcare: 1, tourism_service: 2 },
      'en',
    );
    assert.equal(poiData.length, 5); // fnb filtered out
    assert.equal(poiData[0].key, 'retail');
    assert.equal(poiData[0].pct, 50);

    const indData = buildCompanyIndustryChartData(
      {
        manufacturing: 0,
        trade_retail: 6,
        logistics_port: 4,
        tourism_hospitality: 0,
        tech_services: 0,
        construction_real_estate: 0,
        agriculture_fishery: 0,
      },
      'en',
    );
    assert.equal(indData.length, 2);
    assert.equal(indData[0].pct, 60);

    const bandData = buildCompanyBandChartData(
      { micro: 2, small: 5, medium: 2, large: 1 },
      'en',
    );
    assert.equal(bandData.length, 4);
    assert.equal(bandData[1].pct, 50);
  });
});

describe('populationConstants — ward-scale ramps', () => {
  it('maintains ascending stops calibrated for single-province ward scale', () => {
    for (let i = 1; i < POPULATION_DENSITY_STOPS.length; i++) {
      assert.ok(POPULATION_DENSITY_STOPS[i].value > POPULATION_DENSITY_STOPS[i - 1].value);
    }
    for (let i = 1; i < POPULATION_TOTAL_STOPS.length; i++) {
      assert.ok(POPULATION_TOTAL_STOPS[i].value > POPULATION_TOTAL_STOPS[i - 1].value);
    }
    assert.equal(POPULATION_DENSITY_STOPS[POPULATION_DENSITY_STOPS.length - 1]?.value, 13000);
    assert.equal(POPULATION_TOTAL_STOPS[POPULATION_TOTAL_STOPS.length - 1]?.value, 130000);
    const gradient = buildLinearGradientCss(POPULATION_DENSITY_STOPS);
    assert.ok(gradient.startsWith('linear-gradient(to right, '));
    assert.ok(gradient.includes('#c2410c'));
  });
});
