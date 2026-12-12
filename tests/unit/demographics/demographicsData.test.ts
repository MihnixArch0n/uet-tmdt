import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { DemographicRecord } from '@/components/analytics/demographicHelpers';
import type { EcommerceMetric } from '@/types/market';

const ROOT_DIR = process.cwd();
const DEMOGRAPHICS_PATH = path.join(ROOT_DIR, 'public', 'data', 'demographics.json');
const ECOMMERCE_PATH = path.join(ROOT_DIR, 'public', 'data', 'ecommerce.json');
const BOUNDARIES_DIR = path.join(ROOT_DIR, 'public', 'data', 'boundaries');

const demographics = JSON.parse(
  fs.readFileSync(DEMOGRAPHICS_PATH, 'utf8')
) as DemographicRecord[];
const ecommerce = JSON.parse(
  fs.readFileSync(ECOMMERCE_PATH, 'utf8')
) as EcommerceMetric[];
const boundaryFiles = ['country.geojson', 'provinces.geojson', 'districts.geojson', 'wards.geojson'];
const boundariesFeatures = boundaryFiles.flatMap((file) => {
  const fc = JSON.parse(
    fs.readFileSync(path.join(BOUNDARIES_DIR, file), 'utf8')
  ) as GeoJSON.FeatureCollection;
  return fc.features;
});

describe('public/data/demographics.json — schema & cross-layer integrity', () => {
  it('contains 113 unique records including explicit national record VN', () => {
    assert.ok(Array.isArray(demographics));
    assert.equal(demographics.length, 113);

    const codes = new Set<string>();
    for (const row of demographics) {
      assert.equal(typeof row.code, 'string');
      assert.ok(row.code.trim().length > 0, 'code must be non-empty');
      assert.ok(!codes.has(row.code), `duplicate code found: ${row.code}`);
      codes.add(row.code);
    }

    const national = demographics.find((r) => r.code === 'VN');
    assert.ok(national, 'explicit national record VN must exist');
    assert.equal(national.dataSource, 'official');
    assert.ok(
      typeof national.population === 'number' && national.population > 100_000_000,
      'VN population should reflect GSO 2024 census (>100M)'
    );
  });

  it('aligns 100% of administrative codes with Layer 3 (ecommerce.json) and Layer 1 boundaries', () => {
    const demoCodes = new Set(demographics.map((r) => r.code));
    const ecomCodes = new Set(ecommerce.map((r) => r.code));

    const missingInDemo = [...ecomCodes].filter((code) => !demoCodes.has(code));
    const extraInDemo = [...demoCodes].filter((code) => !ecomCodes.has(code));

    assert.deepEqual(missingInDemo, [], `codes missing in demographics.json: ${missingInDemo.join(', ')}`);
    assert.deepEqual(extraInDemo, [], `unexpected extra codes in demographics.json: ${extraInDemo.join(', ')}`);

    assert.equal(boundariesFeatures.length, 113, 'Layer 1 boundaries must cover all 113 codes');
    const boundaryCodes = new Set(
      boundariesFeatures.map((feature) => String(feature.properties?.code ?? ''))
    );

    for (const feature of boundariesFeatures) {
      const code = String(feature.properties?.code ?? '');
      assert.ok(demoCodes.has(code), `boundary code ${code} missing in demographics.json`);
    }
    for (const code of demoCodes) {
      assert.ok(boundaryCodes.has(code), `demographics code ${code} missing in Layer 1 boundaries`);
    }
  });

  it('enforces valid ranges, percentage sums (~100%), source provenance, and truthful null preservation', () => {
    let nullAgeCount = 0;

    for (const row of demographics) {
      assert.ok(
        row.dataSource === 'official' || row.dataSource === 'estimated',
        `invalid dataSource for ${row.code}`
      );
      assert.ok(
        typeof row.sourceLabel === 'string' && row.sourceLabel.trim().length > 0,
        `missing sourceLabel for ${row.code}`
      );
      assert.equal(typeof row.referenceYear, 'number', `missing referenceYear for ${row.code}`);

      if (row.population !== null) {
        assert.ok(
          typeof row.population === 'number' && Number.isFinite(row.population) && row.population >= 0,
          `invalid population for ${row.code}`
        );
      }
      if (row.density !== null) {
        assert.ok(
          typeof row.density === 'number' && Number.isFinite(row.density) && row.density >= 0,
          `invalid density for ${row.code}`
        );
      }
      if (row.urbanizationRate !== null) {
        assert.ok(
          typeof row.urbanizationRate === 'number' &&
            Number.isFinite(row.urbanizationRate) &&
            row.urbanizationRate >= 0 &&
            row.urbanizationRate <= 100,
          `invalid urbanizationRate for ${row.code}`
        );
      }

      if (row.genderRatio !== null) {
        const { male, female } = row.genderRatio;
        assert.ok(typeof male === 'number' && typeof female === 'number');
        const sum = male + female;
        assert.ok(
          Math.abs(sum - 100) <= 0.2,
          `genderRatio sum (${sum}) out of tolerance for ${row.code}`
        );
      }

      if (row.ageGroups === null) {
        nullAgeCount += 1;
      } else {
        const { under18, genZ, workingAge, above45 } = row.ageGroups;
        assert.ok(
          typeof under18 === 'number' &&
            typeof genZ === 'number' &&
            typeof workingAge === 'number' &&
            typeof above45 === 'number',
          `unexpected partial non-numeric ageGroups for ${row.code}`
        );
        const sum = under18 + genZ + workingAge + above45;
        assert.ok(
          Math.abs(sum - 100) <= 0.2,
          `ageGroups sum (${sum}) out of tolerance for ${row.code}`
        );
      }
    }

    assert.ok(
      nullAgeCount >= 1,
      'dataset should preserve null for unavailable ward-level age breakdowns rather than coercing to 0'
    );
  });
});
