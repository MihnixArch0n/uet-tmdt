import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackReport } from '@/lib/ai/fallback';
import type { ConsultationRegionContext } from '@/types/ai-consultant';

const fullContext: ConsultationRegionContext = {
  code: '79',
  name: 'Thành phố Hồ Chí Minh',
  level: 'province',
  areaKm2: 6772.59,
  isNationalFallback: false,
  demographics: {
    areaKm2: 6772.59,
    population: 13803800,
    density: 2038.19,
    genderRatio: { male: 48.7, female: 51.3 },
    ageGroups: {
      under18: 19.8,
      genZ: 21.4,
      workingAge: 47.3,
      above45: 11.5,
    },
    urbanizationRate: 79.5,
    provenance: 'official',
    estimatedFields: ['ageGroups'],
  },
  ecommerce: {
    ebiScore: 91.1,
    ebiRank: 1,
    ebiSubIndices: { humanResourcesInfra: 75.9, b2c: 93.4, b2b: 92.2 },
    avgMonthlyIncome: 8063510,
    totalRetailSales: 1585693.1,
    monthlyOnlineOrders: 4.9,
    avgOrderValue: 315000,
    topCategories: [
      { category: 'FMCG & Mỹ phẩm', marketShare: 33, growthRate: 32.3 },
    ],
    provenance: 'official',
    estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories'],
  },
  poiSummary: {
    logisticsCount: 1,
    retailCount: 1,
    hasPoiCoverage: true,
    provenance: 'official',
  },
};

describe('buildFallbackReport', () => {
  it('generates all 5 required Markdown sections for all 3 scenarios', () => {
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
      assert.match(reportEn, /## 2\. Market Evaluation/);
      assert.match(reportEn, /## 3\. Priority Segments/);
      assert.match(reportEn, /## 4\. Logistics Infrastructure/);
      assert.match(reportEn, /## 5\. Actionable Recommendations/);
      assert.match(reportEn, /13,803,800/);
      assert.match(reportEn, /91\.1\/100/);
      assert.match(reportEn, /#1\/34/);
      assert.doesNotMatch(reportEn, /63→34|Data provenance|Nguồn dữ liệu/);
    }
  });

  it('includes neutral parent-province reference note when isWardParentReference is true', () => {
    const wardReport = buildFallbackReport({
      language: 'en',
      scenario: 'o2o_showroom',
      regionContext: {
        ...fullContext,
        code: '00004',
        name: 'Phường Ba Đình',
        level: 'ward',
        parentCode: '01',
        parentProvinceName: 'Thành phố Hà Nội',
        unitType: 'Phường',
        areaKm2: 2.97,
        isWardParentReference: true,
      },
      siteEvaluation: null,
    });
    assert.match(wardReport, /parent province/i);
    assert.doesNotMatch(wardReport, /Ward transparency/i);
    assert.match(wardReport, /Thành phố Hà Nội/);
  });

  it('preserves null values as "Chưa có dữ liệu" / "No data" without zero-coercion', () => {
    const sparseContext: ConsultationRegionContext = {
      code: '11',
      name: 'Tỉnh Mẫu Thiếu Dữ Liệu',
      level: 'province',
      isNationalFallback: false,
      demographics: {
        population: null,
        density: null,
        genderRatio: null,
        ageGroups: null,
        urbanizationRate: null,
        provenance: 'missing',
      },
      ecommerce: {
        ebiScore: null,
        avgMonthlyIncome: null,
        monthlyOnlineOrders: null,
        avgOrderValue: null,
        topCategories: null,
        provenance: 'missing',
      },
      poiSummary: {
        logisticsCount: null,
        retailCount: null,
        hasPoiCoverage: false,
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
    assert.doesNotMatch(viReport, /EBI \*\*0\/100\*\*/);
    assert.doesNotMatch(viReport, /Dân số \*\*0\*\*/);

    const enReport = buildFallbackReport({
      language: 'en',
      scenario: 'last_mile_logistics',
      regionContext: sparseContext,
      siteEvaluation: null,
    });
    assert.match(enReport, /No data/);
    assert.doesNotMatch(enReport, /EBI \*\*0\/100\*\*/);
  });

  it('explicitly warns when site evaluation triggers < 5,000 exclusion', () => {
    const report = buildFallbackReport({
      language: 'vi',
      scenario: 'sme_retail',
      regionContext: fullContext,
      siteEvaluation: {
        center: [106.6, 10.8],
        radiusKm: 3,
        estimatedPopulation: 4200,
        competitorCount: 0,
        logisticsHubCount: 0,
        suitabilityScore: 0,
        isExclusionTriggered: true,
      },
    });

    assert.match(report, /Ngưỡng loại trừ đã kích hoạt/);
    assert.match(report, /< 5\.000/);
  });
});
