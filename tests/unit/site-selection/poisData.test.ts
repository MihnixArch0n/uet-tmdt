import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { PoiCategory, PoiFeature } from '@/types/market';

const ROOT_DIR = process.cwd();
const POIS_PATH = path.join(ROOT_DIR, 'public', 'data', 'pois.geojson');
const DEMOGRAPHICS_PATH = path.join(ROOT_DIR, 'public', 'data', 'demographics.json');

const VALID_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
  'mall',
  'supermarket',
]);

describe('public/data/pois.geojson — Layer 4 schema & coverage verification', () => {
  it('exists and stays lightweight (< 1.5 MB)', () => {
    assert.equal(fs.existsSync(POIS_PATH), true, 'pois.geojson must exist');
    const stats = fs.statSync(POIS_PATH);
    assert.ok(
      stats.size < 1.5 * 1024 * 1024,
      `Expected pois.geojson < 1.5 MB, got ${(stats.size / 1024 / 1024).toFixed(2)} MB`
    );
  });

  it('contains >= 1,000 deduplicated features conforming strictly to PoiFeature & PoiProperties', () => {
    const raw = JSON.parse(fs.readFileSync(POIS_PATH, 'utf8')) as {
      type: string;
      features: PoiFeature[];
    };
    const demographics = JSON.parse(
      fs.readFileSync(DEMOGRAPHICS_PATH, 'utf8')
    ) as Array<{ code: string }>;
    const validRegionCodes = new Set(demographics.map((d) => d.code));

    assert.equal(raw.type, 'FeatureCollection');
    assert.ok(Array.isArray(raw.features));
    assert.ok(
      raw.features.length >= 1000,
      `Expected >= 1,000 POIs, got ${raw.features.length}`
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
      (provinceCounts.get('VN-HN') ?? 0) >= 150,
      `Expected dense Hanoi coverage, got ${provinceCounts.get('VN-HN') ?? 0}`
    );
    assert.ok(
      (provinceCounts.get('VN-SG') ?? 0) >= 150,
      `Expected dense HCMC coverage, got ${provinceCounts.get('VN-SG') ?? 0}`
    );
    assert.ok(
      (provinceCounts.get('VN-DN') ?? 0) >= 20,
      `Expected Da Nang coverage, got ${provinceCounts.get('VN-DN') ?? 0}`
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

    assert.ok(logisticsTotal >= 250, `Expected >= 250 logistics POIs, got ${logisticsTotal}`);
    assert.ok(retailTotal >= 500, `Expected >= 500 retail POIs, got ${retailTotal}`);
  });
});
