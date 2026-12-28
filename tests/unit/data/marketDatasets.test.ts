import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as turf from '@turf/turf';
import { ACTIVE_PROVINCE } from '@/config/province';
import type { MarketSearchEntry, SearchEntityType } from '@/types/boundaries';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_EMPLOYEE_BANDS,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
  type CompanyCollection,
  type PoiCollection,
  type ProvinceBoundaryCollection,
  type RoadCollection,
  type WardBoundaryCollection,
  type WardDemographicMetric,
} from '@/types/market';

const DATA_DIR = path.join(process.cwd(), 'public', 'data');

function readJson<T>(filename: string): T {
  const fullPath = path.join(DATA_DIR, filename);
  assert.ok(fs.existsSync(fullPath), `Missing dataset file: ${filename}`);
  return JSON.parse(fs.readFileSync(fullPath, 'utf8')) as T;
}

describe('public/data/ — 7 static 6-layer datasets', () => {
  const province = readJson<ProvinceBoundaryCollection>('province.geojson');
  const wards = readJson<WardBoundaryCollection>('wards.geojson');
  const wardDemographics = readJson<WardDemographicMetric[]>('ward_demographics.json');
  const roads = readJson<RoadCollection>('roads.geojson');
  const pois = readJson<PoiCollection>('pois.geojson');
  const companies = readJson<CompanyCollection>('companies.geojson');
  const searchIndex = readJson<MarketSearchEntry[]>('search_index.json');

  const wardByCode = new Map(wards.features.map((w) => [w.properties.code, w]));

  function isInsideWard(lngLat: [number, number], wardCode: string): boolean {
    const ward = wardByCode.get(wardCode);
    if (!ward) return false;
    return turf.booleanPointInPolygon(
      turf.point(lngLat),
      ward as unknown as Parameters<typeof turf.booleanPointInPolygon>[1],
    );
  }

  it(`province.geojson contains active province code "${ACTIVE_PROVINCE.code}" with valid official polygon geometry`, () => {
    assert.equal(province.type, 'FeatureCollection');
    assert.equal(province.features.length, 1);
    const feat = province.features[0];
    assert.equal(feat.properties.code, ACTIVE_PROVINCE.code);
    assert.equal(feat.properties.wardCount, ACTIVE_PROVINCE.wardCount);
    assert.equal(feat.properties.dataSource, 'official');
    assert.ok(feat.properties.areaKm2 > 0);
    assert.ok(
      feat.geometry.type === 'Polygon' || feat.geometry.type === 'MultiPolygon',
    );
  });

  it(`wards.geojson contains exactly ${ACTIVE_PROVINCE.wardCount} unique official wards matching province code`, () => {
    assert.equal(wards.type, 'FeatureCollection');
    assert.equal(wards.features.length, ACTIVE_PROVINCE.wardCount);
    const codes = new Set<string>();
    for (const wf of wards.features) {
      assert.equal(wf.properties.provinceCode, ACTIVE_PROVINCE.code);
      assert.equal(wf.properties.dataSource, 'official');
      assert.ok(wf.properties.code.length > 0);
      assert.ok(!codes.has(wf.properties.code), `Duplicate ward code ${wf.properties.code}`);
      codes.add(wf.properties.code);
      assert.ok(wf.properties.areaKm2 > 0);
      assert.ok(wf.properties.bbox.length === 4);
      assert.ok(
        wf.geometry.type === 'Polygon' || wf.geometry.type === 'MultiPolygon',
      );
    }
  });

  it(`ward_demographics.json matches 1 province + ${ACTIVE_PROVINCE.wardCount} wards 1:1 with sound sum & density`, () => {
    assert.equal(wardDemographics.length, ACTIVE_PROVINCE.wardCount + 1);
    const provinceRows = wardDemographics.filter((r) => r.level === 'province');
    const wardRows = wardDemographics.filter((r) => r.level === 'ward');
    assert.equal(provinceRows.length, 1);
    assert.equal(wardRows.length, ACTIVE_PROVINCE.wardCount);
    assert.equal(provinceRows[0].code, ACTIVE_PROVINCE.code);
    assert.equal(provinceRows[0].dataSource, 'official');

    let wardPopSum = 0;
    for (const row of wardRows) {
      assert.equal(row.dataSource, 'official', `Ward demographic ${row.code} must be official`);
      assert.ok(wardByCode.has(row.code), `Demographics ward ${row.code} missing in wards.geojson`);
      assert.ok(typeof row.population === 'number' && row.population > 0);
      assert.ok(typeof row.density === 'number' && row.density > 0);
      assert.ok(row.areaKm2 > 0);
      wardPopSum += row.population;
      const expectedDensity = row.population / row.areaKm2;
      const relErr = Math.abs(row.density - expectedDensity) / expectedDensity;
      assert.ok(
        relErr < 0.05,
        `Ward ${row.code} density mismatch: got ${row.density}, expected ~${expectedDensity.toFixed(1)}`,
      );
    }

    const provPop = provinceRows[0].population ?? 0;
    assert.ok(provPop > 0);
    assert.ok(
      Math.abs(wardPopSum - provPop) <= 100,
      `Sum of ward populations (${wardPopSum}) deviates from province (${provPop})`,
    );
  });

  it('roads.geojson contains 100% official records across all 3 road classes with positive lengthKm and valid wardCode', () => {
    assert.equal(roads.type, 'FeatureCollection');
    assert.ok(roads.features.length > 0);
    const seenClasses = new Set<string>();
    const seenIds = new Set<string>();

    for (const rf of roads.features) {
      assert.equal(rf.geometry.type, 'LineString');
      assert.ok(rf.geometry.coordinates.length >= 2);
      assert.equal(rf.properties.dataSource, 'official', `Road ${rf.properties.id} must be official`);
      assert.ok(!seenIds.has(rf.properties.id), `Duplicate road id ${rf.properties.id}`);
      seenIds.add(rf.properties.id);
      assert.ok(rf.properties.lengthKm > 0);
      assert.ok(wardByCode.has(rf.properties.wardCode), `Invalid road wardCode ${rf.properties.wardCode}`);
      assert.ok((ALL_ROAD_CLASSES as readonly string[]).includes(rf.properties.roadClass));
      seenClasses.add(rf.properties.roadClass);
    }

    for (const cls of ALL_ROAD_CLASSES) {
      assert.ok(seenClasses.has(cls), `Missing roadClass ${cls}`);
    }
  });

  it('pois.geojson contains 100% official records across all 6 categories, 100% inside ward polygons, and >= 8 POIs per ward', () => {
    assert.equal(pois.type, 'FeatureCollection');
    assert.ok(pois.features.length > 0);
    const seenCats = new Set<string>();
    const seenIds = new Set<string>();
    const poiCountByWard = new Map<string, number>();

    for (const pf of pois.features) {
      assert.equal(pf.geometry.type, 'Point');
      const [lng, lat] = pf.geometry.coordinates;
      assert.ok(Number.isFinite(lng) && Number.isFinite(lat));
      assert.ok(pf.properties.id.length > 0);
      assert.ok(!seenIds.has(pf.properties.id), `Duplicate POI id ${pf.properties.id}`);
      seenIds.add(pf.properties.id);
      assert.equal(pf.properties.dataSource, 'official', `POI ${pf.properties.id} must be official`);
      assert.ok((ALL_POI_CATEGORIES as readonly string[]).includes(pf.properties.category));
      assert.ok(wardByCode.has(pf.properties.wardCode));
      assert.ok(
        isInsideWard([lng, lat], pf.properties.wardCode),
        `POI ${pf.properties.id} (${pf.properties.name}) outside ward ${pf.properties.wardCode}`,
      );
      seenCats.add(pf.properties.category);
      poiCountByWard.set(
        pf.properties.wardCode,
        (poiCountByWard.get(pf.properties.wardCode) ?? 0) + 1,
      );
    }

    for (const cat of ALL_POI_CATEGORIES) {
      assert.ok(seenCats.has(cat), `Missing POI category ${cat}`);
    }

    const MIN_POIS_PER_WARD = 8;
    for (const wf of wards.features) {
      const count = poiCountByWard.get(wf.properties.code) ?? 0;
      assert.ok(
        count >= MIN_POIS_PER_WARD,
        `Ward ${wf.properties.code} (${wf.properties.name}) has only ${count} POIs (expected >= ${MIN_POIS_PER_WARD})`,
      );
    }
  });

  it('companies.geojson contains official records with unique taxCode, all 7 industries, and 100% ward containment', () => {
    assert.equal(companies.type, 'FeatureCollection');
    assert.ok(companies.features.length > 0);
    const seenIndustries = new Set<string>();
    const seenTaxCodes = new Set<string>();

    for (const cf of companies.features) {
      assert.equal(cf.geometry.type, 'Point');
      const [lng, lat] = cf.geometry.coordinates;
      assert.ok(Number.isFinite(lng) && Number.isFinite(lat));
      assert.equal(
        cf.properties.dataSource,
        'official',
        `Company ${cf.properties.id} must have dataSource === 'official'`,
      );
      const taxCode = (cf.properties.taxCode ?? '').trim();
      assert.ok(taxCode.length > 0, `Company ${cf.properties.id} missing taxCode`);
      assert.ok(!seenTaxCodes.has(taxCode), `Duplicate company taxCode ${taxCode}`);
      seenTaxCodes.add(taxCode);
      assert.ok((ALL_COMPANY_INDUSTRIES as readonly string[]).includes(cf.properties.industry));
      if (cf.properties.employeeBand != null) {
        assert.ok(
          (ALL_EMPLOYEE_BANDS as readonly string[]).includes(cf.properties.employeeBand),
          `Invalid employeeBand ${cf.properties.employeeBand} on ${cf.properties.id}`,
        );
      }
      assert.ok(wardByCode.has(cf.properties.wardCode));
      assert.ok(
        isInsideWard([lng, lat], cf.properties.wardCode),
        `Company ${cf.properties.id} outside ward ${cf.properties.wardCode}`,
      );
      seenIndustries.add(cf.properties.industry);
    }

    for (const ind of ALL_COMPANY_INDUSTRIES) {
      assert.ok(seenIndustries.has(ind), `Missing industry ${ind}`);
    }
  });

  it('search_index.json covers all 5 entity types with valid coordinates', () => {
    assert.ok(Array.isArray(searchIndex) && searchIndex.length > 0);
    const expectedTypes: SearchEntityType[] = ['province', 'ward', 'company', 'poi', 'road'];
    const seenTypes = new Set<SearchEntityType>();

    for (const entry of searchIndex) {
      seenTypes.add(entry.entityType);
      assert.ok(entry.code.length > 0);
      assert.ok(entry.name.length > 0);
      assert.ok(entry.normalizedName.length > 0);
      assert.ok(Array.isArray(entry.center) && entry.center.length === 2);
      assert.ok(Number.isFinite(entry.center[0]) && Number.isFinite(entry.center[1]));
      assert.ok(typeof entry.zoom === 'number' && entry.zoom > 0);
    }

    for (const type of expectedTypes) {
      assert.ok(seenTypes.has(type), `Missing search entity type: ${type}`);
    }
  });
});
