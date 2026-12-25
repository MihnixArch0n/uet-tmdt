import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackReport } from '@/lib/ai/fallback';
import type { ConsultationRegionContext } from '@/types/ai-consultant';

const fullContext: ConsultationRegionContext = {
  code: '06673',
  name: 'Phường Hạ Long',
  level: 'ward',
  unitType: 'Phường',
  areaKm2: 12.5,
  parentProvinceName: 'Thành phố Quảng Ninh',
  demographics: {
    areaKm2: 12.5,
    population: 48000,
    density: 3840,
    households: 12800,
    genderRatio: { male: 49.5, female: 50.5 },
    ageGroups: { under18: 21.0, genZ: 19.0, workingAge: 45.0, above45: 15.0 },
    urbanizationRate: 95.0,
    avgMonthlyIncome: 8900000,
    provenance: 'mock',
  },
  companySummary: {
    totalCompanies: 25,
    byIndustry: {
      manufacturing: 2,
      trade_retail: 8,
      logistics_port: 5,
      tourism_hospitality: 6,
      tech_services: 3,
      construction_real_estate: 1,
      agriculture_fishery: 0,
    },
    byEmployeeBand: { micro: 10, small: 9, medium: 4, large: 2 },
    provenance: 'mock',
  },
  poiSummary: {
    totalPois: 18,
    byCategory: {
      retail: 4,
      logistics: 3,
      fnb: 5,
      education: 2,
      healthcare: 1,
      tourism_service: 3,
    },
    logisticsCount: 3,
    retailCount: 4,
    hasPoiCoverage: true,
    officialCount: 6,
    mockCount: 12,
    provenance: 'mock',
  },
  roadSummary: {
    totalSegments: 14,
    totalLengthKm: 16.4,
    byClass: { arterial: 4, street: 6, alley: 4 },
    provenance: 'mock',
  },
};

describe('buildFallbackReport (6-layer)', () => {
  it('generates all 5 required Markdown sections for all 3 scenarios in EN', () => {
    const scenarios = [
      'o2o_showroom',
      'sme_retail',
      'last_mile_logistics',
    ] as const;

    for (const scenario of scenarios) {
      const reportEn = buildFallbackReport({
        language: 'en',
        scenario,
        regionContext: fullContext,
        siteEvaluation: null,
      });

      assert.match(reportEn, /## 1\. Executive Summary/);
      assert.match(reportEn, /## 2\. Demographics & Purchasing Power/);
      assert.match(reportEn, /## 3\. Business Ecosystem & POI Mix/);
      assert.match(reportEn, /## 4\. Road Access, Competition & Site Score/);
      assert.match(reportEn, /## 5\. Actionable Recommendations/);
      assert.match(reportEn, /48,000/);
      assert.match(reportEn, /16\.4 km/);
      assert.match(reportEn, /Companies \(25\)/);
    }
  });

  it('preserves null values as "Chưa có dữ liệu" / "No data" without zero-coercion', () => {
    const sparseContext: ConsultationRegionContext = {
      code: '06699',
      name: 'Xã Mẫu',
      level: 'ward',
      demographics: {
        population: null,
        density: null,
        households: null,
        genderRatio: null,
        ageGroups: null,
        urbanizationRate: null,
        avgMonthlyIncome: null,
        provenance: 'missing',
      },
      companySummary: {
        totalCompanies: 0,
        byIndustry: {
          manufacturing: 0,
          trade_retail: 0,
          logistics_port: 0,
          tourism_hospitality: 0,
          tech_services: 0,
          construction_real_estate: 0,
          agriculture_fishery: 0,
        },
        byEmployeeBand: { micro: 0, small: 0, medium: 0, large: 0 },
        provenance: 'missing',
      },
      poiSummary: {
        totalPois: 0,
        byCategory: {
          retail: 0,
          logistics: 0,
          fnb: 0,
          education: 0,
          healthcare: 0,
          tourism_service: 0,
        },
        logisticsCount: 0,
        retailCount: 0,
        hasPoiCoverage: false,
        provenance: 'missing',
      },
      roadSummary: {
        totalSegments: 0,
        totalLengthKm: 0,
        byClass: { arterial: 0, street: 0, alley: 0 },
        provenance: 'missing',
      },
    };

    const viReport = buildFallbackReport({
      language: 'vi',
      scenario: 'o2o_showroom',
      regionContext: sparseContext,
      siteEvaluation: null,
    });
    assert.match(viReport, /Chưa có dữ liệu/);

    const enReport = buildFallbackReport({
      language: 'en',
      scenario: 'last_mile_logistics',
      regionContext: sparseContext,
      siteEvaluation: null,
    });
    assert.match(enReport, /No data/);
  });

  it('explicitly warns when site evaluation triggers < 5,000 exclusion', () => {
    const report = buildFallbackReport({
      language: 'vi',
      scenario: 'sme_retail',
      regionContext: fullContext,
      siteEvaluation: {
        center: [107.3, 21.3],
        radiusKm: 3,
        estimatedPopulation: 1200,
        competitorCount: 0,
        logisticsHubCount: 0,
        companyCount: 1,
        roadLengthKm: 3.5,
        roadSegmentsCount: 2,
        businessDensity: 0.04,
        suitabilityScore: 0,
        isExclusionTriggered: true,
      },
    });

    assert.match(report, /Kích hoạt ngưỡng loại trừ/);
    assert.match(report, /< 5\.000/);
  });
});
