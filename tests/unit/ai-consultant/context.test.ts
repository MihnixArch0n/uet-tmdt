import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildConsultationRegionContext } from '@/lib/ai/context';
import { createCachedJsonLoader } from '@/lib/ai/format';
import type { DemographicMetric, EcommerceMetric } from '@/types/market';

describe('buildConsultationRegionContext (National overview)', () => {
  it('prefers explicit VN national row in ecommerce.json instead of mixing province and ward rows', () => {
    const ecomList: EcommerceMetric[] = [
      {
        code: 'VN-HN',
        ebiScore: 87.5,
        avgMonthlyIncome: 8374000,
        monthlyOnlineOrders: 4.9,
        avgOrderValue: 310000,
        topCategories: [{ category: 'HN Category', marketShare: 40, growthRate: 20 }],
      },
      {
        code: '001',
        ebiScore: 70,
        avgMonthlyIncome: 7000000,
        monthlyOnlineOrders: 3.5,
        avgOrderValue: 250000,
        topCategories: [{ category: 'Ward Category', marketShare: 50, growthRate: 10 }],
      },
      {
        code: 'VN',
        ebiScore: 15.8,
        avgMonthlyIncome: 6005000,
        monthlyOnlineOrders: 2.6,
        avgOrderValue: 245000,
        topCategories: [{ category: 'National Category', marketShare: 31, growthRate: 29.5 }],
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
    assert.equal(ctx.ecommerce.avgOrderValue, 245000);
    assert.equal(ctx.ecommerce.topCategories?.[0]?.category, 'National Category');
  });

  it('aggregates only VN-* province rows and uses population-weighted demographic averages when VN row is absent', () => {
    const demoList: DemographicMetric[] = [
      {
        code: 'VN-BIG',
        population: 9000000,
        density: 4000,
        genderRatio: { male: 48, female: 52 },
        ageGroups: { under18: 20, genZ: 20, workingAge: 50, above45: 10 },
        urbanizationRate: 80,
      },
      {
        code: 'VN-SMALL',
        population: 1000000,
        density: 1000,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 30, genZ: 10, workingAge: 40, above45: 20 },
        urbanizationRate: 20,
      },
      {
        // Ward row should not be double-counted into national population
        code: '00001',
        population: 500000,
        density: 20000,
        genderRatio: { male: 55, female: 45 },
        ageGroups: { under18: 10, genZ: 40, workingAge: 40, above45: 10 },
        urbanizationRate: 100,
      },
    ];

    const ecomList: EcommerceMetric[] = [
      {
        code: 'VN-BIG',
        ebiScore: 80,
        avgMonthlyIncome: 8000000,
        monthlyOnlineOrders: 4,
        avgOrderValue: 300000,
        topCategories: [{ category: 'Fashion', marketShare: 30, growthRate: 25 }],
      },
      {
        code: 'VN-SMALL',
        ebiScore: 40,
        avgMonthlyIncome: 4000000,
        monthlyOnlineOrders: 2,
        avgOrderValue: 200000,
        topCategories: [{ category: 'FMCG', marketShare: 40, growthRate: 15 }],
      },
      {
        code: '00001',
        ebiScore: 99,
        avgMonthlyIncome: 20000000,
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

    // Only VN-BIG + VN-SMALL = 10,000,000
    assert.equal(ctx.demographics.population, 10000000);
    assert.equal(ctx.demographics.provenance, 'estimated');
    // Weighted urbanization: (80 * 9 + 20 * 1) / 10 = 74.0
    assert.equal(ctx.demographics.urbanizationRate, 74);
    assert.equal(ctx.demographics.ageGroups?.genZ, 19);

    // Only VN-BIG + VN-SMALL = (80 + 40)/2 = 60
    assert.equal(ctx.ecommerce.ebiScore, 60);
    assert.equal(ctx.ecommerce.avgMonthlyIncome, 6000000);
    assert.equal(ctx.ecommerce.provenance, 'estimated');
  });

  it('computes national density mean over only rows with finite density values', () => {
    const demoList: DemographicMetric[] = [
      {
        code: 'VN-A',
        population: 1_000_000,
        density: 2_000,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 25, genZ: 15, workingAge: 45, above45: 15 },
        urbanizationRate: 50,
      },
      {
        code: 'VN-B',
        population: 1_000_000,
        density: null as unknown as number,
        genderRatio: { male: 50, female: 50 },
        ageGroups: { under18: 25, genZ: 15, workingAge: 45, above45: 15 },
        urbanizationRate: 50,
      },
      {
        code: 'VN-C',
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
