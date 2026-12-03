import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackReport } from '@/lib/ai/fallback';
import type { ConsultationRegionContext } from '@/types/ai-consultant';

const fullContext: ConsultationRegionContext = {
  code: 'VN-SG',
  name: 'TP. Hồ Chí Minh',
  level: 'province',
  isNationalFallback: false,
  demographics: {
    population: 9166800,
    density: 4375,
    genderRatio: { male: 48.7, female: 51.3 },
    ageGroups: {
      under18: 19.8,
      genZ: 21.4,
      workingAge: 47.3,
      above45: 11.5,
    },
    urbanizationRate: 79.5,
    provenance: 'official',
  },
  ecommerce: {
    ebiScore: 91.1,
    avgMonthlyIncome: 7898000,
    monthlyOnlineOrders: 5.4,
    avgOrderValue: 325000,
    topCategories: [
      { category: 'FMCG & Mỹ phẩm', marketShare: 33, growthRate: 31.4 },
    ],
    provenance: 'official',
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
      assert.match(reportEn, /9,166,800/);
      assert.match(reportEn, /91\.1\/100/);
    }
  });

  it('preserves null values as "Chưa có dữ liệu" / "No data" without zero-coercion', () => {
    const sparseContext: ConsultationRegionContext = {
      code: 'VN-12',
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
