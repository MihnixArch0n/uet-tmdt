import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminLevel, EcommerceMetric, RegionProperties } from '@/types/market';
import type { Province63To34Entry, RegionSearchEntry } from '@/types/boundaries';
import type { DemographicRecord } from '@/components/analytics/demographicHelpers';
import {
  buildSearchIndexFromCollections,
  createRegionSearchFuse,
  enrichSearchIndexEntries,
  extractRegionProperties,
  getRecommendedZoom,
  hasSubordinateBoundaries,
  inferAdminLevelFromCode,
  normalizeVietnameseText,
  resolveDrillStateForRegion,
  searchRegions,
} from '@/lib/boundaries';
import {
  getLocalizedRegionName,
  getLocalizedWardUnitType,
} from '@/lib/i18n/boundaryTranslations';

const ROOT_DIR = process.cwd();
const BOUNDARIES_DIR = path.join(ROOT_DIR, 'public', 'data', 'boundaries');
const WARDS_DIR = path.join(BOUNDARIES_DIR, 'wards');
const DEMOGRAPHICS_PATH = path.join(ROOT_DIR, 'public', 'data', 'demographics.json');
const ECOMMERCE_PATH = path.join(ROOT_DIR, 'public', 'data', 'ecommerce.json');
const MAX_BYTES = 2 * 1024 * 1024;

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const countryGeo = readJson<GeoJSON.FeatureCollection>(path.join(BOUNDARIES_DIR, 'country.geojson'));
const provincesGeo = readJson<GeoJSON.FeatureCollection>(path.join(BOUNDARIES_DIR, 'provinces.geojson'));
const searchIndex = readJson<RegionSearchEntry[]>(path.join(BOUNDARIES_DIR, 'search_index.json'));
const mapping63To34 = readJson<Province63To34Entry[]>(
  path.join(BOUNDARIES_DIR, 'mapping_63_to_34.json')
);
const demographics = readJson<DemographicRecord[]>(DEMOGRAPHICS_PATH);
const ecommerce = readJson<EcommerceMetric[]>(ECOMMERCE_PATH);

const wardFileNames = fs
  .readdirSync(WARDS_DIR)
  .filter((name) => name.endsWith('.geojson'))
  .sort();
const wardCollectionsByProvince = new Map<string, GeoJSON.FeatureCollection>(
  wardFileNames.map((fileName) => [
    fileName.replace(/\.geojson$/, ''),
    readJson<GeoJSON.FeatureCollection>(path.join(WARDS_DIR, fileName)),
  ])
);

function getAllRings(geometry: GeoJSON.Geometry): number[][][] {
  if (geometry.type === 'Polygon') return geometry.coordinates;
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flat();
  return [];
}

describe('Layer 1 Boundaries — 34 provinces, 3,321 wards, lazy partitioning & sovereignty', () => {
  it('removes legacy monolithic boundary files (districts.geojson, wards.geojson, provinces_sample.geojson)', () => {
    for (const legacyFile of ['districts.geojson', 'wards.geojson', 'provinces_sample.geojson']) {
      assert.equal(
        fs.existsSync(path.join(BOUNDARIES_DIR, legacyFile)),
        false,
        `Legacy boundary file must not exist: ${legacyFile}`
      );
    }
  });

  it('keeps every boundary JSON/GeoJSON asset strictly under 2 MB (2,097,152 bytes)', () => {
    const rootFiles = [
      'country.geojson',
      'provinces.geojson',
      'search_index.json',
      'mapping_63_to_34.json',
    ];
    for (const file of rootFiles) {
      const size = fs.statSync(path.join(BOUNDARIES_DIR, file)).size;
      assert.ok(size > 0, `${file} must not be empty`);
      assert.ok(size < MAX_BYTES, `${file} (${size} bytes) must be < ${MAX_BYTES} bytes`);
    }

    assert.equal(wardFileNames.length, 34, 'Expected exactly 34 lazy ward GeoJSON files');
    for (const fileName of wardFileNames) {
      const size = fs.statSync(path.join(WARDS_DIR, fileName)).size;
      assert.ok(size > 0, `wards/${fileName} must not be empty`);
      assert.ok(
        size < MAX_BYTES,
        `wards/${fileName} (${size} bytes) must be < ${MAX_BYTES} bytes`
      );
    }
  });

  it('contains 1 country (VN), 34 provinces (01..96), 3,321 wards, 3,356 search entries, and 63 mappings', () => {
    assert.equal(countryGeo.features.length, 1);
    assert.equal(countryGeo.features[0]?.properties?.code, 'VN');
    assert.equal(provincesGeo.features.length, 34);
    assert.equal(searchIndex.length, 3356);
    assert.equal(mapping63To34.length, 63);

    const provinceByCode = new Map<string, RegionProperties>();
    for (const feat of provincesGeo.features) {
      const props = feat.properties as RegionProperties;
      assert.match(props.code, /^\d{2}$/, `Expected 2-digit GSO province code, got ${props.code}`);
      assert.equal(props.level, 'province');
      assert.equal(props.parentCode, 'VN');
      assert.ok(!provinceByCode.has(props.code), `Duplicate province code: ${props.code}`);
      provinceByCode.set(props.code, props);
    }
    assert.equal(provinceByCode.size, 34);

    // VPD v5.2.0 official 9 Cities + 25 Provinces = 34 provincial units
    assert.equal(countryGeo.features[0]?.properties?.nameEn, 'Vietnam');
    assert.equal(provinceByCode.get('01')?.nameEn, 'Hanoi City');
    assert.equal(provinceByCode.get('22')?.name, 'Thành phố Quảng Ninh');
    assert.equal(provinceByCode.get('22')?.nameEn, 'Quang Ninh City');
    assert.equal(provinceByCode.get('24')?.name, 'Thành phố Bắc Ninh');
    assert.equal(provinceByCode.get('24')?.nameEn, 'Bac Ninh City');
    assert.equal(provinceByCode.get('31')?.nameEn, 'Hai Phong City');
    assert.equal(provinceByCode.get('75')?.name, 'Thành phố Đồng Nai');
    assert.equal(provinceByCode.get('75')?.nameEn, 'Dong Nai City');

    const cityCountVi = [...provinceByCode.values()].filter((p) => p.name.startsWith('Thành phố ')).length;
    const tinhCountVi = [...provinceByCode.values()].filter((p) => p.name.startsWith('Tỉnh ')).length;
    const cityCountEn = [...provinceByCode.values()].filter((p) => p.nameEn?.endsWith(' City')).length;
    const provCountEn = [...provinceByCode.values()].filter((p) => p.nameEn?.endsWith(' Province')).length;
    assert.equal(cityCountVi, 9);
    assert.equal(tinhCountVi, 25);
    assert.equal(cityCountEn, 9);
    assert.equal(provCountEn, 25);

    // Every province has a matching lazy ward file
    assert.deepEqual([...wardCollectionsByProvince.keys()].sort(), [...provinceByCode.keys()].sort());

    const wardCodes = new Set<string>();
    const unitCounts = { Phường: 0, Xã: 0, 'Đặc khu': 0 };
    const unitEnSuffix = { Phường: ' Ward', Xã: ' Commune', 'Đặc khu': ' Special Zone' } as const;
    for (const [provCode, fc] of wardCollectionsByProvince.entries()) {
      assert.ok(fc.features.length > 0, `Province ${provCode} must have >= 1 ward`);
      for (const feat of fc.features) {
        const props = feat.properties as RegionProperties;
        assert.match(props.code, /^\d{5}$/, `Expected 5-digit ward code, got ${props.code}`);
        assert.equal(props.level, 'ward');
        assert.equal(props.parentCode, provCode, `Ward ${props.code} parentCode mismatch`);
        assert.ok(!wardCodes.has(props.code), `Duplicate ward code across provinces: ${props.code}`);
        wardCodes.add(props.code);

        if (props.unitType && props.unitType in unitCounts) {
          unitCounts[props.unitType] += 1;
          assert.ok(
            props.name.startsWith(`${props.unitType} `),
            `Ward ${props.code} VI name prefix mismatch: ${props.name}`
          );
          assert.ok(
            props.nameEn?.endsWith(unitEnSuffix[props.unitType]),
            `Ward ${props.code} EN name suffix mismatch: ${props.nameEn}`
          );
        }
      }
    }

    assert.equal(wardCodes.size, 3321);
    assert.equal(unitCounts['Phường'], 709);
    assert.equal(unitCounts['Xã'], 2599);
    assert.equal(unitCounts['Đặc khu'], 13);

    const wards20 = wardCollectionsByProvince.get('20');
    const bacSon = wards20?.features.find((f) => f.properties?.code === '06325');
    assert.equal(bacSon?.properties?.name, 'Xã Bắc Sơn');
    assert.equal(bacSon?.properties?.nameEn, 'Bac Son Commune');

    // Parity between 35-record statistical datasets and country + 34 provinces
    const expectedStatCodes = new Set(['VN', ...provinceByCode.keys()]);
    const demoCodes = new Set(demographics.map((d) => d.code));
    const ecomCodes = new Set(ecommerce.map((e) => e.code));

    assert.deepEqual([...demoCodes].sort(), [...expectedStatCodes].sort());
    assert.deepEqual([...ecomCodes].sort(), [...expectedStatCodes].sort());

    // Every mapping_63_to_34 entry resolves to one of the 34 provinces and carries English labels
    for (const entry of mapping63To34) {
      assert.ok(
        provinceByCode.has(entry.new34Code),
        `Invalid new34Code "${entry.new34Code}" for legacy ${entry.code}`
      );
      assert.ok(entry.nameEn && entry.nameEn.length > 0, `Missing nameEn for ${entry.code}`);
      assert.ok(
        entry.new34NameEn && entry.new34NameEn.length > 0,
        `Missing new34NameEn for ${entry.code}`
      );
    }

    // search_index.json covers 1 country + 34 provinces + 3,321 wards = 3,356 unique codes with nameEn
    const indexCodes = new Set(searchIndex.map((e) => e.code));
    assert.equal(indexCodes.size, 3356);
    assert.ok(indexCodes.has('VN'));
    for (const e of searchIndex) {
      assert.ok(e.nameEn && e.nameEn.length > 0, `Missing nameEn in search_index for ${e.code}`);
    }
    for (const c of provinceByCode.keys()) assert.ok(indexCodes.has(c));
    for (const c of wardCodes) assert.ok(indexCodes.has(c));
  });

  it('validates RegionProperties schema, ring integrity (>= 4 coords), and [lng, lat] bounds across all 3,356 features', () => {
    const groups: Array<{ level: AdminLevel; fc: GeoJSON.FeatureCollection }> = [
      { level: 'country', fc: countryGeo },
      { level: 'province', fc: provincesGeo },
      ...[...wardCollectionsByProvince.values()].map((fc) => ({
        level: 'ward' as AdminLevel,
        fc,
      })),
    ];

    for (const { level, fc } of groups) {
      for (const feat of fc.features) {
        const props = feat.properties as RegionProperties;
        assert.equal(props.level, level);
        assert.equal(typeof props.name, 'string');
        assert.ok(props.name.length > 0);
        if (level !== 'country') {
          assert.equal(typeof props.parentCode, 'string');
          assert.ok((props.parentCode ?? '').length > 0, `${props.code} missing parentCode`);
        }
        assert.ok(Array.isArray(props.center) && props.center.length === 2);
        const [lng, lat] = props.center;
        assert.ok(lng >= 102 && lng <= 118, `${props.code} lng out of Vietnam bounds: ${lng}`);
        assert.ok(lat >= 6 && lat <= 24, `${props.code} lat out of Vietnam bounds: ${lat}`);

        const rings = getAllRings(feat.geometry);
        assert.ok(rings.length > 0, `${props.code} must have polygon rings`);
        for (const ring of rings) {
          assert.ok(ring.length >= 4, `${props.code} polygon ring collapsed (< 4 coords)`);
        }
      }
    }
  });

  it('explicitly includes Hoang Sa (20333 in 48) and Truong Sa (22736 in 56) in country, provinces, and ward files', () => {
    const checkArchipelagos = (geom: GeoJSON.Geometry) => {
      const rings = getAllRings(geom);
      const hasHoangSa = rings.some((ring) =>
        ring.some(([lng, lat]) => lng > 111 && lat >= 15.5 && lat <= 17.5)
      );
      const hasTruongSa = rings.some((ring) =>
        ring.some(([lng, lat]) => lng > 109 && lat >= 7 && lat <= 12)
      );
      return { hasHoangSa, hasTruongSa };
    };

    const vnCheck = checkArchipelagos(countryGeo.features[0].geometry);
    assert.equal(vnCheck.hasHoangSa, true, 'country.geojson must include Hoang Sa');
    assert.equal(vnCheck.hasTruongSa, true, 'country.geojson must include Truong Sa');

    const daNang = provincesGeo.features.find((f) => f.properties?.code === '48');
    const khanhHoa = provincesGeo.features.find((f) => f.properties?.code === '56');
    assert.ok(daNang, 'Province 48 (Da Nang) must exist');
    assert.ok(khanhHoa, 'Province 56 (Khanh Hoa) must exist');

    assert.equal(checkArchipelagos(daNang.geometry).hasHoangSa, true, '48 must include Hoang Sa');
    assert.equal(
      checkArchipelagos(khanhHoa.geometry).hasTruongSa,
      true,
      '56 must include Truong Sa'
    );

    const wards48 = wardCollectionsByProvince.get('48');
    const wards56 = wardCollectionsByProvince.get('56');
    const hoangSaWard = wards48?.features.find((f) => f.properties?.code === '20333');
    const truongSaWard = wards56?.features.find((f) => f.properties?.code === '22736');

    assert.ok(hoangSaWard, 'Đặc khu Hoàng Sa (20333) must exist in wards/48.geojson');
    assert.equal(hoangSaWard.properties?.name, 'Đặc khu Hoàng Sa');
    assert.equal(hoangSaWard.properties?.nameEn, 'Hoang Sa Special Zone');
    assert.equal(hoangSaWard.properties?.unitType, 'Đặc khu');
    assert.equal(hoangSaWard.properties?.parentCode, '48');
    assert.ok(getAllRings(hoangSaWard.geometry).length > 0);

    assert.ok(truongSaWard, 'Đặc khu Trường Sa (22736) must exist in wards/56.geojson');
    assert.equal(truongSaWard.properties?.name, 'Đặc khu Trường Sa');
    assert.equal(truongSaWard.properties?.nameEn, 'Truong Sa Special Zone');
    assert.equal(truongSaWard.properties?.unitType, 'Đặc khu');
    assert.equal(truongSaWard.properties?.parentCode, '56');
    assert.ok(getAllRings(truongSaWard.geometry).length > 0);
  });
});

describe('Vietnamese Normalization, 63<->34 Fuzzy Search & 3-Tier Drill-Down Resolution', () => {
  it('normalizes accented, unaccented, đ/d, tone variants, and punctuation consistently', () => {
    assert.equal(normalizeVietnameseText('Thành phố Đà Nẵng'), 'thanh pho da nang');
    assert.equal(normalizeVietnameseText('Phường Ba Đình'), 'phuong ba dinh');
    assert.equal(normalizeVietnameseText('Tỉnh Thanh Hoá'), normalizeVietnameseText('Tỉnh Thanh Hóa'));
    assert.equal(normalizeVietnameseText('Tỉnh Bà Rịa - Vũng Tàu'), 'tinh ba ria vung tau');
    assert.equal(normalizeVietnameseText('TP. Hồ Chí Minh'), 'tp ho chi minh');
  });

  it('searches all 3,356 units with accented, unaccented, code, and 63->34 legacy alias queries', () => {
    const enriched = enrichSearchIndexEntries(searchIndex, mapping63To34);
    assert.equal(enriched.length, 3356);

    const fuse = createRegionSearchFuse(enriched);

    assert.equal(searchRegions(fuse, 'Đà Nẵng')[0]?.code, '48');
    assert.equal(searchRegions(fuse, 'Phường Ba Đình')[0]?.code, '00004');
    assert.ok(searchRegions(fuse, 'ba dinh').some((r) => r.code === '00004'));
    assert.equal(searchRegions(fuse, 'HCM')[0]?.code, '79');

    const binhDuongRes = searchRegions(fuse, 'Bình Dương');
    const hcmMatch = binhDuongRes.find((r) => r.code === '79');
    assert.ok(hcmMatch, 'Bình Dương query must surface Thành phố Hồ Chí Minh (79)');
    assert.ok(hcmMatch.mergedFrom?.includes('Tỉnh Bình Dương'));
    assert.equal(searchRegions(fuse, 'Tỉnh Bình Dương')[0]?.code, '79');

    const quangNamRes = searchRegions(fuse, 'Quảng Nam');
    assert.equal(quangNamRes[0]?.code, '48');
    assert.ok(quangNamRes[0]?.mergedFrom?.includes('Tỉnh Quảng Nam'));

    const hoangSaRes = searchRegions(fuse, 'Hoang Sa');
    assert.ok(hoangSaRes.some((r) => r.code === '20333'));

    const hueRes = searchRegions(fuse, 'Thành phố Huế');
    assert.ok(hueRes.some((r) => r.code === '46'));

    const anGiangRes = searchRegions(fuse, 'An Giang');
    assert.ok(anGiangRes.some((r) => r.code === '91'));

    // English queries and mergedFromEn checks
    assert.equal(searchRegions(fuse, 'Quang Ninh City')[0]?.code, '22');
    assert.equal(searchRegions(fuse, 'Bac Ninh City')[0]?.code, '24');
    assert.equal(searchRegions(fuse, 'Dong Nai City')[0]?.code, '75');
    assert.equal(searchRegions(fuse, 'Hoang Sa Special Zone')[0]?.code, '20333');
    assert.equal(searchRegions(fuse, 'Ba Dinh Ward')[0]?.code, '00004');
    assert.ok(searchRegions(fuse, 'Binh Duong Province').some((r) => r.code === '79'));

    const enrichedByCode = new Map(enriched.map((e) => [e.code, e]));
    assert.equal(enrichedByCode.get('22')?.mergedFrom, undefined);
    assert.deepEqual(enrichedByCode.get('24')?.mergedFromEn, ['Bac Giang Province']);
    assert.deepEqual(enrichedByCode.get('75')?.mergedFromEn, ['Binh Phuoc Province']);
    assert.ok(enrichedByCode.get('79')?.mergedFromEn?.includes('Binh Duong Province'));

    // Localization helpers (with explicit nameEn and fallback formatting)
    assert.equal(getLocalizedRegionName({ name: 'Thành phố Hà Nội', nameEn: 'Hanoi City' }, 'vi'), 'Thành phố Hà Nội');
    assert.equal(getLocalizedRegionName({ name: 'Thành phố Hà Nội', nameEn: 'Hanoi City' }, 'en'), 'Hanoi City');
    assert.equal(getLocalizedRegionName({ name: 'Tỉnh Cao Bằng' }, 'en'), 'Cao Bang Province');
    assert.equal(getLocalizedRegionName({ name: 'Đặc khu Hoàng Sa' }, 'en'), 'Hoang Sa Special Zone');
    assert.equal(getLocalizedWardUnitType('Phường', 'en'), 'Ward');
    assert.equal(getLocalizedWardUnitType('Xã', 'en'), 'Commune');
    assert.equal(getLocalizedWardUnitType('Đặc khu', 'en'), 'Special Zone');
    assert.equal(getLocalizedWardUnitType('Đặc khu', 'vi'), 'Đặc khu');
  });

  it('builds search index from GeoJSON collections and resolves 3-tier drill states cleanly', () => {
    assert.equal(inferAdminLevelFromCode('VN'), 'country');
    assert.equal(inferAdminLevelFromCode('01'), 'province');
    assert.equal(inferAdminLevelFromCode('00004'), 'ward');

    assert.equal(hasSubordinateBoundaries('VN', 'country'), true);
    assert.equal(hasSubordinateBoundaries('01', 'province'), true);
    assert.equal(hasSubordinateBoundaries('00004', 'ward'), false);

    assert.equal(getRecommendedZoom('country'), 5.5);
    assert.equal(getRecommendedZoom('province', true), 8.2);
    assert.equal(getRecommendedZoom('province', false), 7.8);
    assert.equal(getRecommendedZoom('ward', false), 11.2);

    const wards01 = wardCollectionsByProvince.get('01')!;
    const entries = buildSearchIndexFromCollections(
      [countryGeo, provincesGeo, wards01],
      mapping63To34
    );
    assert.equal(entries.length, 1 + 34 + wards01.features.length);

    const regionMap: Record<string, RegionProperties> = {};
    for (const e of entries) {
      regionMap[e.code] = {
        code: e.code,
        name: e.name,
        level: e.level,
        parentCode: e.parentCode,
        center: e.center,
        unitType: e.unitType,
        areaKm2: e.areaKm2,
      };
    }

    const wardDrill = resolveDrillStateForRegion(regionMap['00004'], regionMap);
    assert.equal(wardDrill.nextLevel, 'ward');
    assert.ok(wardDrill.zoom <= 11.5 && wardDrill.zoom >= 9.2);
    assert.deepEqual(
      wardDrill.trail.map((b) => b.code),
      ['VN', '01']
    );

    const provDrill = resolveDrillStateForRegion(regionMap['01'], regionMap);
    assert.equal(provDrill.nextLevel, 'ward');
    assert.ok(provDrill.zoom <= 8.5 && provDrill.zoom >= 6.5);
    assert.deepEqual(
      provDrill.trail.map((b) => b.code),
      ['VN', '01']
    );

    const countryDrill = resolveDrillStateForRegion(regionMap['VN'], regionMap);
    assert.equal(countryDrill.nextLevel, 'province');
    assert.deepEqual(
      countryDrill.trail.map((b) => b.code),
      ['VN']
    );
  });

  it('extractRegionProperties parses serialized MapLibre centers and ward metadata safely', () => {
    const parsed = extractRegionProperties(
      {
        code: '00004',
        name: 'Phường Ba Đình',
        level: 'ward',
        parentCode: '01',
        center: '[105.83806, 21.03853]',
        bbox: '[105.8266, 21.02825, 105.85037, 21.05063]',
        unitType: 'Phường',
        areaKm2: 2.97,
      },
      'province',
      [106.0, 16.0]
    );
    assert.deepEqual(parsed, {
      code: '00004',
      name: 'Phường Ba Đình',
      level: 'ward',
      parentCode: '01',
      center: [105.83806, 21.03853],
      bbox: [105.8266, 21.02825, 105.85037, 21.05063],
      unitType: 'Phường',
      areaKm2: 2.97,
    });

    const malformedCenter = extractRegionProperties(
      {
        code: '00004',
        name: 'Phường Ba Đình',
        level: 'invalid-tier',
        center: '[null, "bad"]',
      },
      'ward',
      [105.85, 21.02]
    );
    assert.equal(malformedCenter?.level, 'ward');
    assert.deepEqual(malformedCenter?.center, [105.85, 21.02]);

    assert.equal(extractRegionProperties({ name: 'Missing code' }), null);
  });

  it('deduplicates duplicate region codes in buildSearchIndexFromCollections', () => {
    const dupCol: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { code: '01', name: 'Thành phố Hà Nội', level: 'province', center: [105.85, 21.03] },
          geometry: { type: 'Point', coordinates: [105.85, 21.03] },
        },
        {
          type: 'Feature',
          properties: { code: '01', name: 'Thành phố Hà Nội', level: 'province', center: [105.85, 21.03] },
          geometry: { type: 'Point', coordinates: [105.85, 21.03] },
        },
      ],
    };
    const entries = buildSearchIndexFromCollections([dupCol], mapping63To34);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].code, '01');
  });
});
