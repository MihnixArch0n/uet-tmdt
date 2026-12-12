import { test, expect } from '../fixtures/app.fixture';
import type { DemographicRecord } from '@/components/analytics/demographicHelpers';
import type { Province63To34Entry } from '@/types/boundaries';
import type { EcommerceMetric, PoiCategory, PoiFeature } from '@/types/market';

const BOUNDARY_FILES: Array<{
  url: string;
  expectedLevel: 'country' | 'province' | 'district' | 'ward';
  expectedCount: number;
}> = [
  { url: '/data/boundaries/country.geojson', expectedLevel: 'country', expectedCount: 1 },
  { url: '/data/boundaries/provinces.geojson', expectedLevel: 'province', expectedCount: 63 },
  { url: '/data/boundaries/districts.geojson', expectedLevel: 'district', expectedCount: 29 },
  { url: '/data/boundaries/wards.geojson', expectedLevel: 'ward', expectedCount: 20 },
];

const VALID_POI_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
  'mall',
  'supermarket',
]);

test.describe('Static GIS Data Assets & 113-Code Parity (/data/*)', () => {
  test('serves all boundary GeoJSONs, mapping_63_to_34.json, demographics, ecommerce, and pois.geojson with HTTP 200 and valid schemas', async ({
    request,
  }) => {
    const boundaryCodes = new Set<string>();
    const provinceCodes = new Set<string>();

    for (const spec of BOUNDARY_FILES) {
      const res = await request.get(spec.url);
      expect(res.status(), `${spec.url} should return 200`).toBe(200);

      const fc = (await res.json()) as GeoJSON.FeatureCollection;
      expect(fc.type).toBe('FeatureCollection');
      expect(Array.isArray(fc.features)).toBe(true);
      expect(fc.features).toHaveLength(spec.expectedCount);

      for (const feature of fc.features) {
        const props = feature.properties as Record<string, unknown> | null;
        expect(props).not.toBeNull();
        const code = String(props?.code ?? '');
        const name = String(props?.name ?? '');
        const level = String(props?.level ?? '');
        const center = props?.center as unknown;

        expect(code.length, `Missing code in ${spec.url}`).toBeGreaterThan(0);
        expect(name.length, `Missing name for ${code} in ${spec.url}`).toBeGreaterThan(0);
        expect(level).toBe(spec.expectedLevel);
        expect(Array.isArray(center), `Missing center for ${code}`).toBe(true);
        expect((center as number[])[0]).toBeGreaterThanOrEqual(102);
        expect((center as number[])[0]).toBeLessThanOrEqual(118);
        expect((center as number[])[1]).toBeGreaterThanOrEqual(6);
        expect((center as number[])[1]).toBeLessThanOrEqual(24);
        expect(feature.geometry).toBeTruthy();

        expect(boundaryCodes.has(code), `Duplicate boundary code: ${code}`).toBe(false);
        boundaryCodes.add(code);
        if (spec.expectedLevel === 'province') {
          provinceCodes.add(code);
        }
      }
    }

    expect(boundaryCodes.size).toBe(113);

    // Verify 63-to-34 province mapping JSON
    const mappingRes = await request.get('/data/boundaries/mapping_63_to_34.json');
    expect(mappingRes.status()).toBe(200);
    const mapping = (await mappingRes.json()) as Province63To34Entry[];
    expect(Array.isArray(mapping)).toBe(true);
    expect(mapping).toHaveLength(63);
    for (const entry of mapping) {
      expect(provinceCodes.has(entry.code), `Unknown province code in mapping: ${entry.code}`).toBe(
        true
      );
      expect(typeof entry.nameVi).toBe('string');
      expect(typeof entry.gsoCode).toBe('string');
      expect(typeof entry.new34Code).toBe('string');
      expect(typeof entry.new34NameVi).toBe('string');
      expect(Array.isArray(entry.aliases) && entry.aliases.length > 0).toBe(true);
    }

    // Verify Layer 2 demographics.json & null-preservation
    const demoRes = await request.get('/data/demographics.json');
    expect(demoRes.status()).toBe(200);
    const demographics = (await demoRes.json()) as DemographicRecord[];
    expect(Array.isArray(demographics)).toBe(true);
    expect(demographics).toHaveLength(113);

    const demoCodes = new Set<string>();
    let nullAgeGroupCount = 0;
    for (const row of demographics) {
      expect(typeof row.code).toBe('string');
      expect(demoCodes.has(row.code), `Duplicate demographics code: ${row.code}`).toBe(false);
      demoCodes.add(row.code);

      if (row.population !== null) {
        expect(row.population).toBeGreaterThanOrEqual(0);
      }
      if (row.density !== null) {
        expect(row.density).toBeGreaterThanOrEqual(0);
      }
      if (row.urbanizationRate !== null) {
        expect(row.urbanizationRate).toBeGreaterThanOrEqual(0);
        expect(row.urbanizationRate).toBeLessThanOrEqual(100);
      }
      if (row.genderRatio !== null) {
        const { male, female } = row.genderRatio;
        expect(typeof male === 'number' && typeof female === 'number').toBe(true);
        const sum = (male as number) + (female as number);
        expect(Math.abs(sum - 100)).toBeLessThanOrEqual(0.2);
      }
      if (row.ageGroups === null) {
        nullAgeGroupCount += 1;
      } else {
        const { under18, genZ, workingAge, above45 } = row.ageGroups;
        expect(
          typeof under18 === 'number' &&
            typeof genZ === 'number' &&
            typeof workingAge === 'number' &&
            typeof above45 === 'number'
        ).toBe(true);
        const ageSum =
          (under18 as number) +
          (genZ as number) +
          (workingAge as number) +
          (above45 as number);
        expect(Math.abs(ageSum - 100)).toBeLessThanOrEqual(0.2);
      }
    }
    // Missing ward-level age breakdowns must remain null, never coerced to 0
    expect(nullAgeGroupCount).toBeGreaterThanOrEqual(1);

    // Verify Layer 3 ecommerce.json & null-preservation
    const ecomRes = await request.get('/data/ecommerce.json');
    expect(ecomRes.status()).toBe(200);
    const ecommerce = (await ecomRes.json()) as EcommerceMetric[];
    expect(Array.isArray(ecommerce)).toBe(true);
    expect(ecommerce).toHaveLength(113);

    const ecomCodes = new Set<string>();
    for (const row of ecommerce) {
      expect(typeof row.code).toBe('string');
      expect(ecomCodes.has(row.code), `Duplicate ecommerce code: ${row.code}`).toBe(false);
      ecomCodes.add(row.code);

      expect(row.ebiScore).toBeGreaterThanOrEqual(0);
      expect(row.ebiScore).toBeLessThanOrEqual(100);
      expect(row.avgMonthlyIncome).toBeGreaterThan(0);
      expect(row.monthlyOnlineOrders).toBeGreaterThan(0);
      expect(row.avgOrderValue).toBeGreaterThan(0);
      expect(Array.isArray(row.topCategories) && row.topCategories.length > 0).toBe(true);
      if (row.totalRetailSales !== undefined && row.totalRetailSales !== null) {
        expect(typeof row.totalRetailSales).toBe('number');
        expect(Number.isFinite(row.totalRetailSales)).toBe(true);
      }
    }

    // Verify exact 113-code cross-layer parity across Layers 1, 2, and 3
    expect([...demoCodes].sort()).toEqual([...boundaryCodes].sort());
    expect([...ecomCodes].sort()).toEqual([...boundaryCodes].sort());

    // Verify Layer 4 pois.geojson (>= 1,000 Point features within Vietnam bounds)
    const poisRes = await request.get('/data/pois.geojson');
    expect(poisRes.status()).toBe(200);
    const pois = (await poisRes.json()) as {
      type: string;
      features: PoiFeature[];
    };
    expect(pois.type).toBe('FeatureCollection');
    expect(Array.isArray(pois.features)).toBe(true);
    expect(pois.features.length).toBeGreaterThanOrEqual(1000);

    const invalidPois: string[] = [];
    for (const poi of pois.features) {
      const [lng, lat] = poi.geometry?.coordinates ?? [];
      const props = poi.properties;
      const valid =
        poi.type === 'Feature' &&
        poi.geometry?.type === 'Point' &&
        Number.isFinite(lng) &&
        lng >= 102 &&
        lng <= 118 &&
        Number.isFinite(lat) &&
        lat >= 6 &&
        lat <= 24 &&
        typeof props?.id === 'string' &&
        props.id.length > 0 &&
        typeof props?.name === 'string' &&
        props.name.length > 0 &&
        VALID_POI_CATEGORIES.has(props.category) &&
        typeof props?.address === 'string' &&
        props.address.length > 0 &&
        typeof props?.regionCode === 'string' &&
        props.regionCode.length > 0;

      if (!valid) {
        invalidPois.push(props?.id || JSON.stringify(poi).slice(0, 80));
      }
    }
    expect(invalidPois, `Invalid POI features found: ${invalidPois.slice(0, 5).join(', ')}`).toEqual(
      []
    );
  });

  test('initial app page load fetches /data/* assets with HTTP 200 and zero failed requests or page errors', async ({
    page,
    gotoApp,
    pageErrors,
  }) => {
    const dataResponses: Array<{ url: string; status: number }> = [];
    const failedDataRequests: Array<{ url: string; errorText: string }> = [];

    page.on('response', (res) => {
      if (res.url().includes('/data/')) {
        dataResponses.push({ url: res.url(), status: res.status() });
      }
    });
    page.on('requestfailed', (req) => {
      if (req.url().includes('/data/')) {
        failedDataRequests.push({
          url: req.url(),
          errorText: req.failure()?.errorText ?? 'unknown',
        });
      }
    });

    await gotoApp('/');

    // Allow initial background /data/* fetches (boundaries, metrics, POIs) to settle
    await expect
      .poll(() => dataResponses.length, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(3);

    expect(failedDataRequests, 'Expected zero failed /data/ requests').toEqual([]);
    for (const entry of dataResponses) {
      expect(entry.status, `Expected HTTP 200 for ${entry.url}`).toBe(200);
    }
    expect(pageErrors).toHaveLength(0);
  });
});
