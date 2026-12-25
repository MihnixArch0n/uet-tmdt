#!/usr/bin/env node
/**
 * Reusable Single-Province 6-Layer Market Research Data Generator
 *
 * Usage:
 *   node scripts/generate-province-mock.mjs --province=22
 *   node scripts/generate-province-mock.mjs --province=01 --write-config
 *
 * Generates 7 static assets under public/data/:
 *   1. province.geojson         (1 official province polygon)
 *   2. wards.geojson            (official ward/commune/special-zone polygons)
 *   3. roads.geojson            (~260 mock LineString segments: arterial | street | alley)
 *   4. pois.geojson             (official OSM POIs + ~180 mock POIs across 6 categories)
 *   5. ward_demographics.json   (1 province aggregate + 1:1 ward demographic records)
 *   6. companies.geojson        (~300 mock Point business records)
 *   7. search_index.json        (local Fuse.js index across all 5 entity types)
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const FALLBACK_LAYER1 = '/home/hplab/nocow/proj_clones/web/data/layer1';

// ── CLI args ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const provinceArg = args.find((a) => a.startsWith('--province='));
const provinceCode = (provinceArg ? provinceArg.split('=')[1] : '22').padStart(2, '0');
const writeConfig = args.includes('--write-config');

// ── Deterministic PRNG (Mulberry32) ─────────────────────────────────────────
function createSeededRng(seedStr) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = createSeededRng(`atlasiq-v3-${provinceCode}`);

const randInt = (min, max) => Math.floor(rng() * (max - min + 1)) + min;
const randFloat = (min, max, decimals = 2) =>
  Number((min + rng() * (max - min)).toFixed(decimals));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const roundCoord = (n) => Number(n.toFixed(5));
const roundCoords = (coords) => {
  if (typeof coords[0] === 'number') return [roundCoord(coords[0]), roundCoord(coords[1])];
  return coords.map(roundCoords);
};

function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// ── Load Official Source GeoJSON ────────────────────────────────────────────
function readGitOrFallback(gitPath, fallbackPath) {
  try {
    const raw = execSync(`git show ${gitPath}`, {
      cwd: ROOT,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).toString('utf8');
    return JSON.parse(raw);
  } catch {
    if (fallbackPath && fs.existsSync(fallbackPath)) {
      return JSON.parse(fs.readFileSync(fallbackPath, 'utf8'));
    }
    throw new Error(`Could not load source dataset from git (${gitPath}) or fallback (${fallbackPath})`);
  }
}

function getSafePointInWard(wardFeature, maxAttempts = 80) {
  const bbox = turf.bbox(wardFeature);
  for (let i = 0; i < maxAttempts; i++) {
    const lng = bbox[0] + rng() * (bbox[2] - bbox[0]);
    const lat = bbox[1] + rng() * (bbox[3] - bbox[1]);
    const pt = turf.point([lng, lat]);
    if (turf.booleanPointInPolygon(pt, wardFeature)) {
      return [roundCoord(lng), roundCoord(lat)];
    }
  }
  const pof = turf.pointOnFeature(wardFeature);
  return [roundCoord(pof.geometry.coordinates[0]), roundCoord(pof.geometry.coordinates[1])];
}

function findContainingWard(coords, wardFeatures) {
  const pt = turf.point(coords);
  for (const wf of wardFeatures) {
    if (turf.booleanPointInPolygon(pt, wf)) {
      return { ward: wf, snappedCoords: [roundCoord(coords[0]), roundCoord(coords[1])] };
    }
  }
  // If a coastal/edge real POI falls slightly outside simplified polygon, assign nearest ward and snap inside
  let nearestWard = wardFeatures[0];
  let bestDist = Infinity;
  for (const wf of wardFeatures) {
    const center = wf.properties.center || turf.center(wf).geometry.coordinates;
    const d = turf.distance(pt, turf.point(center), { units: 'kilometers' });
    if (d < bestDist) {
      bestDist = d;
      nearestWard = wf;
    }
  }
  const snapped = turf.pointOnFeature(nearestWard).geometry.coordinates;
  return {
    ward: nearestWard,
    snappedCoords: [roundCoord(snapped[0]), roundCoord(snapped[1])],
  };
}

// ── Domain Templates ────────────────────────────────────────────────────────
const ROAD_TEMPLATES = {
  arterial: [
    'Quốc lộ 18',
    'Đại lộ Hạ Long',
    'Đường Trần Hưng Đạo',
    'Đường Nguyễn Văn Cừ',
    'Đường Lê Thánh Tông',
    'Đường Bái Cháy',
    'Đường Hoàng Quốc Việt',
    'Đại lộ Vân Đồn',
    'Quốc lộ 279',
    'Đường Trần Phú',
    'Tuyến tránh Quốc lộ 18',
    'Đường bao biển Trần Quốc Nghiễn',
  ],
  street: [
    'Phố Hải Long',
    'Đường Lê Lợi',
    'Đường Lý Thường Kiệt',
    'Đường Cao Thắng',
    'Đường Giếng Đáy',
    'Đường Hùng Thắng',
    'Đường Vườn Đào',
    'Đường Hậu Cần',
    'Đường Nguyễn Du',
    'Đường Tô Hiệu',
    'Đường Quang Trung',
    'Đường Phan Bội Châu',
    'Đường Hải Đông',
    'Đường Ninh Dương',
  ],
  alley: [
    'Ngõ 12',
    'Ngõ 28',
    'Ngõ 45',
    'Ngõ 63',
    'Ngách 18',
    'Hẻm Tổ dân phố 4',
    'Đường nhánh Khu 2',
    'Lối vào Khu dân cư mới',
    'Ngõ 104',
    'Ngõ 79',
  ],
};

const POI_CATALOG = {
  retail: [
    { sub: 'supermarket', names: ['WinMart', 'Siêu thị GO!', 'Co.opmart', 'MM Mega Market'], brands: ['WinMart', 'GO!', 'Co.opmart', 'MM Mega Market'] },
    { sub: 'convenience_store', names: ['WinMart+', 'Circle K', 'GS25', 'Bách Hóa Xanh'], brands: ['WinMart+', 'Circle K', 'GS25', 'Bách Hóa Xanh'] },
    { sub: 'mall', names: ['Trung tâm thương mại Vincom', 'Tổ hợp mua sắm Plaza', 'Chợ trung tâm'], brands: ['Vincom', undefined, undefined] },
  ],
  logistics: [
    { sub: 'post_office', names: ['Bưu cục ViettelPost', 'Bưu cục VNPost', 'Điểm gửi hàng GHTK', 'Điểm nhận Shopee Express'], brands: ['ViettelPost', 'VNPost', 'GHTK', 'Shopee Express'] },
    { sub: 'warehouse', names: ['Kho vận trung chuyển', 'Kho lạnh thương mại', 'Hub phân phối nội tỉnh'], brands: ['J&T Express', 'GHN', 'BEST Express', undefined] },
  ],
  fnb: [
    { sub: 'coffee', names: ['Highlands Coffee', 'The Coffee House', 'Cộng Cà Phê', 'Phúc Long Coffee & Tea'], brands: ['Highlands Coffee', 'The Coffee House', 'Cộng Cà Phê', 'Phúc Long'] },
    { sub: 'restaurant', names: ['Nhà hàng Hải sản Biển Đông', 'Quán Ăn Đặc Sản Đất Mỏ', 'Bếp Việt Family', 'Lẩu Nướng Phố Biển'], brands: [undefined, undefined, 'Kichi-Kichi', 'Gogi House'] },
  ],
  education: [
    { sub: 'school', names: ['Trường Tiểu học', 'Trường THCS', 'Trường THPT', 'Trung tâm Ngoại ngữ'], brands: [undefined] },
    { sub: 'training', names: ['Trung tâm Đào tạo Nghề', 'Học viện Kỹ năng số', 'Trung tâm STEM'], brands: [undefined, 'ILA', 'Apollo'] },
  ],
  healthcare: [
    { sub: 'clinic', names: ['Phòng khám Đa khoa', 'Trạm Y tế', 'Nha khoa Quốc tế'], brands: [undefined, 'Medlatec', undefined] },
    { sub: 'pharmacy', names: ['Nhà thuốc FPT Long Châu', 'Nhà thuốc Pharmacity', 'Nhà thuốc An Khang'], brands: ['Long Châu', 'Pharmacity', 'An Khang'] },
  ],
  tourism_service: [
    { sub: 'hotel', names: ['Khách sạn Wyndham', 'Khách sạn Biển Xanh', 'Resort Đảo Ngọc', 'Homestay Vịnh Hạ Long'], brands: ['Wyndham', 'Muong Thanh', 'Vinpearl', undefined] },
    { sub: 'attraction', names: ['Bến du thuyền tham quan', 'Quảng trường biển', 'Công viên giải trí', 'Trung tâm thông tin du lịch'], brands: [undefined, 'Sun World'] },
  ],
};

const COMPANY_INDUSTRIES = [
  'manufacturing',
  'trade_retail',
  'logistics_port',
  'tourism_hospitality',
  'tech_services',
  'construction_real_estate',
  'agriculture_fishery',
];

const COMPANY_PREFIX_BY_INDUSTRY = {
  manufacturing: ['Công ty TNHH Sản xuất', 'Nhà máy Chế biến', 'Công ty CP Công nghiệp'],
  trade_retail: ['Công ty TNHH Thương mại', 'Doanh nghiệp Phân phối', 'Siêu thị Tổng hợp'],
  logistics_port: ['Công ty CP Vận tải & Cảng biển', 'Công ty TNHH Kho vận', 'Dịch vụ Logistics'],
  tourism_hospitality: ['Công ty Du lịch & Lữ hành', 'Tổ hợp Khách sạn', 'Công ty TNHH Nghỉ dưỡng'],
  tech_services: ['Công ty CP Công nghệ', 'Trung tâm Giải pháp số', 'Công ty TNHH Phần mềm'],
  construction_real_estate: ['Công ty CP Xây dựng', 'Công ty Đầu tư Hạ tầng', 'Tập đoàn Bất động sản'],
  agriculture_fishery: ['Hợp tác xã Thủy sản', 'Công ty CP Nuôi trồng Hải sản', 'Trang trại Nông sản sạch'],
};

const COMPANY_CORE_NAMES = [
  'Hạ Long',
  'Đất Mỏ',
  'Vân Đồn',
  'Bình Liêu',
  'Móng Cái',
  'Yên Tử',
  'Bạch Đằng',
  'Đông Bắc',
  'Cẩm Phả',
  'Uông Bí',
  'Biển Xanh',
  'Sao Mai',
  'Hoàng Gia',
  'Ánh Dương',
  'Minh Phát',
  'Thịnh Vượng',
  'Tân Tiến',
  'Hải Âu',
  'Ngọc Trai',
  'An Phú',
];

const REVENUE_BANDS = {
  micro: '< 3 tỷ VND',
  small: '3 - 20 tỷ VND',
  medium: '20 - 100 tỷ VND',
  large: '> 100 tỷ VND',
};

// ── Main Execution ──────────────────────────────────────────────────────────
fs.mkdirSync(DATA_DIR, { recursive: true });

console.log(`Generating 6-layer dataset for province code "${provinceCode}"...`);

// 1. Load official province boundary
const allProvinces = readGitOrFallback(
  'dev:public/data/boundaries/provinces.geojson',
  path.join(FALLBACK_LAYER1, 'provinces.geojson'),
);
const provinceFeatureRaw = allProvinces.features.find((f) => f.properties?.code === provinceCode);
if (!provinceFeatureRaw) {
  throw new Error(`Province code "${provinceCode}" not found in official provinces.geojson`);
}
const provinceBbox = provinceFeatureRaw.properties.bbox || turf.bbox(provinceFeatureRaw).map(roundCoord);
const provinceCenter = provinceFeatureRaw.properties.center || turf.center(provinceFeatureRaw).geometry.coordinates.map(roundCoord);
const provinceAreaKm2 = Number((provinceFeatureRaw.properties.areaKm2 || turf.area(provinceFeatureRaw) / 1e6).toFixed(2));
const provinceName = provinceFeatureRaw.properties.name;
const provinceNameEn = provinceFeatureRaw.properties.nameEn || provinceName;

// 2. Load official ward boundaries
const wardsRaw = readGitOrFallback(
  `dev:public/data/boundaries/wards/${provinceCode}.geojson`,
  path.join(FALLBACK_LAYER1, 'wards', `${provinceCode}.geojson`),
);
const wardFeatures = wardsRaw.features.map((wf) => {
  const p = wf.properties || {};
  const bbox = p.bbox || turf.bbox(wf).map(roundCoord);
  const center = p.center || turf.center(wf).geometry.coordinates.map(roundCoord);
  const areaKm2 = Number((p.areaKm2 || turf.area(wf) / 1e6).toFixed(2));
  return {
    type: 'Feature',
    geometry: {
      type: wf.geometry.type,
      coordinates: roundCoords(wf.geometry.coordinates),
    },
    properties: {
      code: String(p.code),
      name: String(p.name),
      nameEn: p.nameEn || String(p.name),
      unitType: p.unitType || 'Phường',
      provinceCode,
      provinceName,
      areaKm2,
      center: [roundCoord(center[0]), roundCoord(center[1])],
      bbox: bbox.map(roundCoord),
      dataSource: 'official',
    },
  };
});

const provinceGeoJson = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: {
        type: provinceFeatureRaw.geometry.type,
        coordinates: roundCoords(provinceFeatureRaw.geometry.coordinates),
      },
      properties: {
        code: provinceCode,
        name: provinceName,
        nameEn: provinceNameEn,
        center: [roundCoord(provinceCenter[0]), roundCoord(provinceCenter[1])],
        bbox: provinceBbox.map(roundCoord),
        areaKm2: provinceAreaKm2,
        wardCount: wardFeatures.length,
        dataSource: 'official',
      },
    },
  ],
};

const wardsGeoJson = {
  type: 'FeatureCollection',
  features: wardFeatures,
};

// Weight distribution so urban wards ("Phường") have much higher density than rural/island units
const urbanWeights = wardFeatures.map((wf) => {
  const isWard = wf.properties.unitType === 'Phường';
  const isSpecial = wf.properties.unitType === 'Đặc khu';
  const nameLower = wf.properties.name.toLowerCase();
  const isCore =
    nameLower.includes('hạ long') ||
    nameLower.includes('bãi cháy') ||
    nameLower.includes('hồng gai') ||
    nameLower.includes('cẩm phả') ||
    nameLower.includes('uông bí') ||
    nameLower.includes('móng cái') ||
    nameLower.includes('cao xanh') ||
    nameLower.includes('hà tu') ||
    nameLower.includes('hà lầm');
  if (isCore) return 3.2 + rng() * 1.4;
  if (isWard) return 1.8 + rng() * 1.2;
  if (isSpecial) return 1.1 + rng() * 0.6;
  return 0.45 + rng() * 0.55;
});
const totalWeight = urbanWeights.reduce((acc, w) => acc + w, 0);

function pickWeightedWard() {
  let r = rng() * totalWeight;
  for (let i = 0; i < wardFeatures.length; i++) {
    r -= urbanWeights[i];
    if (r <= 0) return wardFeatures[i];
  }
  return wardFeatures[0];
}

// 3. Generate ward_demographics.json (target ~1,430,000 for Quảng Ninh)
const targetProvincePop = provinceCode === '22' ? 1430000 : Math.round(wardFeatures.length * 26500);
const rawWardPops = wardFeatures.map((wf, idx) => {
  const base = (urbanWeights[idx] / totalWeight) * targetProvincePop;
  return Math.max(2200, Math.round(base));
});
const popSumRaw = rawWardPops.reduce((a, b) => a + b, 0);
const scalePop = targetProvincePop / popSumRaw;

const wardDemoRecords = wardFeatures.map((wf, idx) => {
  const pop = idx === wardFeatures.length - 1
    ? targetProvincePop - rawWardPops.slice(0, -1).reduce((s, v) => s + Math.round(v * scalePop), 0)
    : Math.round(rawWardPops[idx] * scalePop);
  const safePop = Math.max(1500, pop);
  const areaKm2 = Math.max(0.5, wf.properties.areaKm2);
  const density = Number((safePop / areaKm2).toFixed(1));
  const avgHouseholdSize = randFloat(3.1, 3.9, 2);
  const households = Math.round(safePop / avgHouseholdSize);
  const male = randFloat(48.5, 51.8, 1);
  const female = Number((100 - male).toFixed(1));
  const under18 = randFloat(21.0, 27.5, 1);
  const genZ = randFloat(11.5, 16.5, 1);
  const workingAge = randFloat(31.0, 38.5, 1);
  const above45 = Number((100 - under18 - genZ - workingAge).toFixed(1));
  const isWard = wf.properties.unitType === 'Phường';
  const urbanizationRate = isWard ? randFloat(72, 96, 1) : wf.properties.unitType === 'Đặc khu' ? randFloat(38, 68, 1) : randFloat(10, 35, 1);
  const avgMonthlyIncome = isWard
    ? Math.round(randInt(62, 108) * 100000)
    : wf.properties.unitType === 'Đặc khu'
      ? Math.round(randInt(50, 82) * 100000)
      : Math.round(randInt(36, 62) * 100000);

  return {
    code: wf.properties.code,
    name: wf.properties.name,
    level: 'ward',
    areaKm2: wf.properties.areaKm2,
    population: safePop,
    density,
    households,
    genderRatio: { male, female },
    ageGroups: { under18, genZ, workingAge, above45 },
    urbanizationRate,
    avgMonthlyIncome,
    dataSource: 'mock',
  };
});

const totalPopActual = wardDemoRecords.reduce((s, r) => s + r.population, 0);
const totalHouseholdsActual = wardDemoRecords.reduce((s, r) => s + r.households, 0);
const weightedAvg = (getter) =>
  Number(
    (
      wardDemoRecords.reduce((s, r) => s + getter(r) * r.population, 0) /
      totalPopActual
    ).toFixed(1),
  );
const provMale = weightedAvg((r) => r.genderRatio.male);
const provUnder18 = weightedAvg((r) => r.ageGroups.under18);
const provGenZ = weightedAvg((r) => r.ageGroups.genZ);
const provWorking = weightedAvg((r) => r.ageGroups.workingAge);

const provinceDemoRecord = {
  code: provinceCode,
  name: provinceName,
  level: 'province',
  areaKm2: provinceAreaKm2,
  population: totalPopActual,
  density: Number((totalPopActual / provinceAreaKm2).toFixed(1)),
  households: totalHouseholdsActual,
  genderRatio: { male: provMale, female: Number((100 - provMale).toFixed(1)) },
  ageGroups: {
    under18: provUnder18,
    genZ: provGenZ,
    workingAge: provWorking,
    above45: Number((100 - provUnder18 - provGenZ - provWorking).toFixed(1)),
  },
  urbanizationRate: weightedAvg((r) => r.urbanizationRate),
  avgMonthlyIncome: Math.round(
    wardDemoRecords.reduce((s, r) => s + (r.avgMonthlyIncome ?? 0) * r.population, 0) /
      totalPopActual,
  ),
  dataSource: 'mock',
};

const wardDemographicsJson = [provinceDemoRecord, ...wardDemoRecords];

// 4. Generate roads.geojson (~260 LineString segments)
const roadFeatures = [];
let roadSeq = 1;
const totalRoads = 260;

for (let i = 0; i < totalRoads; i++) {
  const wf = i < wardFeatures.length ? wardFeatures[i] : pickWeightedWard();
  const roadClassRoll = rng();
  const roadClass = roadClassRoll < 0.22 ? 'arterial' : roadClassRoll < 0.65 ? 'street' : 'alley';
  const start = getSafePointInWard(wf);
  const segCount = roadClass === 'arterial' ? randInt(3, 5) : roadClass === 'street' ? randInt(2, 4) : 2;
  const stepKm = roadClass === 'arterial' ? randFloat(0.7, 1.8, 2) : roadClass === 'street' ? randFloat(0.3, 0.8, 2) : randFloat(0.12, 0.35, 2);

  let bearing = rng() * 360;
  const coords = [start];
  let curr = start;
  for (let s = 0; s < segCount; s++) {
    bearing += randFloat(-28, 28, 1);
    const dest = turf.destination(turf.point(curr), stepKm, bearing, { units: 'kilometers' }).geometry.coordinates;
    const rounded = [roundCoord(dest[0]), roundCoord(dest[1])];
    coords.push(rounded);
    curr = rounded;
  }

  const line = turf.lineString(coords);
  const lengthKm = Number(turf.length(line, { units: 'kilometers' }).toFixed(2));
  const lanes = roadClass === 'arterial' ? pick([4, 6]) : roadClass === 'street' ? pick([2, 4]) : pick([1, 2]);
  const surface = roadClass === 'arterial' ? 'asphalt' : roadClass === 'street' ? pick(['asphalt', 'concrete']) : pick(['concrete', 'asphalt']);
  const baseName = pick(ROAD_TEMPLATES[roadClass]);
  const name =
    roadClass === 'alley'
      ? `${baseName} - ${wf.properties.name}`
      : `${baseName}${rng() > 0.65 ? ` (${wf.properties.name})` : ''}`;

  roadFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: coords,
    },
    properties: {
      id: `road-${provinceCode}-${String(roadSeq++).padStart(4, '0')}`,
      name,
      roadClass,
      wardCode: wf.properties.code,
      wardName: wf.properties.name,
      lengthKm,
      lanes,
      surface,
      dataSource: 'mock',
    },
  });
}

const roadsGeoJson = {
  type: 'FeatureCollection',
  features: roadFeatures,
};

// 5. Generate pois.geojson (real OSM POIs + ~180 mock POIs)
const oldPoisAll = readGitOrFallback('dev:public/data/pois.geojson', null);
const oldProvincePois = oldPoisAll.features.filter((f) => f.properties?.regionCode === provinceCode);

const mapOldPoiCategory = (cat) => {
  if (cat === 'mall' || cat === 'supermarket') return 'retail';
  return 'logistics';
};

const poiFeatures = [];
for (const rawPoi of oldProvincePois) {
  const { ward, snappedCoords } = findContainingWard(rawPoi.geometry.coordinates, wardFeatures);
  const newCat = mapOldPoiCategory(rawPoi.properties.category);
  poiFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: snappedCoords,
    },
    properties: {
      id: String(rawPoi.properties.id),
      name: String(rawPoi.properties.name),
      category: newCat,
      subCategory: String(rawPoi.properties.category),
      ...(rawPoi.properties.brand ? { brand: String(rawPoi.properties.brand) } : {}),
      address: `${ward.properties.name}, ${provinceName}`,
      wardCode: ward.properties.code,
      wardName: ward.properties.name,
      regionCode: provinceCode,
      dataSource: 'official',
    },
  });
}

const mockPoiTarget = 180;
const poiCategories = Object.keys(POI_CATALOG);
let poiSeq = 1;
for (let i = 0; i < mockPoiTarget; i++) {
  const wf = pickWeightedWard();
  const category = poiCategories[i % poiCategories.length];
  const tpl = pick(POI_CATALOG[category]);
  const baseName = pick(tpl.names);
  const brand = pick(tpl.brands);
  const coords = getSafePointInWard(wf);
  const shortWard = wf.properties.name.replace(/^(Phường|Xã|Đặc khu)\s+/i, '');

  poiFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: coords,
    },
    properties: {
      id: `poi-mock-${provinceCode}-${String(poiSeq++).padStart(4, '0')}`,
      name: `${baseName} ${shortWard}`,
      category,
      subCategory: tpl.sub,
      ...(brand ? { brand } : {}),
      address: `Số ${randInt(1, 240)}, ${wf.properties.name}, ${provinceName}`,
      wardCode: wf.properties.code,
      wardName: wf.properties.name,
      regionCode: provinceCode,
      dataSource: 'mock',
    },
  });
}

const poisGeoJson = {
  type: 'FeatureCollection',
  features: poiFeatures,
};

// 6. Generate companies.geojson (~300 Point features strictly inside ward polygons)
const companyFeatures = [];
const totalCompanies = 300;
for (let i = 0; i < totalCompanies; i++) {
  const wf = i < wardFeatures.length ? wardFeatures[i] : pickWeightedWard();
  const coords = getSafePointInWard(wf);
  const industry = pick(COMPANY_INDUSTRIES);
  const bandRoll = rng();
  const employeeBand =
    bandRoll < 0.42 ? 'micro' : bandRoll < 0.76 ? 'small' : bandRoll < 0.93 ? 'medium' : 'large';
  const prefix = pick(COMPANY_PREFIX_BY_INDUSTRY[industry]);
  const core = pick(COMPANY_CORE_NAMES);
  const taxNum = `${provinceCode}${String(10000000 + i * 7919).slice(0, 8)}`;

  companyFeatures.push({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates: coords,
    },
    properties: {
      id: `comp-${provinceCode}-${String(i + 1).padStart(4, '0')}`,
      name: `${prefix} ${core} ${randInt(1, 99)}`,
      taxCode: taxNum,
      industry,
      employeeBand,
      revenueBand: REVENUE_BANDS[employeeBand],
      foundedYear: randInt(2002, 2025),
      address: `Lô ${randInt(1, 68)}, ${wf.properties.name}, ${provinceName}`,
      wardCode: wf.properties.code,
      wardName: wf.properties.name,
      provinceCode,
      status: 'active',
      dataSource: 'mock',
    },
  });
}

const companiesGeoJson = {
  type: 'FeatureCollection',
  features: companyFeatures,
};

// 7. Build search_index.json across all 5 entity types
const searchIndex = [];

searchIndex.push({
  entityType: 'province',
  code: provinceCode,
  name: provinceName,
  nameEn: provinceNameEn,
  normalizedName: normalizeText(`${provinceName} ${provinceNameEn}`),
  subtitle: `${wardFeatures.length} đơn vị hành chính cấp xã · ${provinceAreaKm2.toLocaleString('vi-VN')} km²`,
  center: provinceGeoJson.features[0].properties.center,
  bbox: provinceGeoJson.features[0].properties.bbox,
  zoom: 9.2,
});

for (const wf of wardFeatures) {
  const p = wf.properties;
  searchIndex.push({
    entityType: 'ward',
    code: p.code,
    name: p.name,
    nameEn: p.nameEn,
    normalizedName: normalizeText(`${p.name} ${p.nameEn} ${p.unitType}`),
    subtitle: `${p.unitType} · ${provinceName}`,
    wardCode: p.code,
    center: p.center,
    bbox: p.bbox,
    zoom: 12.6,
  });
}

for (const cf of companyFeatures) {
  const p = cf.properties;
  searchIndex.push({
    entityType: 'company',
    code: p.id,
    name: p.name,
    normalizedName: normalizeText(`${p.name} ${p.taxCode} ${p.wardName}`),
    subtitle: `${p.wardName} · MST ${p.taxCode}`,
    wardCode: p.wardCode,
    center: cf.geometry.coordinates,
    zoom: 15,
    industry: p.industry,
  });
}

for (const pf of poiFeatures) {
  const p = pf.properties;
  searchIndex.push({
    entityType: 'poi',
    code: p.id,
    name: p.name,
    normalizedName: normalizeText(`${p.name} ${p.brand || ''} ${p.wardName}`),
    subtitle: `${p.wardName} · ${p.subCategory}`,
    wardCode: p.wardCode,
    center: pf.geometry.coordinates,
    zoom: 15.2,
    category: p.category,
  });
}

for (const rf of roadFeatures) {
  const p = rf.properties;
  const midIdx = Math.floor(rf.geometry.coordinates.length / 2);
  const center = rf.geometry.coordinates[midIdx];
  searchIndex.push({
    entityType: 'road',
    code: p.id,
    name: p.name,
    normalizedName: normalizeText(`${p.name} ${p.wardName}`),
    subtitle: `${p.wardName} · ${p.lengthKm} km`,
    wardCode: p.wardCode,
    center,
    zoom: 14,
    roadClass: p.roadClass,
  });
}

// ── Self-Validation ─────────────────────────────────────────────────────────
const wardByCode = new Map(wardFeatures.map((wf) => [wf.properties.code, wf]));

if (provinceGeoJson.features.length !== 1) {
  throw new Error('Validation failed: province.geojson must have exactly 1 feature');
}
const demoWards = wardDemographicsJson.filter((d) => d.level === 'ward');
if (demoWards.length !== wardFeatures.length) {
  throw new Error(`Validation failed: ward parity mismatch (${demoWards.length} vs ${wardFeatures.length})`);
}
for (const d of demoWards) {
  if (!wardByCode.has(d.code)) {
    throw new Error(`Validation failed: demographic ward code ${d.code} missing in wards.geojson`);
  }
}

let poiContained = 0;
for (const pf of poiFeatures) {
  const wf = wardByCode.get(pf.properties.wardCode);
  if (!wf || !turf.booleanPointInPolygon(turf.point(pf.geometry.coordinates), wf)) {
    throw new Error(`Validation failed: POI ${pf.properties.id} outside assigned ward ${pf.properties.wardCode}`);
  }
  poiContained++;
}

let companyContained = 0;
for (const cf of companyFeatures) {
  const wf = wardByCode.get(cf.properties.wardCode);
  if (!wf || !turf.booleanPointInPolygon(turf.point(cf.geometry.coordinates), wf)) {
    throw new Error(`Validation failed: Company ${cf.properties.id} outside assigned ward ${cf.properties.wardCode}`);
  }
  companyContained++;
}

// ── Write Output Files ──────────────────────────────────────────────────────
const outputs = [
  ['province.geojson', provinceGeoJson],
  ['wards.geojson', wardsGeoJson],
  ['roads.geojson', roadsGeoJson],
  ['pois.geojson', poisGeoJson],
  ['ward_demographics.json', wardDemographicsJson],
  ['companies.geojson', companiesGeoJson],
  ['search_index.json', searchIndex],
];

for (const [filename, payload] of outputs) {
  const filePath = path.join(DATA_DIR, filename);
  const content = JSON.stringify(payload);
  fs.writeFileSync(filePath, content, 'utf8');
  const kb = (Buffer.byteLength(content, 'utf8') / 1024).toFixed(1);
  console.log(`  ✓ ${filename.padEnd(24)} ${kb.padStart(7)} KB`);
}

if (writeConfig) {
  const configPath = path.join(ROOT, 'src', 'config', 'province.ts');
  const configSrc = `export interface ProvinceConfig {
  code: string;
  name: string;
  nameEn: string;
  center: [number, number];
  bbox: [number, number, number, number];
  areaKm2: number;
  wardCount: number;
  defaultZoom: number;
}

/**
 * Single source of truth for the active province rendered by AtlasIQ.
 * To switch provinces, update this config or run:
 *   node scripts/generate-province-mock.mjs --province=<code> --write-config
 */
export const ACTIVE_PROVINCE: ProvinceConfig = {
  code: '${provinceCode}',
  name: '${provinceName.replace(/'/g, "\\'")}',
  nameEn: '${provinceNameEn.replace(/'/g, "\\'")}',
  center: [${roundCoord(provinceCenter[0])}, ${roundCoord(provinceCenter[1])}],
  bbox: [${provinceBbox.map(roundCoord).join(', ')}],
  areaKm2: ${provinceAreaKm2},
  wardCount: ${wardFeatures.length},
  defaultZoom: 9.2,
};
`;
  fs.writeFileSync(configPath, configSrc, 'utf8');
  console.log(`  ✓ updated src/config/province.ts for "${provinceCode}"`);
}

console.log(
  `\nValidation PASSED: ${wardFeatures.length}/${demoWards.length} wards | ` +
    `${poiContained}/${poiFeatures.length} POIs inside ward (${oldProvincePois.length} official OSM + ${mockPoiTarget} mock) | ` +
    `${companyContained}/${companyFeatures.length} companies inside ward | ` +
    `${roadFeatures.length} roads | ${searchIndex.length} search entries | ` +
    `Total pop: ${totalPopActual.toLocaleString('en-US')}`,
);
