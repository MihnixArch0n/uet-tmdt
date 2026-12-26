import { expect, test } from '@playwright/test';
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

test.describe('Static 6-layer data integrity (HTTP 200 & schema)', () => {
  test('serves all 7 public/data files with HTTP 200 and valid cross-layer schemas', async ({
    request,
  }) => {
    const paths = [
      '/data/province.geojson',
      '/data/wards.geojson',
      '/data/ward_demographics.json',
      '/data/roads.geojson',
      '/data/pois.geojson',
      '/data/companies.geojson',
      '/data/search_index.json',
    ];

    const responses = await Promise.all(paths.map((p) => request.get(p)));
    for (let i = 0; i < responses.length; i++) {
      expect(responses[i].status(), `${paths[i]} should return HTTP 200`).toBe(200);
    }

    const [province, wards, demos, roads, pois, companies, searchIndex] = (await Promise.all(
      responses.map((r) => r.json()),
    )) as [
      ProvinceBoundaryCollection,
      WardBoundaryCollection,
      WardDemographicMetric[],
      RoadCollection,
      PoiCollection,
      CompanyCollection,
      MarketSearchEntry[],
    ];

    // Layer 1: province (official)
    expect(province.features).toHaveLength(1);
    expect(province.features[0].properties.code).toBe(ACTIVE_PROVINCE.code);
    expect(province.features[0].properties.dataSource).toBe('official');

    // Layer 2: active province wards (official)
    expect(wards.features).toHaveLength(ACTIVE_PROVINCE.wardCount);
    const wardCodes = new Set(wards.features.map((w) => w.properties.code));
    expect(wardCodes.size).toBe(ACTIVE_PROVINCE.wardCount);
    for (const w of wards.features) {
      expect(w.properties.dataSource).toBe('official');
    }

    // Layer 5: 1 province + ward demographics (100% official)
    expect(demos).toHaveLength(ACTIVE_PROVINCE.wardCount + 1);
    const provDemo = demos.find((d) => d.level === 'province');
    expect(provDemo?.dataSource).toBe('official');
    const wardDemos = demos.filter((d) => d.level === 'ward');
    expect(wardDemos).toHaveLength(ACTIVE_PROVINCE.wardCount);
    for (const d of wardDemos) {
      expect(d.dataSource).toBe('official');
      expect(wardCodes.has(d.code)).toBe(true);
      expect(typeof d.population).toBe('number');
      expect((d.population ?? 0) > 0).toBe(true);
    }

    // Layer 3: roads (100% official)
    expect(roads.features.length).toBeGreaterThan(0);
    const seenRoadClasses = new Set(roads.features.map((r) => r.properties.roadClass));
    for (const cls of ALL_ROAD_CLASSES) {
      expect(seenRoadClasses.has(cls)).toBe(true);
    }
    for (const rf of roads.features) {
      expect(rf.properties.dataSource).toBe('official');
    }

    // Layer 4: POIs (6 categories, 100% official)
    expect(pois.features.length).toBeGreaterThan(0);
    const seenPoiCats = new Set(pois.features.map((p) => p.properties.category));
    for (const cat of ALL_POI_CATEGORIES) {
      expect(seenPoiCats.has(cat)).toBe(true);
    }
    for (const pf of pois.features) {
      expect(pf.properties.dataSource).toBe('official');
    }

    // Layer 6: official companies (unique taxCode, 7 industries, valid optional employeeBand, 100% inside ward)
    expect(companies.features.length).toBeGreaterThan(0);
    const wardByCode = new Map(wards.features.map((w) => [w.properties.code, w]));
    const seenIndustries = new Set<string>();
    const seenTaxCodes = new Set<string>();
    for (const cf of companies.features) {
      expect(cf.properties.dataSource).toBe('official');
      const taxCode = (cf.properties.taxCode ?? '').trim();
      expect(taxCode.length).toBeGreaterThan(0);
      expect(seenTaxCodes.has(taxCode), `Duplicate taxCode ${taxCode}`).toBe(false);
      seenTaxCodes.add(taxCode);
      seenIndustries.add(cf.properties.industry);
      if (cf.properties.employeeBand != null) {
        expect((ALL_EMPLOYEE_BANDS as readonly string[]).includes(cf.properties.employeeBand)).toBe(
          true,
        );
      }
      const ward = wardByCode.get(cf.properties.wardCode);
      expect(ward, `Missing ward ${cf.properties.wardCode} for company ${cf.properties.id}`).toBeDefined();
      const inside = turf.booleanPointInPolygon(
        turf.point(cf.geometry.coordinates as [number, number]),
        ward as unknown as Parameters<typeof turf.booleanPointInPolygon>[1],
      );
      expect(inside, `Company ${cf.properties.id} outside ward ${cf.properties.wardCode}`).toBe(true);
    }
    for (const ind of ALL_COMPANY_INDUSTRIES) {
      expect(seenIndustries.has(ind)).toBe(true);
    }

    // Search index (all 5 entity types)
    const seenEntityTypes = new Set<SearchEntityType>(searchIndex.map((s) => s.entityType));
    for (const type of ['province', 'ward', 'company', 'poi', 'road'] as SearchEntityType[]) {
      expect(seenEntityTypes.has(type)).toBe(true);
    }
  });
});
