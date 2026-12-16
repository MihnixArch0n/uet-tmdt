import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildConsultationRegionContext } from '@/lib/ai/context';
import { createCachedJsonLoader } from '@/lib/ai/format';
import type { DemographicMetric, EcommerceMetric, RegionProperties } from '@/types/market';

describe('buildConsultationRegionContext (National overview & 34-province 3-tier context)', () => {
  it('prefers explicit VN national row in ecommerce.json instead of mixing province and ward rows', () => {
    const ecomList: EcommerceMetric[] = [
      {
        code: '01',
        ebiScore: 87.5,
        ebiRank: 2,
        ebiSubIndices: { humanResourcesInfra: 92.4, b2c: 92.6, b2b: 79.9 },
        avgMonthlyIncome: 8374250,
        totalRetailSales: 780610.2,
        monthlyOnlineOrders: 4.9,
        avgOrderValue: 310000,
        topCategories: [{ category: 'HN Category', marketShare: 40, growthRate: 20 }],
        estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories'],
      },
      {
        code: '00004',
        ebiScore: 70,
        avgMonthlyIncome: 7000000,
        monthlyOnlineOrders: 3.5,
        avgOrderValue: 250000,
        topCategories: [{ category: 'Ward Category', marketShare: 50, growthRate: 10 }],
      },
      {
        code: 'VN',
        ebiScore: 15.8,
        ebiRank: null,
        ebiSubIndices: null,
        avgMonthlyIncome: 6005000,
        totalRetailSales: 7102984.5,
        monthlyOnlineOrders: 2.6,
        avgOrderValue: 245000,
        topCategories: [{ category: 'National Category', marketShare: 31, growthRate: 29.5 }],
        estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories'],
      },
    ];

    const ctx = buildConsultationRegionContext({
      selectedRegion: null,
      selectedDemographics: null,
      selectedEcommerce: null,
      poisGeoJson: null,
      language: 'vi',
      nationalEcommerceList: ecomList,
    });

    assert.equal(ctx.isNationalFallback, true);
    assert.equal(ctx.ecommerce.provenance, 'official');
    assert.equal(ctx.ecommerce.ebiScore, 15.8);
    assert.equal(ctx.ecommerce.avgMonthlyIncome, 6005000);
    assert.equal(ctx.ecommerce.totalRetailSales, 7102984.5);
    assert.equal(ctx.ecommerce.avgOrderValue, 245000);
    assert.equal(ctx.ecommerce.topCategories?.[0]?.category, 'National Category');
    assert.deepEqual(ctx.ecommerce.estimatedFields, [
      'monthlyOnlineOrders',
      'avgOrderValue',
      'topCategories',
    ]);
  });

  it('aggregates only 2-digit GSO province rows and uses population-weighted averages when VN row is absent', () => {
    const demoList: DemographicMetric[] = [
      {
        code: '01',
        population: 9000000,
        density: 4000,
        genderRatio: { male: 48, female: 52 },
        ageGroups: { under18: 20, genZ: 20, workingAge: 50, above45: 10 },
        urbanizationRate: 80,
      },
      {
        code: '48',
        population: 1000000,
        density: 1000,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 30, genZ: 10, workingAge: 40, above45: 20 },
        urbanizationRate: 20,
      },
      {
        // Ward row should not be double-counted into national population
        code: '00004',
        population: 500000,
        density: 20000,
        genderRatio: { male: 55, female: 45 },
        ageGroups: { under18: 10, genZ: 40, workingAge: 40, above45: 10 },
        urbanizationRate: 100,
      },
    ];

    const ecomList: EcommerceMetric[] = [
      {
        code: '01',
        ebiScore: 80,
        avgMonthlyIncome: 8000000,
        totalRetailSales: 700000,
        monthlyOnlineOrders: 4,
        avgOrderValue: 300000,
        topCategories: [{ category: 'Fashion', marketShare: 30, growthRate: 25 }],
      },
      {
        code: '48',
        ebiScore: 40,
        avgMonthlyIncome: 4000000,
        totalRetailSales: 300000,
        monthlyOnlineOrders: 2,
        avgOrderValue: 200000,
        topCategories: [{ category: 'FMCG', marketShare: 40, growthRate: 15 }],
      },
      {
        code: '00004',
        ebiScore: 99,
        avgMonthlyIncome: 20000000,
        totalRetailSales: 999999,
        monthlyOnlineOrders: 10,
        avgOrderValue: 900000,
        topCategories: [],
      },
    ];

    const ctx = buildConsultationRegionContext({
      selectedRegion: null,
      selectedDemographics: null,
      selectedEcommerce: null,
      poisGeoJson: null,
      language: 'en',
      nationalDemographicsList: demoList,
      nationalEcommerceList: ecomList,
    });

    // Only 01 + 48 = 10,000,000
    assert.equal(ctx.demographics.population, 10000000);
    assert.equal(ctx.demographics.provenance, 'estimated');
    // Weighted urbanization: (80 * 9 + 20 * 1) / 10 = 74.0
    assert.equal(ctx.demographics.urbanizationRate, 74);
    assert.equal(ctx.demographics.ageGroups?.genZ, 19);

    // Only 01 + 48 = (80 + 40)/2 = 60, totalRetailSales = 700000 + 300000
    assert.equal(ctx.ecommerce.ebiScore, 60);
    assert.equal(ctx.ecommerce.avgMonthlyIncome, 6000000);
    assert.equal(ctx.ecommerce.totalRetailSales, 1000000);
    assert.equal(ctx.ecommerce.provenance, 'estimated');
  });

  it('computes national density mean over only rows with finite density values', () => {
    const demoList: DemographicMetric[] = [
      {
        code: '11',
        population: 1_000_000,
        density: 2_000,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 25, genZ: 15, workingAge: 45, above45: 15 },
        urbanizationRate: 50,
      },
      {
        code: '12',
        population: 1_000_000,
        density: null as unknown as number,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 25, genZ: 15, workingAge: 45, above45: 15 },
        urbanizationRate: 50,
      },
      {
        code: '14',
        population: 1_000_000,
        density: 4_000,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 25, genZ: 15, workingAge: 45, above45: 15 },
        urbanizationRate: 50,
      },
    ];

    const ctx = buildConsultationRegionContext({
      selectedRegion: null,
      selectedDemographics: null,
      selectedEcommerce: null,
      poisGeoJson: null,
      language: 'en',
      nationalDemographicsList: demoList,
      nationalEcommerceList: null,
    });

    // Should be (2000 + 4000) / 2 = 3000, not 6000 / 3 = 2000
    assert.equal(ctx.demographics.density, 3_000);
  });

  it('preserves province EBI rank, sub-indices, totalRetailSales, and estimatedFields, and flags ward parent references', () => {
    const provinceRegion: RegionProperties = {
      code: '01',
      name: 'Thành phố Hà Nội',
      level: 'province',
      parentCode: 'VN',
      center: [105.85, 21.03],
      areaKm2: 3359.84,
    };
    const wardRegion: RegionProperties = {
      code: '00004',
      name: 'Phường Ba Đình',
      level: 'ward',
      parentCode: '01',
      center: [105.838, 21.038],
      unitType: 'Phường',
      areaKm2: 2.97,
    };
    const demo01: DemographicMetric = {
      code: '01',
      areaKm2: 3359.84,
      population: 8857530,
      density: 2636.3,
      genderRatio: { male: 49.6, female: 50.4 },
      ageGroups: { under18: 22.5, genZ: 18.2, workingAge: 44.8, above45: 14.5 },
      urbanizationRate: 49.2,
      estimatedFields: ['ageGroups'],
    };
    const ecom01: EcommerceMetric = {
      code: '01',
      ebiScore: 87.5,
      ebiRank: 2,
      ebiSubIndices: { humanResourcesInfra: 92.4, b2c: 92.6, b2b: 79.9 },
      avgMonthlyIncome: 8374250,
      totalRetailSales: 780610.2,
      monthlyOnlineOrders: 4.9,
      avgOrderValue: 310000,
      topCategories: [{ category: 'FMCG & Mỹ phẩm', marketShare: 31, growthRate: 29.8 }],
      estimatedFields: ['monthlyOnlineOrders', 'avgOrderValue', 'topCategories'],
    };
    const wardFeature: GeoJSON.Feature<GeoJSON.Polygon> = {
      type: 'Feature',
      properties: { code: '00004', bbox: [105.82, 21.02, 105.85, 21.05] },
      geometry: {
        type: 'Polygon',
        coordinates: [
          [
            [105.82, 21.02],
            [105.85, 21.02],
            [105.85, 21.05],
            [105.82, 21.05],
            [105.82, 21.02],
          ],
        ],
      },
    };
    const pois: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [105.838, 21.038] },
          properties: { id: 'p1', name: 'Hub', category: 'post_office', address: 'HN', regionCode: '01' },
        },
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [105.9, 21.08] },
          properties: { id: 'p2', name: 'Outside Mall', category: 'mall', address: 'HN', regionCode: '01' },
        },
      ],
    };

    const provCtx = buildConsultationRegionContext({
      selectedRegion: provinceRegion,
      selectedDemographics: demo01,
      selectedEcommerce: ecom01,
      poisGeoJson: pois,
      language: 'vi',
    });
    assert.equal(provCtx.ecommerce.ebiRank, 2);
    assert.deepEqual(provCtx.ecommerce.ebiSubIndices, {
      humanResourcesInfra: 92.4,
      b2c: 92.6,
      b2b: 79.9,
    });
    assert.equal(provCtx.ecommerce.totalRetailSales, 780610.2);
    assert.deepEqual(provCtx.demographics.estimatedFields, ['ageGroups']);
    assert.equal(provCtx.poiSummary.logisticsCount, 1);
    assert.equal(provCtx.poiSummary.retailCount, 1);

    const wardCtx = buildConsultationRegionContext({
      selectedRegion: wardRegion,
      selectedDemographics: null,
      selectedEcommerce: null,
      poisGeoJson: pois,
      language: 'vi',
      parentProvinceRegion: provinceRegion,
      parentProvinceDemographics: demo01,
      parentProvinceEcommerce: ecom01,
      wardFeature,
    });
    assert.equal(wardCtx.isWardParentReference, true);
    assert.equal(wardCtx.parentCode, '01');
    assert.equal(wardCtx.parentProvinceName, 'Thành phố Hà Nội');
    assert.equal(wardCtx.unitType, 'Phường');
    assert.equal(wardCtx.areaKm2, 2.97);
    assert.equal(wardCtx.demographics.provenance, 'estimated');
    assert.equal(wardCtx.ecommerce.ebiRank, 2);
    assert.equal(wardCtx.poiSummary.logisticsCount, 1);
    assert.equal(wardCtx.poiSummary.retailCount, 0);

    const wardCtxEn = buildConsultationRegionContext({
      selectedRegion: { ...wardRegion, nameEn: 'Ba Dinh Ward' },
      selectedDemographics: null,
      selectedEcommerce: null,
      poisGeoJson: pois,
      language: 'en',
      parentProvinceRegion: { ...provinceRegion, nameEn: 'Hanoi City' },
      parentProvinceDemographics: demo01,
      parentProvinceEcommerce: ecom01,
      wardFeature,
    });
    assert.equal(wardCtxEn.name, 'Ba Dinh Ward');
    assert.equal(wardCtxEn.parentProvinceName, 'Hanoi City');
    assert.equal(wardCtxEn.unitType, 'Phường');
  });
});

describe('createCachedJsonLoader', () => {
  it('does not permanently cache transient HTTP or network failures and caches once succeeded', async () => {
    let calls = 0;
    const loader = createCachedJsonLoader<{ ok: boolean }>('/data/mock.json', {
      skipOnServer: false,
      fetcher: async () => {
        calls += 1;
        if (calls === 1) {
          throw new Error('Network failure');
        }
        if (calls === 2) {
          return new Response('Server error', { status: 500 });
        }
        return new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      },
    });

    assert.equal(await loader(), null);
    assert.equal(await loader(), null);
    assert.deepEqual(await loader(), { ok: true });
    // Subsequent call uses cached value without additional fetch
    assert.deepEqual(await loader(), { ok: true });
    assert.equal(calls, 3);
  });
});
