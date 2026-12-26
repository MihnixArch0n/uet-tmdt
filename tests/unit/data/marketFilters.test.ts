import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeProvinceSummary,
  computeWardSummary,
  filterCompanies,
  filterPois,
  filterRoads,
  getMatchingWardCodes,
  normalizeQuery,
} from '@/lib/marketData';
import {
  DEFAULT_MARKET_FILTERS,
  type CompanyCollection,
  type PoiCollection,
  type ProvinceBoundaryCollection,
  type RoadCollection,
  type WardBoundaryCollection,
  type WardDemographicMetric,
} from '@/types/market';

const province: ProvinceBoundaryCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[106, 20], [108, 20], [108, 22], [106, 22], [106, 20]]] },
      properties: {
        code: '22',
        name: 'Thành phố Quảng Ninh',
        center: [107, 21],
        bbox: [106, 20, 108, 22],
        areaKm2: 100,
        wardCount: 2,
        dataSource: 'official',
      },
    },
  ],
};

const wards: WardBoundaryCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[106, 20], [107, 20], [107, 21], [106, 21], [106, 20]]] },
      properties: {
        code: '01001',
        name: 'Phường Hạ Long',
        nameEn: 'Ha Long Ward',
        unitType: 'Phường',
        provinceCode: '22',
        provinceName: 'Thành phố Quảng Ninh',
        areaKm2: 10,
        center: [106.5, 20.5],
        bbox: [106, 20, 107, 21],
        dataSource: 'official',
      },
    },
    {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [[[107, 20], [108, 20], [108, 21], [107, 21], [107, 20]]] },
      properties: {
        code: '01002',
        name: 'Xã Ba Chẽ',
        nameEn: 'Ba Che Commune',
        unitType: 'Xã',
        provinceCode: '22',
        provinceName: 'Thành phố Quảng Ninh',
        areaKm2: 90,
        center: [107.5, 20.5],
        bbox: [107, 20, 108, 21],
        dataSource: 'official',
      },
    },
  ],
};

const wardDemographics: WardDemographicMetric[] = [
  {
    code: '22',
    name: 'Thành phố Quảng Ninh',
    level: 'province',
    areaKm2: 100,
    population: 59000,
    density: 590,
    households: 15000,
    genderRatio: { male: 50, female: 50 },
    ageGroups: { under18: 22, genZ: 18, workingAge: 45, above45: 15 },
    urbanizationRate: 65,
    avgMonthlyIncome: 7500000,
    dataSource: 'mock',
  },
  {
    code: '01001',
    name: 'Phường Hạ Long',
    level: 'ward',
    areaKm2: 10,
    population: 50000,
    density: 5000,
    households: 12500,
    genderRatio: { male: 49, female: 51 },
    ageGroups: { under18: 20, genZ: 20, workingAge: 46, above45: 14 },
    urbanizationRate: 95,
    avgMonthlyIncome: 8500000,
    dataSource: 'mock',
  },
  {
    code: '01002',
    name: 'Xã Ba Chẽ',
    level: 'ward',
    areaKm2: 90,
    population: 9000,
    density: 100,
    households: 2500,
    genderRatio: { male: 51, female: 49 },
    ageGroups: { under18: 25, genZ: 16, workingAge: 42, above45: 17 },
    urbanizationRate: 15,
    avgMonthlyIncome: 4800000,
    dataSource: 'mock',
  },
];

const roads: RoadCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[106.4, 20.5], [106.6, 20.5]] },
      properties: { id: 'r1', name: 'Quốc lộ 18', roadClass: 'arterial', wardCode: '01001', wardName: 'Phường Hạ Long', lengthKm: 4.5, lanes: 4, surface: 'asphalt', dataSource: 'mock' },
    },
    {
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[107.4, 20.5], [107.5, 20.5]] },
      properties: { id: 'r2', name: 'Ngõ Ba Chẽ', roadClass: 'alley', wardCode: '01002', wardName: 'Xã Ba Chẽ', lengthKm: 1.2, lanes: 1, surface: 'concrete', dataSource: 'mock' },
    },
  ],
};

const pois: PoiCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [106.5, 20.5] },
      properties: { id: 'p1', name: 'Bưu cục ViettelPost', category: 'logistics', subCategory: 'post_office', brand: 'ViettelPost', address: 'Hạ Long', wardCode: '01001', wardName: 'Phường Hạ Long', regionCode: '22', dataSource: 'official' },
    },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [106.52, 20.51] },
      properties: { id: 'p2', name: 'Siêu thị Mini', category: 'retail', subCategory: 'supermarket', address: 'Hạ Long', wardCode: '01001', wardName: 'Phường Hạ Long', regionCode: '22', dataSource: 'mock' },
    },
  ],
};

const companies: CompanyCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [106.51, 20.52] },
      properties: { id: 'c1', name: 'Cảng Hạ Long JSC', taxCode: '5700001', industry: 'logistics_port', employeeBand: 'large', revenueBand: '100-500 tỷ', foundedYear: 2010, address: 'Hạ Long', wardCode: '01001', wardName: 'Phường Hạ Long', provinceCode: '22', status: 'active', dataSource: 'mock' },
    },
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [107.45, 20.5] },
      properties: { id: 'c2', name: 'HTX Nông nghiệp Ba Chẽ', taxCode: '5700002', industry: 'agriculture_fishery', employeeBand: 'micro', revenueBand: '< 5 tỷ', foundedYear: 2020, address: 'Ba Chẽ', wardCode: '01002', wardName: 'Xã Ba Chẽ', provinceCode: '22', status: 'active', dataSource: 'mock' },
    },
  ],
};

describe('marketData.ts — filters, normalization & summary aggregators', () => {
  it('normalizes Vietnamese diacritics including đ/Đ', () => {
    assert.equal(normalizeQuery('Đặc khu Vân Đồn'), 'dac khu van don');
    assert.equal(normalizeQuery('  Phường   Hạ Long '), 'phuong ha long');
  });

  it('filters wards by minDensity, minPopulation, wardCode, and searchQuery', () => {
    const highDensity = getMatchingWardCodes(wards, wardDemographics, {
      ...DEFAULT_MARKET_FILTERS,
      minDensity: 1000,
    });
    assert.deepEqual([...highDensity], ['01001']);

    const byQuery = getMatchingWardCodes(wards, wardDemographics, {
      ...DEFAULT_MARKET_FILTERS,
      searchQuery: 'ba che',
    });
    assert.deepEqual([...byQuery], ['01002']);

    const byWardCode = getMatchingWardCodes(wards, wardDemographics, {
      ...DEFAULT_MARKET_FILTERS,
      wardCode: '01001',
    });
    assert.deepEqual([...byWardCode], ['01001']);
  });

  it('filters roads, POIs, and companies by class/category/industry/band/dataSource', () => {
    assert.equal(
      filterRoads(roads, { ...DEFAULT_MARKET_FILTERS, roadClasses: ['arterial'] }).features.length,
      1,
    );
    assert.equal(
      filterPois(pois, { ...DEFAULT_MARKET_FILTERS, dataSourceFilter: 'official' }).features.length,
      1,
    );
    assert.equal(
      filterPois(pois, { ...DEFAULT_MARKET_FILTERS, poiCategories: ['retail'] }).features.length,
      1,
    );
    assert.equal(
      filterCompanies(companies, {
        ...DEFAULT_MARKET_FILTERS,
        companyIndustries: ['logistics_port'],
        employeeBands: ['large'],
      }).features.length,
      1,
    );
    assert.equal(
      filterCompanies(companies, {
        ...DEFAULT_MARKET_FILTERS,
        companyIndustries: ['logistics_port'],
        employeeBands: ['micro'],
      }).features.length,
      0,
    );
  });

  it('computes accurate province and ward summaries across all 6 layers', () => {
    const datasets = { province, wards, roads, pois, wardDemographics, companies };
    const prov = computeProvinceSummary(datasets);
    assert.equal(prov.code, '22');
    assert.equal(prov.wardCount, 2);
    assert.equal(prov.totalRoads, 2);
    assert.equal(prov.totalRoadLengthKm, 5.7);
    assert.equal(prov.totalPois, 2);
    assert.equal(prov.officialPoiCount, 1);
    assert.equal(prov.mockPoiCount, 1);
    assert.equal(prov.totalCompanies, 2);
    assert.equal(prov.topWardsByPopulation[0]?.code, '01001');

    const ward = computeWardSummary('01001', datasets);
    assert.ok(ward);
    assert.equal(ward.roadCount, 1);
    assert.equal(ward.roadLengthKm, 4.5);
    assert.equal(ward.poiCount, 2);
    assert.equal(ward.companyCount, 1);
    assert.equal(ward.companyCountsByIndustry.logistics_port, 1);
    assert.equal(computeWardSummary('nonexistent', datasets), null);
  });

  it('handles nullable employeeBand and revenueBand safely in filtering and summaries', () => {
    const officialCompanies: CompanyCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [106.51, 20.52] },
          properties: {
            id: 'co1',
            name: 'Công ty TNHH Huế Real',
            taxCode: '3300000001',
            industry: 'trade_retail',
            employeeBand: null,
            revenueBand: null,
            foundedYear: null,
            address: 'Huế',
            wardCode: '01001',
            wardName: 'Phường Hạ Long',
            provinceCode: '22',
            status: 'active',
            dataSource: 'official',
            legalType: 'TNHH',
          },
        },
      ],
    };

    // No employeeBand filter -> keeps record with null employeeBand
    assert.equal(filterCompanies(officialCompanies, DEFAULT_MARKET_FILTERS).features.length, 1);
    // Active employeeBand filter -> excludes record with null employeeBand
    assert.equal(
      filterCompanies(officialCompanies, { ...DEFAULT_MARKET_FILTERS, employeeBands: ['small'] })
        .features.length,
      0,
    );

    const datasets = { province, wards, roads, pois, wardDemographics, companies: officialCompanies };
    const prov = computeProvinceSummary(datasets);
    assert.equal(prov.totalCompanies, 1);
    assert.equal(prov.companyCountsByIndustry.trade_retail, 1);
    assert.deepEqual(prov.companyCountsByBand, { micro: 0, small: 0, medium: 0, large: 0 });

    const ward = computeWardSummary('01001', datasets);
    assert.ok(ward);
    assert.equal(ward.companyCount, 1);
    assert.deepEqual(ward.companyCountsByBand, { micro: 0, small: 0, medium: 0, large: 0 });
  });

  it('computes topWardsByDensity independently from topWardsByPopulation', () => {
    const manyDemographics: WardDemographicMetric[] = Array.from({ length: 8 }, (_, idx) => ({
      code: `pop-${idx + 1}`,
      name: `Phường Lớn ${idx + 1}`,
      level: 'ward' as const,
      areaKm2: 50,
      population: 50000 - idx * 1000,
      density: 1000 - idx * 20,
      households: null,
      genderRatio: null,
      ageGroups: null,
      urbanizationRate: null,
      avgMonthlyIncome: null,
      dataSource: 'official' as const,
    }));

    // Small high-density ward NOT in top 8 by population
    manyDemographics.push({
      code: 'dense-small',
      name: 'Phường Trung Tâm',
      level: 'ward',
      areaKm2: 1.5,
      population: 22500,
      density: 15000,
      households: null,
      genderRatio: null,
      ageGroups: null,
      urbanizationRate: null,
      avgMonthlyIncome: null,
      dataSource: 'official',
    });

    const prov = computeProvinceSummary({
      province,
      wards,
      roads,
      pois,
      wardDemographics: manyDemographics,
      companies,
    });

    assert.equal(prov.topWardsByPopulation.length, 8);
    assert.equal(
      prov.topWardsByPopulation.some((w) => w.code === 'dense-small'),
      false,
    );
    assert.equal(prov.topWardsByDensity.length, 8);
    assert.equal(prov.topWardsByDensity[0]?.code, 'dense-small');
    assert.equal(prov.topWardsByDensity[0]?.density, 15000);
  });
});
