import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { AdminLevel, EcommerceMetric, RegionProperties } from '@/types/market';
import type { Province63To34Entry } from '@/types/boundaries';
import type { DemographicRecord } from '@/components/analytics/demographicHelpers';
import {
  buildSearchIndexFromCollections,
  createRegionSearchFuse,
  extractRegionProperties,
  getRecommendedZoom,
  hasSubordinateBoundaries,
  normalizeVietnameseText,
  resolveDrillStateForRegion,
  searchRegions,
} from '@/lib/boundaries';

const ROOT_DIR = process.cwd();
const BOUNDARIES_DIR = path.join(ROOT_DIR, 'public', 'data', 'boundaries');
const DEMOGRAPHICS_PATH = path.join(ROOT_DIR, 'public', 'data', 'demographics.json');
const ECOMMERCE_PATH = path.join(ROOT_DIR, 'public', 'data', 'ecommerce.json');
const MAX_BYTES = 2 * 1024 * 1024;

function readJson<T>(filePath: string): T {
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
}

const countryGeo = readJson<GeoJSON.FeatureCollection>(path.join(BOUNDARIES_DIR, 'country.geojson'));
const provincesGeo = readJson<GeoJSON.FeatureCollection>(path.join(BOUNDARIES_DIR, 'provinces.geojson'));
const districtsGeo = readJson<GeoJSON.FeatureCollection>(path.join(BOUNDARIES_DIR, 'districts.geojson'));
const wardsGeo = readJson<GeoJSON.FeatureCollection>(path.join(BOUNDARIES_DIR, 'wards.geojson'));
const mapping63To34 = readJson<Province63To34Entry[]>(
  path.join(BOUNDARIES_DIR, 'mapping_63_to_34.json')
);
const demographics = readJson<DemographicRecord[]>(DEMOGRAPHICS_PATH);
const ecommerce = readJson<EcommerceMetric[]>(ECOMMERCE_PATH);

function getAllRings(geometry: GeoJSON.Geometry): number[][][] {
  if (geometry.type === 'Polygon') return geometry.coordinates;
  if (geometry.type === 'MultiPolygon') return geometry.coordinates.flat();
  return [];
}

describe('Layer 1 Boundaries — 113-code parity, file sizes & territorial sovereignty', () => {
  it('keeps every boundary asset strictly under 2 MB (2,097,152 bytes)', () => {
    const files = [
      'country.geojson',
      'provinces.geojson',
      'districts.geojson',
      'wards.geojson',
      'mapping_63_to_34.json',
    ];
    for (const file of files) {
      const size = fs.statSync(path.join(BOUNDARIES_DIR, file)).size;
      assert.ok(size > 0, `${file} must not be empty`);
      assert.ok(size < MAX_BYTES, `${file} (${size} bytes) must be < ${MAX_BYTES} bytes`);
    }
  });

  it('contains exact 1 + 63 + 29 + 20 = 113 unique codes matching demographics.json & ecommerce.json', () => {
    assert.equal(countryGeo.features.length, 1);
    assert.equal(provincesGeo.features.length, 63);
    assert.equal(districtsGeo.features.length, 29);
    assert.equal(wardsGeo.features.length, 20);
    assert.equal(mapping63To34.length, 63);

    const allFeatures = [
      ...countryGeo.features,
      ...provincesGeo.features,
      ...districtsGeo.features,
      ...wardsGeo.features,
    ];

    const boundaryCodes = new Set<string>();
    for (const feat of allFeatures) {
      const code = String(feat.properties?.code ?? '');
      assert.ok(code.length > 0, 'Feature code must be non-empty');
      assert.ok(!boundaryCodes.has(code), `Duplicate boundary code: ${code}`);
      boundaryCodes.add(code);
    }

    assert.equal(boundaryCodes.size, 113);

    const demoCodes = new Set(demographics.map((d) => d.code));
    const ecomCodes = new Set(ecommerce.map((e) => e.code));

    assert.deepEqual(
      [...demoCodes].filter((c) => !boundaryCodes.has(c)),
      [],
      'Every demographics.json code must exist in Layer 1 boundaries'
    );
    assert.deepEqual(
      [...ecomCodes].filter((c) => !boundaryCodes.has(c)),
      [],
      'Every ecommerce.json code must exist in Layer 1 boundaries'
    );
    assert.deepEqual(
      [...boundaryCodes].filter((c) => !demoCodes.has(c)),
      [],
      'No orphaned boundary codes outside demographics.json'
    );
  });

  it('validates RegionProperties schema and [lng, lat] coordinates across all 113 features', () => {
    const groups: Array<{ level: AdminLevel; fc: GeoJSON.FeatureCollection }> = [
      { level: 'country', fc: countryGeo },
      { level: 'province', fc: provincesGeo },
      { level: 'district', fc: districtsGeo },
      { level: 'ward', fc: wardsGeo },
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
      }
    }
  });

  it('explicitly includes Hoang Sa and Truong Sa archipelagos in country.geojson and provinces.geojson', () => {
    const checkArchipelagos = (geom: GeoJSON.Geometry, label: string) => {
      const rings = getAllRings(geom);
      const hasHoangSa = rings.some((ring) =>
        ring.some(([lng, lat]) => lng > 111 && lat >= 15.5 && lat <= 17.5)
      );
      const hasTruongSa = rings.some((ring) =>
        ring.some(([lng, lat]) => lng > 111 && lat >= 7 && lat <= 12)
      );
      return { hasHoangSa, hasTruongSa, label };
    };

    const vnCheck = checkArchipelagos(countryGeo.features[0].geometry, 'VN');
    assert.equal(vnCheck.hasHoangSa, true, 'country.geojson must include Hoang Sa');
    assert.equal(vnCheck.hasTruongSa, true, 'country.geojson must include Truong Sa');

    const daNang = provincesGeo.features.find((f) => f.properties?.code === 'VN-DN');
    const khanhHoa = provincesGeo.features.find((f) => f.properties?.code === 'VN-34');
    assert.ok(daNang, 'VN-DN must exist');
    assert.ok(khanhHoa, 'VN-34 must exist');

    assert.equal(
      checkArchipelagos(daNang.geometry, 'VN-DN').hasHoangSa,
      true,
      'VN-DN must include Hoang Sa polygons'
    );
    assert.equal(
      checkArchipelagos(khanhHoa.geometry, 'VN-34').hasTruongSa,
      true,
      'VN-34 must include Truong Sa polygons'
    );
  });
});

describe('Vietnamese Normalization, 63<->34 Fuzzy Search & Drill-Down Resolution', () => {
  it('normalizes accented, unaccented, đ/d, tone variants, and punctuation consistently', () => {
    assert.equal(normalizeVietnameseText('Thành phố Đà Nẵng'), 'thanh pho da nang');
    assert.equal(normalizeVietnameseText('Quận Cầu Giấy'), 'quan cau giay');
    assert.equal(normalizeVietnameseText('Tỉnh Hoà Bình'), normalizeVietnameseText('Tỉnh Hòa Bình'));
    assert.equal(normalizeVietnameseText('Tỉnh Bà Rịa - Vũng Tàu'), 'tinh ba ria vung tau');
    assert.equal(normalizeVietnameseText('TP. Hồ Chí Minh'), 'tp ho chi minh');
  });

  it('searches all 113 units with accented, unaccented, abbreviation, and 63<->34 alias queries', () => {
    const entries = buildSearchIndexFromCollections(
      [countryGeo, provincesGeo, districtsGeo, wardsGeo],
      mapping63To34
    );
    assert.equal(entries.length, 113);

    const fuse = createRegionSearchFuse(entries);

    const dnRes = searchRegions(fuse, 'Đà Nẵng');
    assert.equal(dnRes[0]?.code, 'VN-DN');

    const cgRes = searchRegions(fuse, 'cau giay');
    assert.equal(cgRes[0]?.code, '005');

    const bnRes = searchRegions(fuse, 'ben nghe');
    assert.equal(bnRes[0]?.code, '26740');

    const hcmRes = searchRegions(fuse, 'HCM');
    assert.equal(hcmRes[0]?.code, 'VN-SG');

    const hueRes = searchRegions(fuse, 'Thành phố Huế');
    assert.ok(
      hueRes.some((r) => r.code === 'VN-26'),
      'Post-2025 Thành phố Huế must match VN-26'
    );

    const agRes = searchRegions(fuse, 'An Giang');
    assert.ok(
      agRes.some((r) => r.code === 'VN-44'),
      'An Giang must match VN-44'
    );
  });

  it('resolves subordinate drill-down flags, zoom levels, and full breadcrumb trails', () => {
    assert.equal(hasSubordinateBoundaries('VN-HN', 'province'), true);
    assert.equal(hasSubordinateBoundaries('VN-01', 'province'), false);
    assert.equal(hasSubordinateBoundaries('005', 'district'), true);
    assert.equal(hasSubordinateBoundaries('001', 'district'), false);
    assert.equal(getRecommendedZoom('ward', false), 14.5);

    const entries = buildSearchIndexFromCollections(
      [countryGeo, provincesGeo, districtsGeo, wardsGeo],
      mapping63To34
    );
    const regionMap: Record<string, RegionProperties> = {};
    for (const e of entries) {
      regionMap[e.code] = {
        code: e.code,
        name: e.name,
        level: e.level,
        parentCode: e.parentCode,
        center: e.center,
      };
    }

    const wardDrill = resolveDrillStateForRegion(regionMap['00167'], regionMap);
    assert.equal(wardDrill.nextLevel, 'ward');
    assert.deepEqual(
      wardDrill.trail.map((b) => b.code),
      ['VN', 'VN-HN', '005']
    );

    const provDrill = resolveDrillStateForRegion(regionMap['VN-HN'], regionMap);
    assert.equal(provDrill.nextLevel, 'district');
    assert.deepEqual(
      provDrill.trail.map((b) => b.code),
      ['VN', 'VN-HN']
    );
  });

  it('extractRegionProperties parses serialized MapLibre centers and falls back safely on malformed inputs', () => {
    const parsed = extractRegionProperties(
      {
        code: '005',
        name: 'Quận Cầu Giấy',
        level: 'district',
        parentCode: 'VN-HN',
        center: '[105.79, 21.03]',
      },
      'province',
      [106.0, 16.0]
    );
    assert.deepEqual(parsed, {
      code: '005',
      name: 'Quận Cầu Giấy',
      level: 'district',
      parentCode: 'VN-HN',
      center: [105.79, 21.03],
    });

    const malformedCenter = extractRegionProperties(
      {
        code: '005',
        name: 'Quận Cầu Giấy',
        level: 'invalid-tier',
        center: '[null, "bad"]',
      },
      'district',
      [105.85, 21.02]
    );
    assert.equal(malformedCenter?.level, 'district');
    assert.deepEqual(malformedCenter?.center, [105.85, 21.02]);

    assert.equal(extractRegionProperties({ name: 'Missing code' }), null);
  });

  it('deduplicates duplicate region codes in buildSearchIndexFromCollections', () => {
    const dupCol: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { code: 'VN-HN', name: 'Thành phố Hà Nội', level: 'province', center: [105.85, 21.03] },
          geometry: { type: 'Point', coordinates: [105.85, 21.03] },
        },
        {
          type: 'Feature',
          properties: { code: 'VN-HN', name: 'Thành phố Hà Nội', level: 'province', center: [105.85, 21.03] },
          geometry: { type: 'Point', coordinates: [105.85, 21.03] },
        },
      ],
    };
    const entries = buildSearchIndexFromCollections([dupCol], mapping63To34);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].code, 'VN-HN');
  });
});
