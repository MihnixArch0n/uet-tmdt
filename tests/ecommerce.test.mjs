import { registerHooks } from 'node:module';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const projectRoot = process.cwd();

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = path.resolve(projectRoot, 'src', specifier.slice(2));
      const withExt = fs.existsSync(`${target}.ts`) ? `${target}.ts` : target;
      return nextResolve(pathToFileURL(withExt).href, context);
    }
    if (
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !path.extname(specifier) &&
      context.parentURL?.startsWith('file://')
    ) {
      const parentDir = path.dirname(new URL(context.parentURL).pathname);
      const candidate = path.resolve(parentDir, `${specifier}.ts`);
      if (fs.existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context);
      }
    }
    return nextResolve(specifier, context);
  },
});

const {
  getMetricValue,
  indexEcommerceRecords,
  inferAdminLevelFromCode,
  validateEcommerceRecords,
} = await import('../src/lib/ecommerceData.ts');
const { evaluateMarketFilters } = await import('../src/lib/ecommerceFilter.ts');
const {
  computeComparisonDelta,
  hasAdminLevelMismatch,
} = await import('../src/lib/ecommerceCompare.ts');

describe('public/data/ecommerce.json — VECOM EBI 2026 & GSO 2025 35-record schema', () => {
  const jsonPath = path.resolve(process.cwd(), 'public/data/ecommerce.json');
  const raw = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));

  it('contains strictly 35 records (VN + 34 provinces) conforming to EcommerceMetric schema', () => {
    const result = validateEcommerceRecords(raw);
    assert.equal(result.valid, true, `Schema errors: ${result.errors.join('; ')}`);
    assert.equal(raw.length, 35, 'ecommerce.json must contain strictly 35 records');

    for (const row of raw) {
      assert.ok(
        row.code === 'VN' || /^\d{2}$/.test(row.code),
        `Unexpected code in ecommerce.json: ${row.code}`
      );
      assert.equal(row.dataSource, 'official');
      assert.equal(row.referenceYear, 2026);
      assert.deepEqual(row.estimatedFields, [
        'monthlyOnlineOrders',
        'avgOrderValue',
        'topCategories',
      ]);
      assert.ok(
        typeof row.totalRetailSales === 'number' &&
          Number.isFinite(row.totalRetailSales) &&
          row.totalRetailSales > 0,
        `totalRetailSales must be non-null positive for ${row.code}`
      );
      assert.ok(
        typeof row.avgMonthlyIncome === 'number' &&
          Number.isFinite(row.avgMonthlyIncome) &&
          row.avgMonthlyIncome > 0,
        `avgMonthlyIncome must be non-null positive for ${row.code}`
      );
    }
  });

  it('indexes 35 records with official EBI 2026 scores, ranks 1..34, and sub-indices', () => {
    const index = indexEcommerceRecords(raw);
    assert.ok(index['VN'], 'Expected VN in index');
    assert.ok(index['01'], 'Expected 01 (Hanoi) in index');
    assert.ok(index['79'], 'Expected 79 (HCMC) in index');
    assert.ok(index['48'], 'Expected 48 (Da Nang) in index');
    assert.ok(index['11'], 'Expected 11 (Dien Bien) in index');

    assert.equal(index['VN'].ebiRank, null);
    assert.equal(index['VN'].ebiSubIndices, null);
    assert.equal(getMetricValue(index['VN'], 'totalRetailSales') > 7_000_000, true);

    assert.equal(index['79'].ebiScore, 91.1);
    assert.equal(index['79'].ebiRank, 1);
    assert.equal(index['01'].ebiScore, 87.5);
    assert.equal(index['01'].ebiRank, 2);
    assert.equal(index['48'].ebiScore, 22.3);
    assert.equal(index['48'].ebiRank, 3);
    assert.equal(index['11'].ebiScore, 4.2);
    assert.equal(index['11'].ebiRank, 34);

    const ranks = raw
      .filter((r) => r.code !== 'VN')
      .map((r) => r.ebiRank);
    assert.deepEqual(
      [...ranks].sort((a, b) => a - b),
      Array.from({ length: 34 }, (_, i) => i + 1)
    );

    for (const row of raw.filter((r) => r.code !== 'VN')) {
      assert.ok(row.ebiSubIndices, `Expected ebiSubIndices on ${row.code}`);
      for (const k of ['humanResourcesInfra', 'b2c', 'b2b']) {
        const val = row.ebiSubIndices[k];
        assert.ok(typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100);
      }
    }
  });

  it('infers 3-tier admin levels from GSO codes', () => {
    assert.equal(inferAdminLevelFromCode('VN'), 'country');
    assert.equal(inferAdminLevelFromCode('01'), 'province');
    assert.equal(inferAdminLevelFromCode('00004'), 'ward');
  });
});

describe('evaluateMarketFilters', () => {
  const sampleRecords = {
    '01': {
      code: '01',
      ebiScore: 87.5,
      avgMonthlyIncome: 16_000_000,
      monthlyOnlineOrders: 4.9,
      avgOrderValue: 310_000,
      topCategories: [
        { category: 'FMCG & Mỹ phẩm', marketShare: 31, growthRate: 29.8 },
        { category: 'Công nghệ & Điện tử', marketShare: 19, growthRate: 22.4 },
      ],
    },
    '48': {
      code: '48',
      ebiScore: 22.3,
      avgMonthlyIncome: 11_000_000,
      monthlyOnlineOrders: 2.9,
      avgOrderValue: 238_000,
      topCategories: [
        { category: 'Thời trang & Phụ kiện', marketShare: 32, growthRate: 33.4 },
      ],
    },
    '99': {
      code: '99',
      ebiScore: null,
      avgMonthlyIncome: null,
      monthlyOnlineOrders: 0,
      avgOrderValue: 0,
      topCategories: [],
    },
  };

  it('filters by EBI range, income range, and inclusive-OR categories', () => {
    const res = evaluateMarketFilters(sampleRecords, 'province', {
      minEbi: 70,
      minIncome: 15_000_000,
      selectedCategories: ['Tech', 'F&B'],
    });
    assert.equal(res.matchedCount, 1);
    assert.equal(res.totalCount, 3);
    assert.equal(res.matchedCodes.has('01'), true);
    assert.equal(res.matchedCodes.has('48'), false);
    assert.equal(res.matchedCodes.has('99'), false);
  });

  it('returns empty match set when no regions satisfy criteria', () => {
    const res = evaluateMarketFilters(sampleRecords, 'province', {
      minEbi: 99,
      minIncome: 50_000_000,
    });
    assert.equal(res.matchedCount, 0);
    assert.equal(res.matchingRecords.length, 0);
  });
});

describe('computeComparisonDelta & hasAdminLevelMismatch', () => {
  const regA = {
    code: '79',
    ebiScore: 91.1,
    avgMonthlyIncome: 10_000_000,
    totalRetailSales: 500,
    monthlyOnlineOrders: 5,
    avgOrderValue: 300_000,
    topCategories: [],
  };

  const regB = {
    code: '01',
    ebiScore: 87.5,
    avgMonthlyIncome: 10_000_000,
    totalRetailSales: 0,
    monthlyOnlineOrders: 4.5,
    avgOrderValue: 280_000,
    topCategories: [],
  };

  const regMissing = {
    code: '00004',
    ebiScore: 70,
    avgMonthlyIncome: null,
    totalRetailSales: null,
    monthlyOnlineOrders: 3,
    avgOrderValue: 250_000,
    topCategories: [],
  };

  it('computes positive delta and leader A', () => {
    const delta = computeComparisonDelta(regA, regB, 'ebiScore');
    assert.equal(Number(delta.absDiff.toFixed(1)), 3.6);
    assert.equal(delta.leader, 'A');
  });

  it('handles ties cleanly', () => {
    const delta = computeComparisonDelta(regA, regB, 'avgMonthlyIncome');
    assert.equal(delta.absDiff, 0);
    assert.equal(delta.pctDiff, 0);
    assert.equal(delta.leader, 'tie');
  });

  it('handles zero baseline without division-by-zero NaN/Infinity', () => {
    const delta = computeComparisonDelta(regA, regB, 'totalRetailSales');
    assert.equal(delta.absDiff, 500);
    assert.equal(delta.pctDiff, null);
    assert.equal(delta.leader, 'A');
  });

  it('returns "na" when either region has null data', () => {
    const delta = computeComparisonDelta(regA, regMissing, 'avgMonthlyIncome');
    assert.equal(delta.absDiff, null);
    assert.equal(delta.pctDiff, null);
    assert.equal(delta.leader, 'na');
  });

  it('detects administrative level mismatches', () => {
    assert.equal(hasAdminLevelMismatch('province', 'ward'), true);
    assert.equal(hasAdminLevelMismatch('province', 'province'), false);
  });
});
