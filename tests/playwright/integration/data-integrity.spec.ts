import { test, expect } from '../fixtures/app.fixture';
import type { DemographicRecord } from '@/components/analytics/demographicHelpers';
import type { Province63To34Entry, RegionSearchEntry } from '@/types/boundaries';
import type { EcommerceMetric, PoiCategory, PoiFeature } from '@/types/market';

const VALID_POI_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
  'mall',
  'supermarket',
]);

const SPOT_CHECK_WARD_FILES: Array<{
  code: string;
  expectedCount: number;
  mustIncludeWardCode?: string;
  mustIncludeWardName?: string;
  mustIncludeWardNameEn?: string;
}> = [
  { code: '01', expectedCount: 126, mustIncludeWardCode: '00004', mustIncludeWardName: 'Phường Ba Đình', mustIncludeWardNameEn: 'Ba Dinh Ward' },
  { code: '79', expectedCount: 168 },
  { code: '48', expectedCount: 94, mustIncludeWardCode: '20333', mustIncludeWardName: 'Đặc khu Hoàng Sa', mustIncludeWardNameEn: 'Hoang Sa Special Zone' },
  { code: '56', expectedCount: 65, mustIncludeWardCode: '22736', mustIncludeWardName: 'Đặc khu Trường Sa', mustIncludeWardNameEn: 'Truong Sa Special Zone' },
];

test.describe('Static GIS Data Assets & 34-Province 3-Tier Parity (/data/*)', () => {
  test('serves 3-tier boundaries, lazy ward GeoJSONs, 3,356-unit search index, 35-record datasets, and pois.geojson', async ({
    request,
  }) => {
    // 0. Legacy monolithic boundary files must not be served (404)
    for (const legacyUrl of [
      '/data/boundaries/districts.geojson',
      '/data/boundaries/wards.geojson',
      '/data/boundaries/provinces_sample.geojson',
    ]) {
      const legacyRes = await request.get(legacyUrl);
      expect(legacyRes.status(), `${legacyUrl} should be removed (404)`).toBe(404);
    }

    // 1. Country (1) & Provinces (34)
    const countryRes = await request.get('/data/boundaries/country.geojson');
    expect(countryRes.status()).toBe(200);
    const countryGeo = (await countryRes.json()) as GeoJSON.FeatureCollection;
    expect(countryGeo.type).toBe('FeatureCollection');
    expect(countryGeo.features).toHaveLength(1);
    expect(countryGeo.features[0]?.properties?.code).toBe('VN');
    expect(countryGeo.features[0]?.properties?.level).toBe('country');

    const provincesRes = await request.get('/data/boundaries/provinces.geojson');
    expect(provincesRes.status()).toBe(200);
    const provincesGeo = (await provincesRes.json()) as GeoJSON.FeatureCollection;
    expect(provincesGeo.type).toBe('FeatureCollection');
    expect(provincesGeo.features).toHaveLength(34);

    const provinceCodes = new Set<string>();
    const provinceNames = new Map<string, string>();
    const provinceNamesEn = new Map<string, string>();
    for (const feature of provincesGeo.features) {
      const props = feature.properties as Record<string, unknown> | null;
      expect(props).not.toBeNull();
      const code = String(props?.code ?? '');
      const name = String(props?.name ?? '');
      const nameEn = String(props?.nameEn ?? '');
      const level = String(props?.level ?? '');
      const center = props?.center as unknown;

      expect(code).toMatch(/^\d{2}$/);
      expect(name.length).toBeGreaterThan(0);
      expect(nameEn.length).toBeGreaterThan(0);
      expect(level).toBe('province');
      expect(Array.isArray(center)).toBe(true);
      expect((center as number[])[0]).toBeGreaterThanOrEqual(102);
      expect((center as number[])[0]).toBeLessThanOrEqual(118);
      expect((center as number[])[1]).toBeGreaterThanOrEqual(6);
      expect((center as number[])[1]).toBeLessThanOrEqual(24);
      expect(feature.geometry).toBeTruthy();

      expect(provinceCodes.has(code), `Duplicate province code: ${code}`).toBe(false);
      provinceCodes.add(code);
      provinceNames.set(code, name);
      provinceNamesEn.set(code, nameEn);
    }
    expect(provinceCodes.size).toBe(34);
    expect(countryGeo.features[0]?.properties?.nameEn).toBe('Vietnam');
    expect(provinceNames.get('22')).toBe('Thành phố Quảng Ninh');
    expect(provinceNames.get('24')).toBe('Thành phố Bắc Ninh');
    expect(provinceNames.get('75')).toBe('Thành phố Đồng Nai');
    expect(provinceNamesEn.get('01')).toBe('Hanoi City');
    expect(provinceNamesEn.get('22')).toBe('Quang Ninh City');
    expect(provinceNamesEn.get('24')).toBe('Bac Ninh City');
    expect(provinceNamesEn.get('31')).toBe('Hai Phong City');
    expect(provinceNamesEn.get('75')).toBe('Dong Nai City');

    // 2. Spot-check lazy per-province ward GeoJSONs (01, 79, 48 incl. Hoàng Sa 20333, 56 incl. Trường Sa 22736)
    for (const spec of SPOT_CHECK_WARD_FILES) {
      const wardRes = await request.get(`/data/boundaries/wards/${spec.code}.geojson`);
      expect(wardRes.status(), `wards/${spec.code}.geojson should return 200`).toBe(200);
      const wardsGeo = (await wardRes.json()) as GeoJSON.FeatureCollection;
      expect(wardsGeo.type).toBe('FeatureCollection');
      expect(wardsGeo.features).toHaveLength(spec.expectedCount);

      for (const feat of wardsGeo.features) {
        const props = feat.properties as Record<string, unknown>;
        expect(String(props.code)).toMatch(/^\d{5}$/);
        expect(props.level).toBe('ward');
        expect(props.parentCode).toBe(spec.code);
        expect(feat.geometry).toBeTruthy();
      }

      if (spec.mustIncludeWardCode) {
        const found = wardsGeo.features.find(
          (f) => f.properties?.code === spec.mustIncludeWardCode
        );
        expect(found, `Missing ward ${spec.mustIncludeWardCode} in ${spec.code}`).toBeTruthy();
        expect(found?.properties?.name).toBe(spec.mustIncludeWardName);
        if (spec.mustIncludeWardNameEn) {
          expect(found?.properties?.nameEn).toBe(spec.mustIncludeWardNameEn);
        }
      }
    }

    // 3. Verify geometry-free search_index.json (3,356 entries)
    const searchIndexRes = await request.get('/data/boundaries/search_index.json');
    expect(searchIndexRes.status()).toBe(200);
    const searchIndex = (await searchIndexRes.json()) as RegionSearchEntry[];
    expect(Array.isArray(searchIndex)).toBe(true);
    expect(searchIndex).toHaveLength(3356);
    expect(searchIndex.some((e) => e.code === '20333' && e.parentCode === '48')).toBe(true);
    expect(searchIndex.some((e) => e.code === '22736' && e.parentCode === '56')).toBe(true);

    // 4. Verify 63-to-34 province mapping JSON
    const mappingRes = await request.get('/data/boundaries/mapping_63_to_34.json');
    expect(mappingRes.status()).toBe(200);
    const mapping = (await mappingRes.json()) as Province63To34Entry[];
    expect(Array.isArray(mapping)).toBe(true);
    expect(mapping).toHaveLength(63);
    for (const entry of mapping) {
      expect(typeof entry.code).toBe('string');
      expect(typeof entry.nameVi).toBe('string');
      expect(typeof entry.gsoCode).toBe('string');
      expect(provinceCodes.has(entry.new34Code), `Unknown new34Code: ${entry.new34Code}`).toBe(true);
      expect(typeof entry.new34NameVi).toBe('string');
      expect(Array.isArray(entry.aliases) && entry.aliases.length > 0).toBe(true);
    }

    // 5. Verify Layer 2 demographics.json (35 records: VN + 34 provinces, zero ward records)
    const demoRes = await request.get('/data/demographics.json');
    expect(demoRes.status()).toBe(200);
    const demographics = (await demoRes.json()) as DemographicRecord[];
    expect(Array.isArray(demographics)).toBe(true);
    expect(demographics).toHaveLength(35);

    const expectedStatCodes = new Set(['VN', ...provinceCodes]);
    const demoCodes = new Set<string>();
    for (const row of demographics) {
      expect(typeof row.code).toBe('string');
      expect(demoCodes.has(row.code), `Duplicate demographics code: ${row.code}`).toBe(false);
      demoCodes.add(row.code);

      expect(row.dataSource).toBe('official');
      expect(row.referenceYear).toBe(2025);
      expect(row.estimatedFields).toEqual(['ageGroups']);
      expect(typeof row.areaKm2).toBe('number');
      expect(row.areaKm2).toBeGreaterThan(0);
      expect(row.population).toBeGreaterThan(0);
      expect(row.density).toBeGreaterThan(0);
      expect(row.urbanizationRate).toBeGreaterThanOrEqual(0);
      expect(row.urbanizationRate).toBeLessThanOrEqual(100);
      expect(row.genderRatio).not.toBeNull();
      expect(row.ageGroups).not.toBeNull();
    }
    expect([...demoCodes].sort()).toEqual([...expectedStatCodes].sort());

    // 6. Verify Layer 3 ecommerce.json (35 records: VN + 34 provinces, 100% non-null GSO/EBI fields)
    const ecomRes = await request.get('/data/ecommerce.json');
    expect(ecomRes.status()).toBe(200);
    const ecommerce = (await ecomRes.json()) as EcommerceMetric[];
    expect(Array.isArray(ecommerce)).toBe(true);
    expect(ecommerce).toHaveLength(35);

    const ecomCodes = new Set<string>();
    const ebiRanks: number[] = [];
    for (const row of ecommerce) {
      expect(typeof row.code).toBe('string');
      expect(ecomCodes.has(row.code), `Duplicate ecommerce code: ${row.code}`).toBe(false);
      ecomCodes.add(row.code);

      expect(row.ebiScore).toBeGreaterThanOrEqual(0);
      expect(row.ebiScore).toBeLessThanOrEqual(100);
      expect(row.avgMonthlyIncome).toBeGreaterThan(0);
      expect(typeof row.totalRetailSales).toBe('number');
      expect(row.totalRetailSales).toBeGreaterThan(0);
      expect(row.monthlyOnlineOrders).toBeGreaterThan(0);
      expect(row.avgOrderValue).toBeGreaterThan(0);
      expect(Array.isArray(row.topCategories) && row.topCategories.length > 0).toBe(true);
      expect(row.estimatedFields).toEqual([
        'monthlyOnlineOrders',
        'avgOrderValue',
        'topCategories',
      ]);

      if (row.code === 'VN') {
        expect(row.ebiRank).toBeNull();
        expect(row.ebiSubIndices).toBeNull();
      } else {
        expect(typeof row.ebiRank).toBe('number');
        ebiRanks.push(row.ebiRank as number);
        expect(row.ebiSubIndices).toBeTruthy();
      }
    }
    expect([...ecomCodes].sort()).toEqual([...expectedStatCodes].sort());
    expect([...ebiRanks].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 34 }, (_, i) => i + 1)
    );

    // 7. Verify Layer 4 pois.geojson (all POIs mapped to valid 2-digit GSO regionCode)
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
        lng >= 101 &&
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
        provinceCodes.has(props.regionCode);

      if (!valid) {
        invalidPois.push(props?.id || JSON.stringify(poi).slice(0, 80));
      }
    }
    expect(invalidPois, `Invalid POI features found: ${invalidPois.slice(0, 5).join(', ')}`).toEqual(
      []
    );
  });

  test('initial app page load fetches /data/* assets without eager ward GeoJSON downloads and zero errors', async ({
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

    // Allow initial background /data/* fetches (boundaries, metrics, search_index, POIs) to settle
    await expect
      .poll(() => dataResponses.length, { timeout: 15_000 })
      .toBeGreaterThanOrEqual(4);

    expect(failedDataRequests, 'Expected zero failed /data/ requests').toEqual([]);
    for (const entry of dataResponses) {
      expect(entry.status, `Expected HTTP 200 for ${entry.url}`).toBe(200);
    }
    expect(
      dataResponses.some((entry) => entry.url.includes('/data/boundaries/wards/')),
      'Initial boot must NOT eagerly download lazy ward GeoJSON files'
    ).toBe(false);
    expect(pageErrors).toHaveLength(0);
  });
});
