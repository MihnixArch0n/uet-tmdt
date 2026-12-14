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

const countryGeo = JSON.parse(
  fs.readFileSync(path.join(BOUNDARIES_DIR, 'country.geojson'), 'utf8')
) as GeoJSON.FeatureCollection;
const provincesGeo = JSON.parse(
  fs.readFileSync(path.join(BOUNDARIES_DIR, 'provinces.geojson'), 'utf8')
) as GeoJSON.FeatureCollection;

const boundaryFeatures = [...countryGeo.features, ...provincesGeo.features];

describe('public/data/demographics.json — GSO 2025 35-record schema & cross-layer integrity', () => {
  it('contains strictly 35 records (VN + 34 provinces) with zero synthetic ward records', () => {
    assert.ok(Array.isArray(demographics));
    assert.equal(demographics.length, 35);

    const codes = new Set<string>();
    for (const row of demographics) {
      assert.equal(typeof row.code, 'string');
      assert.ok(
        row.code === 'VN' || /^\d{2}$/.test(row.code),
        `Unexpected non-national/non-province code in demographics.json: ${row.code}`
      );
      assert.ok(!codes.has(row.code), `duplicate code found: ${row.code}`);
      codes.add(row.code);
    }

    const national = demographics.find((r) => r.code === 'VN');
    assert.ok(national, 'explicit national record VN must exist');
    assert.equal(national.dataSource, 'official');
    assert.equal(national.referenceYear, 2025);
    assert.ok(
      typeof national.population === 'number' && national.population > 100_000_000,
      'VN population should reflect GSO 2025 (~102.3M)'
    );
    assert.ok(
      typeof national.areaKm2 === 'number' && national.areaKm2 > 330_000,
      'VN areaKm2 should reflect official GSO 2025 (~332,144 km²)'
    );
  });

  it('aligns 100% of 35 administrative codes with Layer 3 (ecommerce.json) and Layer 1 Country + 34 Provinces', () => {
    const demoCodes = new Set(demographics.map((r) => r.code));
    const ecomCodes = new Set(ecommerce.map((r) => r.code));

    assert.deepEqual([...demoCodes].sort(), [...ecomCodes].sort());

    assert.equal(boundaryFeatures.length, 35, 'Country + 34 provinces must total 35 features');
    const boundaryCodes = new Set(
      boundaryFeatures.map((feature) => String(feature.properties?.code ?? ''))
    );

    assert.deepEqual([...demoCodes].sort(), [...boundaryCodes].sort());
  });

  it('enforces official GSO 2025 fields, areaKm2, percentage sums (~100%), and estimatedFields provenance', () => {
    for (const row of demographics) {
      assert.equal(row.dataSource, 'official', `expected official dataSource for ${row.code}`);
      assert.equal(row.referenceYear, 2025, `expected referenceYear 2025 for ${row.code}`);
      assert.ok(
        typeof row.sourceLabel === 'string' && row.sourceLabel.trim().length > 0,
        `missing sourceLabel for ${row.code}`
      );
      assert.deepEqual(
        row.estimatedFields,
        ['ageGroups'],
        `expected estimatedFields: ['ageGroups'] for ${row.code}`
      );

      assert.ok(
        typeof row.areaKm2 === 'number' && Number.isFinite(row.areaKm2) && row.areaKm2 > 0,
        `invalid areaKm2 for ${row.code}`
      );
      assert.ok(
        typeof row.population === 'number' && Number.isFinite(row.population) && row.population > 0,
        `invalid population for ${row.code}`
      );
      assert.ok(
        typeof row.density === 'number' && Number.isFinite(row.density) && row.density > 0,
        `invalid density for ${row.code}`
      );
      assert.ok(
        typeof row.urbanizationRate === 'number' &&
          Number.isFinite(row.urbanizationRate) &&
          row.urbanizationRate >= 0 &&
          row.urbanizationRate <= 100,
        `invalid urbanizationRate for ${row.code}`
      );

      assert.ok(row.genderRatio !== null, `genderRatio must be non-null for ${row.code}`);
      const { male, female } = row.genderRatio;
      assert.ok(typeof male === 'number' && typeof female === 'number');
      const genderSum = male + female;
      assert.ok(
        Math.abs(genderSum - 100) <= 0.2,
        `genderRatio sum (${genderSum}) out of tolerance for ${row.code}`
      );

      assert.ok(row.ageGroups !== null, `ageGroups must be populated for ${row.code}`);
      const { under18, genZ, workingAge, above45 } = row.ageGroups;
      assert.ok(
        typeof under18 === 'number' &&
          typeof genZ === 'number' &&
          typeof workingAge === 'number' &&
          typeof above45 === 'number',
        `unexpected non-numeric ageGroups for ${row.code}`
      );
      const ageSum = under18 + genZ + workingAge + above45;
      assert.ok(
        Math.abs(ageSum - 100) <= 0.2,
        `ageGroups sum (${ageSum}) out of tolerance for ${row.code}`
      );
    }

    const hcm = demographics.find((r) => r.code === '79');
    assert.ok(hcm && typeof hcm.population === 'number' && hcm.population > 13_000_000);
  });
});
