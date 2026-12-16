import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { PoiCategory, PoiFeature } from '@/types/market';

const ROOT_DIR = process.cwd();
const POIS_PATH = path.join(ROOT_DIR, 'public', 'data', 'pois.geojson');
const PROVINCES_PATH = path.join(ROOT_DIR, 'public', 'data', 'boundaries', 'provinces.geojson');
const MAX_BYTES = 2 * 1024 * 1024;

const VALID_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
  'mall',
  'supermarket',
]);

const FALSE_POSITIVE_NOISE_PATTERNS = [
  /\bkho bạc\b/i,
  /^khóm\b/i,
  /thanh tra giao thông/i,
  /vận tải du lịch/i,
];

describe('public/data/pois.geojson — Layer 4 schema & coverage verification', () => {
  it('exists and stays lightweight (< 2 MB)', () => {
    assert.equal(fs.existsSync(POIS_PATH), true, 'pois.geojson must exist');
    const stats = fs.statSync(POIS_PATH);
    assert.ok(
      stats.size < MAX_BYTES,
      `Expected pois.geojson < 2 MB, got ${(stats.size / 1024 / 1024).toFixed(2)} MB`
    );
  });

  it('contains >= 3,500 deduplicated features mapped to 34 official 2-digit GSO province codes', () => {
    const raw = JSON.parse(fs.readFileSync(POIS_PATH, 'utf8')) as {
      type: string;
      features: PoiFeature[];
    };
    const provinces = JSON.parse(
      fs.readFileSync(PROVINCES_PATH, 'utf8')
    ) as GeoJSON.FeatureCollection;
    const validRegionCodes = new Set(
      provinces.features.map((f) => String(f.properties?.code ?? ''))
    );
    assert.equal(validRegionCodes.size, 34);

    assert.equal(raw.type, 'FeatureCollection');
    assert.ok(Array.isArray(raw.features));
    assert.ok(
      raw.features.length >= 3500,
      `Expected >= 3,500 POIs, got ${raw.features.length}`
    );

    const seenIds = new Set<string>();
    const provinceCounts = new Map<string, number>();

    for (const feature of raw.features) {
      assert.equal(feature.type, 'Feature');
      assert.equal(feature.geometry?.type, 'Point');
      assert.equal(feature.geometry.coordinates.length, 2);

      const [lng, lat] = feature.geometry.coordinates;
      assert.equal(typeof lng, 'number');
      assert.equal(typeof lat, 'number');
      assert.ok(lng >= 101 && lng <= 118, `Longitude out of Vietnam range: ${lng}`);
      assert.ok(lat >= 6 && lat <= 24, `Latitude out of Vietnam range: ${lat}`);

      const props = feature.properties;
      assert.ok(props, 'Feature properties required');
      assert.equal(typeof props.id, 'string');
      assert.ok(props.id.length > 0);
      assert.equal(seenIds.has(props.id), false, `Duplicate POI id: ${props.id}`);
      seenIds.add(props.id);

      assert.equal(typeof props.name, 'string');
      assert.ok(props.name.trim().length > 0, `Empty POI name on ${props.id}`);
      for (const noisePattern of FALSE_POSITIVE_NOISE_PATTERNS) {
        assert.equal(
          noisePattern.test(props.name),
          false,
          `Unexpected false-positive noise POI name "${props.name}" on ${props.id}`
        );
      }

      assert.ok(
        VALID_CATEGORIES.has(props.category),
        `Invalid POI category "${props.category}" on ${props.id}`
      );

      if (props.brand !== undefined) {
        assert.equal(typeof props.brand, 'string');
        assert.ok(props.brand.trim().length > 0);
      }

      assert.equal(typeof props.address, 'string');
      assert.ok(
        props.address.trim().length > 0,
        `Empty address on ${props.id}`
      );

      assert.equal(typeof props.regionCode, 'string');
      assert.match(
        props.regionCode,
        /^\d{2}$/,
        `Expected 2-digit GSO regionCode on ${props.id}, got "${props.regionCode}"`
      );
      assert.ok(
        validRegionCodes.has(props.regionCode),
        `Unknown regionCode "${props.regionCode}" on ${props.id}`
      );

      provinceCounts.set(
        props.regionCode,
        (provinceCounts.get(props.regionCode) ?? 0) + 1
      );
    }

    assert.ok(
      (provinceCounts.get('01') ?? 0) >= 150,
      `Expected dense Hanoi (01) coverage, got ${provinceCounts.get('01') ?? 0}`
    );
    assert.ok(
      (provinceCounts.get('79') ?? 0) >= 150,
      `Expected dense HCMC (79) coverage, got ${provinceCounts.get('79') ?? 0}`
    );
    assert.ok(
      (provinceCounts.get('48') ?? 0) >= 20,
      `Expected Da Nang (48) coverage, got ${provinceCounts.get('48') ?? 0}`
    );
  });

  it('includes both Logistics Infrastructure and Retail Competitors', () => {
    const raw = JSON.parse(fs.readFileSync(POIS_PATH, 'utf8')) as {
      features: PoiFeature[];
    };
    const categoryCounts = new Map<PoiCategory, number>();
    for (const feature of raw.features) {
      const cat = feature.properties.category;
      categoryCounts.set(cat, (categoryCounts.get(cat) ?? 0) + 1);
    }

    const logisticsTotal =
      (categoryCounts.get('warehouse') ?? 0) +
      (categoryCounts.get('post_office') ?? 0) +
      (categoryCounts.get('logistics_hub') ?? 0);
    const retailTotal =
      (categoryCounts.get('mall') ?? 0) +
      (categoryCounts.get('supermarket') ?? 0);

    assert.ok(logisticsTotal >= 800, `Expected >= 800 logistics POIs, got ${logisticsTotal}`);
    assert.ok(retailTotal >= 2500, `Expected >= 2,500 retail POIs, got ${retailTotal}`);
  });
});
