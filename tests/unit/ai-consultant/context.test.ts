import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  buildConsultationRegionContext,
  buildDefaultProvinceContext,
  buildSessionKey,
} from '@/lib/ai/context';
import { createCachedJsonLoader } from '@/lib/ai/format';
import type { AllMarketDatasets } from '@/lib/marketData';

const SAMPLE_DATASETS: Pick<
  AllMarketDatasets,
  'province' | 'wards' | 'roads' | 'pois' | 'wardDemographics' | 'companies'
> = {
  province: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [[[106.4, 20.7], [108.1, 20.7], [108.1, 21.7], [106.4, 21.7], [106.4, 20.7]]],
        },
        properties: {
          code: '22',
          name: 'Thành phố Quảng Ninh',
          nameEn: 'Quang Ninh City',
          center: [107.22, 21.26],
          bbox: [106.4, 20.7, 108.1, 21.7],
          areaKm2: 6231.27,
          wardCount: 2,
          dataSource: 'official',
        },
      },
    ],
  },
  wards: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [[[107.0, 20.9], [107.2, 20.9], [107.2, 21.1], [107.0, 21.1], [107.0, 20.9]]],
        },
        properties: {
          code: '06673',
          name: 'Phường Hạ Long',
          unitType: 'Phường',
          provinceCode: '22',
          provinceName: 'Thành phố Quảng Ninh',
          areaKm2: 12.5,
          center: [107.1, 21.0],
          bbox: [107.0, 20.9, 107.2, 21.1],
          dataSource: 'official',
        },
      },
      {
        type: 'Feature',
        geometry: {
          type: 'Polygon',
          coordinates: [[[107.2, 20.9], [107.4, 20.9], [107.4, 21.1], [107.2, 21.1], [107.2, 20.9]]],
        },
        properties: {
          code: '06674',
          name: 'Xã Ba Chẽ',
          unitType: 'Xã',
          provinceCode: '22',
          provinceName: 'Thành phố Quảng Ninh',
          areaKm2: 80,
          center: [107.3, 21.0],
          bbox: [107.2, 20.9, 107.4, 21.1],
          dataSource: 'official',
        },
      },
    ],
  },
  wardDemographics: [
    {
      code: '22',
      name: 'Thành phố Quảng Ninh',
      level: 'province',
      areaKm2: 6231.27,
      population: 1430000,
      density: 229.5,
      households: 390000,
      genderRatio: { male: 50.2, female: 49.8 },
      ageGroups: { under18: 23, genZ: 17, workingAge: 44, above45: 16 },
      urbanizationRate: 64.5,
      avgMonthlyIncome: 7500000,
      dataSource: 'mock',
    },
    {
      code: '06673',
      name: 'Phường Hạ Long',
      level: 'ward',
      areaKm2: 12.5,
      population: 48000,
      density: 3840,
      households: 12800,
      genderRatio: { male: 49.5, female: 50.5 },
      ageGroups: { under18: 21, genZ: 19, workingAge: 45, above45: 15 },
      urbanizationRate: 95,
      avgMonthlyIncome: 8900000,
      dataSource: 'mock',
    },
  ],
  roads: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[107.05, 20.95], [107.15, 20.95]] },
        properties: {
          id: 'r1',
          name: 'Quốc lộ 18',
          roadClass: 'arterial',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          lengthKm: 4.2,
          lanes: 4,
          surface: 'asphalt',
          dataSource: 'mock',
        },
      },
    ],
  },
  pois: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [107.08, 20.96] },
        properties: {
          id: 'p1',
          name: 'Bưu cục ViettelPost',
          category: 'logistics',
          subCategory: 'post_office',
          address: 'Hạ Long',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          regionCode: '22',
          dataSource: 'official',
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [107.09, 20.97] },
        properties: {
          id: 'p2',
          name: 'Vincom Plaza',
          category: 'retail',
          subCategory: 'mall',
          address: 'Hạ Long',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          regionCode: '22',
          dataSource: 'mock',
        },
      },
    ],
  },
  companies: {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [107.1, 20.98] },
        properties: {
          id: 'c1',
          name: 'Hạ Long Port Corp',
          taxCode: '5700012345',
          industry: 'logistics_port',
          employeeBand: 'large',
          revenueBand: '100-500 tỷ',
          foundedYear: 2012,
          address: 'Hạ Long',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          provinceCode: '22',
          status: 'active',
          dataSource: 'mock',
        },
      },
    ],
  },
};

describe('buildConsultationRegionContext (6-layer single-province)', () => {
  it('returns default ACTIVE_PROVINCE placeholder when datasets are null', () => {
    const ctx = buildDefaultProvinceContext('en');
    assert.equal(ctx.code, ACTIVE_PROVINCE.code);
    assert.equal(ctx.name, ACTIVE_PROVINCE.nameEn);
    assert.equal(ctx.level, 'province');
    assert.equal(ctx.demographics.population, null);
    assert.equal(ctx.demographics.provenance, 'missing');
  });

  it('builds province overview context across all 6 layers when selectedEntity is null or province', () => {
    const ctx = buildConsultationRegionContext({
      selectedEntity: null,
      datasets: SAMPLE_DATASETS,
      language: 'vi',
    });

    assert.equal(ctx.code, '22');
    assert.equal(ctx.level, 'province');
    assert.equal(ctx.demographics.population, 1430000);
    assert.equal(ctx.roadSummary.totalSegments, 1);
    assert.equal(ctx.roadSummary.totalLengthKm, 4.2);
    assert.equal(ctx.poiSummary.totalPois, 2);
    assert.equal(ctx.poiSummary.officialCount, 1);
    assert.equal(ctx.poiSummary.mockCount, 1);
    assert.equal(ctx.poiSummary.logisticsCount, 1);
    assert.equal(ctx.poiSummary.retailCount, 1);
    assert.equal(ctx.companySummary.totalCompanies, 1);
  });

  it('resolves ward context directly and via parent ward for company/poi/road entities', () => {
    const wardCtx = buildConsultationRegionContext({
      selectedEntity: { type: 'ward', code: '06673', name: 'Phường Hạ Long' },
      datasets: SAMPLE_DATASETS,
      language: 'en',
    });
    assert.equal(wardCtx.level, 'ward');
    assert.equal(wardCtx.code, '06673');
    assert.equal(wardCtx.parentProvinceName, ACTIVE_PROVINCE.nameEn);
    assert.equal(wardCtx.demographics.population, 48000);
    assert.equal(wardCtx.poiSummary.provenance, 'mock'); // mixed official + mock

    const companyFeature = SAMPLE_DATASETS.companies.features[0];
    const companyCtx = buildConsultationRegionContext({
      selectedEntity: {
        type: 'company',
        id: companyFeature.properties.id,
        name: companyFeature.properties.name,
        properties: companyFeature.properties,
        coordinates: companyFeature.geometry.coordinates as [number, number],
      },
      datasets: SAMPLE_DATASETS,
      language: 'vi',
    });
    assert.equal(companyCtx.level, 'ward');
    assert.equal(companyCtx.code, '06673');
    assert.equal(companyCtx.companySummary.totalCompanies, 1);
    assert.equal(companyCtx.companySummary.provenance, 'mock');
  });

  it('sets official provenance dynamically across roads, POIs, and companies when all records are official', () => {
    const officialDatasets = {
      ...SAMPLE_DATASETS,
      roads: {
        type: 'FeatureCollection' as const,
        features: SAMPLE_DATASETS.roads.features.map((f) => ({
          ...f,
          properties: {
            ...f.properties,
            dataSource: 'official' as const,
          },
        })),
      },
      pois: {
        type: 'FeatureCollection' as const,
        features: SAMPLE_DATASETS.pois.features.map((f) => ({
          ...f,
          properties: {
            ...f.properties,
            dataSource: 'official' as const,
          },
        })),
      },
      companies: {
        type: 'FeatureCollection' as const,
        features: SAMPLE_DATASETS.companies.features.map((f) => ({
          ...f,
          properties: {
            ...f.properties,
            employeeBand: null,
            revenueBand: null,
            dataSource: 'official' as const,
          },
        })),
      },
    };

    const provCtx = buildConsultationRegionContext({
      selectedEntity: null,
      datasets: officialDatasets,
      language: 'vi',
    });
    assert.equal(provCtx.companySummary.provenance, 'official');
    assert.equal(provCtx.poiSummary.provenance, 'official');
    assert.equal(provCtx.poiSummary.mockCount, 0);
    assert.equal(provCtx.roadSummary.provenance, 'official');

    const wardCtx = buildConsultationRegionContext({
      selectedEntity: { type: 'ward', code: '06673', name: 'Phường Hạ Long' },
      datasets: officialDatasets,
      language: 'vi',
    });
    assert.equal(wardCtx.companySummary.provenance, 'official');
    assert.equal(wardCtx.poiSummary.provenance, 'official');
    assert.equal(wardCtx.roadSummary.provenance, 'official');
    assert.deepEqual(wardCtx.companySummary.byEmployeeBand, {
      micro: 0,
      small: 0,
      medium: 0,
      large: 0,
    });
  });

  it('sets poiSummary.provenance to mock when province POIs are mixed official and mock', () => {
    const provCtx = buildConsultationRegionContext({
      selectedEntity: null,
      datasets: SAMPLE_DATASETS,
      language: 'vi',
    });
    assert.equal(provCtx.poiSummary.provenance, 'mock');
    assert.equal(provCtx.roadSummary.provenance, 'mock');
  });

  it('builds deterministic session keys including attached site evaluation fingerprint', () => {
    const base = buildSessionKey({
      regionCode: '06673',
      scenario: 'o2o_showroom',
      language: 'vi',
      siteEvaluation: null,
    });
    const withSite = buildSessionKey({
      regionCode: '06673',
      scenario: 'o2o_showroom',
      language: 'vi',
      siteEvaluation: {
        center: [107.08, 20.95],
        radiusKm: 3,
        estimatedPopulation: 50000,
        competitorCount: 2,
        logisticsHubCount: 1,
        companyCount: 10,
        roadLengthKm: 12.5,
        roadSegmentsCount: 8,
        businessDensity: 0.35,
        suitabilityScore: 68,
        isExclusionTriggered: false,
        attached: true,
      },
    });
    assert.notEqual(base, withSite);
    assert.ok(base.endsWith('::none'));
    assert.ok(withSite.includes('107.0800,20.9500:3:68'));
  });

  it('preserves legacy key when comparisonSites is null/omitted and differentiates when attached', () => {
    const siteA = {
      center: [107.5909, 16.4637] as [number, number],
      radiusKm: 3,
      estimatedPopulation: 80000,
      competitorCount: 3,
      logisticsHubCount: 2,
      companyCount: 22,
      roadLengthKm: 25.0,
      roadSegmentsCount: 16,
      businessDensity: 0.78,
      suitabilityScore: 76,
      isExclusionTriggered: false,
    };
    const siteB = {
      center: [107.6123, 16.4512] as [number, number],
      radiusKm: 3,
      estimatedPopulation: 55000,
      competitorCount: 5,
      logisticsHubCount: 1,
      companyCount: 14,
      roadLengthKm: 18.2,
      roadSegmentsCount: 12,
      businessDensity: 0.49,
      suitabilityScore: 60,
      isExclusionTriggered: false,
    };

    const legacyOmitted = buildSessionKey({
      regionCode: '46',
      scenario: 'o2o_showroom',
      language: 'vi',
      siteEvaluation: { ...siteA, attached: true },
    });
    const legacyNull = buildSessionKey({
      regionCode: '46',
      scenario: 'o2o_showroom',
      language: 'vi',
      siteEvaluation: { ...siteA, attached: true },
      comparisonSites: null,
    });
    assert.equal(legacyOmitted, '46::o2o_showroom::vi::107.5909,16.4637:3:76');
    assert.equal(legacyNull, legacyOmitted);

    const compareKey = buildSessionKey({
      regionCode: '46',
      scenario: 'o2o_showroom',
      language: 'vi',
      siteEvaluation: { ...siteA, attached: true },
      comparisonSites: { siteA, siteB },
    });
    assert.notEqual(compareKey, legacyOmitted);
    assert.ok(compareKey.includes('compare('));
    assert.ok(compareKey.includes('107.5909,16.4637:3:76'));
    assert.ok(compareKey.includes('107.6123,16.4512:3:60'));

    const swappedKey = buildSessionKey({
      regionCode: '46',
      scenario: 'o2o_showroom',
      language: 'vi',
      siteEvaluation: { ...siteB, attached: true },
      comparisonSites: { siteA: siteB, siteB: siteA },
    });
    assert.notEqual(compareKey, swappedKey);
  });
});

describe('createCachedJsonLoader', () => {
  it('does not permanently cache transient failures and caches once succeeded', async () => {
    let calls = 0;
    const loader = createCachedJsonLoader<{ ok: boolean }>('/data/mock.json', {
      skipOnServer: false,
      fetcher: async () => {
        calls += 1;
        if (calls === 1) throw new Error('Network failure');
        if (calls === 2) return new Response('Server error', { status: 500 });
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    assert.equal(await loader(), null);
    assert.equal(await loader(), null);
    assert.deepEqual(await loader(), { ok: true });
    assert.deepEqual(await loader(), { ok: true });
    assert.equal(calls, 3);
  });
});
