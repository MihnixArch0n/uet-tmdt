#!/usr/bin/env node
/**
 * Reusable Single-Province 6-Layer Market Research Data Generator
 *
 * Usage:
 *   node scripts/generate-province-mock.mjs --province=46
 *   node scripts/generate-province-mock.mjs --province=46 --write-config
 *   node scripts/generate-province-mock.mjs --province=01 --local-boundaries=<dir> --gso-dir=<dir>
 *
 * Generates 7 static assets under public/data/:
 *   1. province.geojson         (1 official province polygon)
 *   2. wards.geojson            (official ward/commune/special-zone polygons, simplified)
 *   3. roads.geojson            (260 mock LineString segments: arterial | street | alley)
 *   4. pois.geojson             (official OSM POIs + 180 mock POIs across 6 categories)
 *   5. ward_demographics.json   (1 province aggregate [official GSO 2025 when available] + 1:1 ward mock records)
 *   6. companies.geojson        (official real registry dataset if present under web/data/layer6, else 300 mock Point records)
 *   7. search_index.json        (local Fuse.js index across all 5 entity types)
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'public', 'data');
const DEFAULT_LOCAL_BOUNDARIES =
  '/home/hplab/nocow/proj_clones/web/data/layer1-2/vietnamese-provinces-database/json/geojson';
const DEFAULT_GSO_DIR = '/home/hplab/nocow/proj_clones/web/data/gso';
const FALLBACK_GIT_REF = 'bc210ef';

// ── CLI args ────────────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const provinceArg = args.find((a) => a.startsWith('--province='));
const rawProvince = provinceArg ? provinceArg.slice('--province='.length).trim() : '46';
const provinceCode = rawProvince ? rawProvince.padStart(2, '0') : '';
if (!/^\d{2}$/.test(provinceCode)) {
  console.error(
    `Error: Invalid --province value "${rawProvince}". Expected a 2-digit numeric province code (e.g., 46).`,
  );
  process.exit(1);
}
const localBoundariesArg = args.find((a) => a.startsWith('--local-boundaries='));
const localBoundariesDir = localBoundariesArg
  ? localBoundariesArg.slice('--local-boundaries='.length)
  : DEFAULT_LOCAL_BOUNDARIES;
const gsoDirArg = args.find((a) => a.startsWith('--gso-dir='));
const gsoDir = gsoDirArg ? gsoDirArg.slice('--gso-dir='.length) : DEFAULT_GSO_DIR;
const writeConfig = args.includes('--write-config');
const DEFAULT_ZOOM = provinceCode === '46' ? 9.4 : 9.2;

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

// ── Geometry & Source Loading Helpers ───────────────────────────────────────
function parseFirstJsonObject(rawText) {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    let depth = 0;
    let inStr = false;
    let escaped = false;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          return JSON.parse(cleaned.slice(0, i + 1));
        }
      }
    }
    throw new Error('Could not parse leading JSON object');
  }
}

function areRingsValid(geometry) {
  const checkRing = (ring) => {
    if (!Array.isArray(ring) || ring.length < 4) return false;
    const first = ring[0];
    const last = ring[ring.length - 1];
    return (
      Array.isArray(first) &&
      Array.isArray(last) &&
      first[0] === last[0] &&
      first[1] === last[1]
    );
  };
  if (!geometry || !geometry.coordinates) return false;
  if (geometry.type === 'Polygon') {
    return geometry.coordinates.length > 0 && geometry.coordinates.every(checkRing);
  }
  if (geometry.type === 'MultiPolygon') {
    return (
      geometry.coordinates.length > 0 &&
      geometry.coordinates.every((poly) => poly.length > 0 && poly.every(checkRing))
    );
  }
  return false;
}

function simplifyFeatureGeometry(feature, tolerance = 0.0005) {
  const candidates = [tolerance, 0.00025, 0.0001];
  for (const tol of candidates) {
    try {
      const simplified = turf.simplify(feature, {
        tolerance: tol,
        highQuality: true,
        mutate: false,
      });
      const roundedGeom = {
        type: simplified.geometry.type,
        coordinates: roundCoords(simplified.geometry.coordinates),
      };
      if (areRingsValid(roundedGeom) && turf.area({ type: 'Feature', geometry: roundedGeom, properties: {} }) > 0) {
        return roundedGeom;
      }
    } catch {
      // fall through to smaller tolerance or original
    }
  }
  return {
    type: feature.geometry.type,
    coordinates: roundCoords(feature.geometry.coordinates),
  };
}

function deriveUnitType(fullName, fallback = 'Phường') {
  const n = String(fullName || '').trim();
  if (n.startsWith('Đặc khu')) return 'Đặc khu';
  if (n.startsWith('Xã')) return 'Xã';
  if (n.startsWith('Phường')) return 'Phường';
  return fallback;
}

function findLocalProvinceDir(baseDir, code) {
  if (!baseDir || !fs.existsSync(baseDir)) return null;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  const match = entries.find(
    (e) => e.isDirectory() && e.name.startsWith(`${code}_`),
  );
  return match ? path.join(baseDir, match.name) : null;
}

function readGitJson(gitPath) {
  const raw = execFileSync('git', ['show', gitPath], {
    cwd: ROOT,
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).toString('utf8');
  return JSON.parse(raw);
}

function loadOfficialBoundaries(code) {
  const localDir = findLocalProvinceDir(localBoundariesDir, code);
  if (localDir) {
    const provFiles = fs
      .readdirSync(localDir)
      .filter((f) => f.startsWith(`${code}_`) && f.endsWith('.geojson'));
    const wardsDir = path.join(localDir, 'wards');
    if (provFiles.length > 0 && fs.existsSync(wardsDir)) {
      const provFc = JSON.parse(fs.readFileSync(path.join(localDir, provFiles[0]), 'utf8'));
      const provFeature = provFc.features[0];
      const wardFiles = fs
        .readdirSync(wardsDir)
        .filter((f) => f.endsWith('.geojson'))
        .sort();
      const rawWards = wardFiles.map((wf) => {
        const fc = JSON.parse(fs.readFileSync(path.join(wardsDir, wf), 'utf8'));
        return fc.features[0];
      });
      return { source: 'local', provinceFeatureRaw: provFeature, wardsRaw: rawWards };
    }
  }

  const allProvinces = readGitJson(`${FALLBACK_GIT_REF}:public/data/boundaries/provinces.geojson`);
  const provFeature = allProvinces.features.find((f) => f.properties?.code === code);
  if (!provFeature) {
    throw new Error(`Province code "${code}" not found in local boundaries or git ${FALLBACK_GIT_REF}`);
  }
  const wardsFc = readGitJson(`${FALLBACK_GIT_REF}:public/data/boundaries/wards/${code}.geojson`);
  return { source: 'git', provinceFeatureRaw: provFeature, wardsRaw: wardsFc.features };
}

// ── GSO 2025 Preliminary Official Province Demographics ─────────────────────
const GSO_2025_FALLBACK = {
  '46': {
    name: 'Huế',
    areaKm2: 4947.11,
    population: 1190336,
    density: 240.6,
    genderRatio: { male: 49.8, female: 50.2 },
    urbanizationRate: 68.3,
    avgMonthlyIncome: 5696620,
  },
};

function loadGsoProvinceDemographics(code) {
  const fallback = GSO_2025_FALLBACK[code];
  if (!fallback) return null;

  const tryReadJsonStat = (relPath) => {
    const fullPath = path.join(gsoDir, relPath);
    if (!fs.existsSync(fullPath)) return null;
    try {
      const obj = parseFirstJsonObject(fs.readFileSync(fullPath, 'utf8'));
      const ds = obj.dataset || obj;
      const dims = ds.dimension || {};
      const ids = dims.id || [];
      const sizes = dims.size || [];
      const vals = ds.value || [];
      if (!ids.length || !sizes.length) return null;
      const d0 = dims[ids[0]]?.category;
      if (!d0?.label || !d0?.index) return null;
      const key = Object.keys(d0.label).find((k) =>
        normalizeText(d0.label[k]).includes(normalizeText(fallback.name)),
      );
      if (key === undefined) return null;
      const idx = d0.index[key];
      const stride = sizes.slice(1).reduce((a, b) => a * b, 1);
      return vals.slice(idx * stride, (idx + 1) * stride);
    } catch {
      return null;
    }
  };

  const s1 = tryReadJsonStat('1/PL.V02.01.json'); // [areaKm2, popThousands, density]
  const s2 = tryReadJsonStat('2/PL.V02.02-04.json'); // [total, male, female, urban, rural] in thousands
  const s3 = tryReadJsonStat('3/PL.V14.11.json'); // [avg, q1, q2, q3, q4, q5] in thousand VND

  const areaKm2 = s1 && Number.isFinite(s1[0]) ? Number(s1[0].toFixed(2)) : fallback.areaKm2;
  const population = s1 && Number.isFinite(s1[1]) ? Math.round(s1[1] * 1000) : fallback.population;
  const density = Number((population / areaKm2).toFixed(1));

  let genderRatio = fallback.genderRatio;
  let urbanizationRate = fallback.urbanizationRate;
  if (s2 && Number.isFinite(s2[0]) && s2[0] > 0) {
    const male = Number(((s2[1] / s2[0]) * 100).toFixed(1));
    genderRatio = { male, female: Number((100 - male).toFixed(1)) };
    urbanizationRate = Number(((s2[3] / s2[0]) * 100).toFixed(1));
  }

  const avgMonthlyIncome =
    s3 && Number.isFinite(s3[0]) ? Math.round(s3[0] * 1000) : fallback.avgMonthlyIncome;

  return {
    areaKm2,
    population,
    density,
    genderRatio,
    urbanizationRate,
    avgMonthlyIncome,
  };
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
const PROVINCE_TEMPLATES = {
  '22': {
    roads: {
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
    },
    companyCoreNames: [
      'Hạ Long', 'Đất Mỏ', 'Vân Đồn', 'Bình Liêu', 'Móng Cái',
      'Yên Tử', 'Bạch Đằng', 'Đông Bắc', 'Cẩm Phả', 'Uông Bí',
      'Biển Xanh', 'Sao Mai', 'Hoàng Gia', 'Ánh Dương', 'Minh Phát',
      'Thịnh Vượng', 'Tân Tiến', 'Hải Âu', 'Ngọc Trai', 'An Phú',
    ],
    fnbRestaurantNames: [
      'Nhà hàng Hải sản Biển Đông',
      'Quán Ăn Đặc Sản Đất Mỏ',
      'Bếp Việt Family',
      'Lẩu Nướng Phố Biển',
    ],
    tourismHotelNames: [
      'Khách sạn Wyndham',
      'Khách sạn Biển Xanh',
      'Resort Đảo Ngọc',
      'Homestay Vịnh Hạ Long',
    ],
    tourismAttractionNames: [
      'Bến du thuyền tham quan',
      'Quảng trường biển',
      'Công viên giải trí',
      'Trung tâm thông tin du lịch',
    ],
    urbanCoreKeywords: [
      'hạ long', 'bãi cháy', 'hồng gai', 'cẩm phả', 'uông bí',
      'móng cái', 'cao xanh', 'hà tu', 'hà lầm',
    ],
  },
  '46': {
    roads: {
      arterial: [
        'Quốc lộ 1A',
        'Quốc lộ 49',
        'Đại lộ Võ Nguyên Giáp',
        'Đường Lê Lợi',
        'Đường Hùng Vương',
        'Đường Nguyễn Huệ',
        'Đường Phạm Văn Đồng',
        'Đường Điện Biên Phủ',
        'Đường Trần Hưng Đạo',
        'Đường Lý Thái Tổ',
        'Tuyến tránh TP Huế',
        'Đường Kinh Dương Vương',
      ],
      street: [
        'Đường Bùi Thị Xuân',
        'Đường Phan Chu Trinh',
        'Đường Bà Triệu',
        'Đường Hà Nội',
        'Đường Mai Thúc Loan',
        'Đường Chi Lăng',
        'Đường Kim Long',
        'Đường Nguyễn Sinh Cung',
        'Đường Đống Đa',
        'Đường Tố Hữu',
        'Đường Hoàng Quốc Việt',
        'Đường Phan Bội Châu',
        'Đường Trường Chinh',
        'Đường Nhật Lệ',
      ],
      alley: [
        'Kiệt 42',
        'Kiệt 108',
        'Kiệt 131',
        'Kiệt 26',
        'Kiệt 88',
        'Kiệt 17',
        'Ngõ Tổ dân phố 3',
        'Đường nhánh Khu đô thị An Vân Dương',
        'Kiệt 64',
        'Kiệt 152',
      ],
    },
    companyCoreNames: [
      'Sông Hương', 'Cố Đô', 'Phú Xuân', 'Thuận Hóa', 'Hương Giang',
      'Kim Long', 'Ngự Bình', 'Phú Bài', 'Chân Mây', 'Lăng Cô',
      'Bạch Mã', 'Trường Tiền', 'An Cựu', 'Đông Ba', 'Vỹ Dạ',
      'Phong Điền', 'Hương Trà', 'Hương Thủy', 'Tam Giang', 'Thanh Toàn',
    ],
    fnbRestaurantNames: [
      'Nhà hàng Sông Hương',
      'Quán Ăn Đặc Sản Cố Đô',
      'Bếp Việt An Cựu',
      'Cơm Hến & Bún Bò Huế',
    ],
    tourismHotelNames: [
      'Khách sạn Hương Giang',
      'Khách sạn Imperial Huế',
      'Resort Lăng Cô',
      'Homestay Kinh Thành Huế',
    ],
    tourismAttractionNames: [
      'Bến thuyền Tòa Khâm',
      'Phố đi bộ Nguyễn Đình Chiểu',
      'Không gian văn hóa Cố Đô',
      'Trung tâm thông tin du lịch Huế',
    ],
    urbanCoreKeywords: [
      'thuan hoa', 'phu xuan', 'vy da', 'an cuu', 'kim long',
      'thuy xuan', 'huong thuy', 'huong tra', 'phu bai', 'thuan an',
      'duong no', 'my thuong', 'thanh thuy',
    ],
  },
};

const ACTIVE_TEMPLATE = PROVINCE_TEMPLATES[provinceCode] || PROVINCE_TEMPLATES['46'];
const ROAD_TEMPLATES = ACTIVE_TEMPLATE.roads;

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
    { sub: 'restaurant', names: ACTIVE_TEMPLATE.fnbRestaurantNames, brands: [undefined, undefined, 'Kichi-Kichi', 'Gogi House'] },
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
    { sub: 'hotel', names: ACTIVE_TEMPLATE.tourismHotelNames, brands: ['Imperial', 'Muong Thanh', 'Vinpearl', undefined] },
    { sub: 'attraction', names: ACTIVE_TEMPLATE.tourismAttractionNames, brands: [undefined, undefined] },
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

const COMPANY_CORE_NAMES = ACTIVE_TEMPLATE.companyCoreNames;

const REVENUE_BANDS = {
  micro: '< 3 tỷ VND',
  small: '3 - 20 tỷ VND',
  medium: '20 - 100 tỷ VND',
  large: '> 100 tỷ VND',
};

// ── Main Execution ──────────────────────────────────────────────────────────
fs.mkdirSync(DATA_DIR, { recursive: true });

console.log(`Generating 6-layer dataset for province code "${provinceCode}"...`);

// 1 & 2. Load official province & ward boundaries (local first, git fallback)
const { source: boundarySource, provinceFeatureRaw, wardsRaw } = loadOfficialBoundaries(provinceCode);
console.log(`  Loaded official boundaries from: ${boundarySource} (${wardsRaw.length} wards)`);

const rawProvProps = provinceFeatureRaw.properties || {};
const simplifiedProvGeom = simplifyFeatureGeometry(provinceFeatureRaw, 0.0005);
const provFeatureSimp = { type: 'Feature', geometry: simplifiedProvGeom, properties: {} };
const provinceBbox = turf.bbox(provFeatureSimp).map(roundCoord);
const provinceCenter = turf.center(provFeatureSimp).geometry.coordinates.map(roundCoord);
const provinceAreaKm2 = Number((rawProvProps.areaKm2 || turf.area(provinceFeatureRaw) / 1e6).toFixed(2));
const provinceName = String(rawProvProps.fullName || rawProvProps.name);
const provinceNameEn = String(rawProvProps.fullNameEn || rawProvProps.nameEn || provinceName);

// Simplify wards BEFORE generating or snapping any points so 100% containment holds on final output
let wardSimplifyTol = 0.0005;
let wardFeatures = [];
for (const tol of [0.0005, 0.00075, 0.001]) {
  wardSimplifyTol = tol;
  wardFeatures = wardsRaw.map((wf) => {
    const p = wf.properties || {};
    const name = String(p.fullName || p.name);
    const nameEn = String(p.fullNameEn || p.nameEn || name);
    const unitType = p.unitType || deriveUnitType(name, 'Phường');
    const simpGeom = simplifyFeatureGeometry(wf, tol);
    const simpFeat = { type: 'Feature', geometry: simpGeom, properties: {} };
    const bbox = turf.bbox(simpFeat).map(roundCoord);
    const center = turf.center(simpFeat).geometry.coordinates.map(roundCoord);
    const areaKm2 = Number((p.areaKm2 || turf.area(wf) / 1e6).toFixed(2));
    return {
      type: 'Feature',
      geometry: simpGeom,
      properties: {
        code: String(p.code),
        name,
        nameEn,
        unitType,
        provinceCode,
        provinceName,
        areaKm2,
        center: [roundCoord(center[0]), roundCoord(center[1])],
        bbox: bbox.map(roundCoord),
        dataSource: 'official',
      },
    };
  });
  const estBytes = Buffer.byteLength(JSON.stringify({ type: 'FeatureCollection', features: wardFeatures }), 'utf8');
  if (estBytes <= 620 * 1024) break;
}
console.log(`  Simplified wards.geojson with tolerance=${wardSimplifyTol}`);

const provinceGeoJson = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: simplifiedProvGeom,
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

// Weight distribution so urban wards ("Phường") have much higher density than rural/mountain units
const urbanWeights = wardFeatures.map((wf) => {
  const isWard = wf.properties.unitType === 'Phường';
  const isSpecial = wf.properties.unitType === 'Đặc khu';
  const nameNorm = normalizeText(wf.properties.name);
  const isCore = ACTIVE_TEMPLATE.urbanCoreKeywords.some((kw) => nameNorm.includes(kw));
  if (isCore) return 2.8 + rng() * 1.4;
  if (isWard) return 1.4 + rng() * 1.0;
  if (isSpecial) return 1.0 + rng() * 0.5;
  return 0.35 + rng() * 0.5;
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

// 3. Load official ward_demographics.json if present, otherwise generate mock (official GSO 2025 province baseline for Hue 46)
const officialDemoCandidates = [
  `/home/hplab/nocow/proj_clones/web/data/layer5/ward_demographics_${provinceCode}_official.json`,
  ...(provinceCode === '46'
    ? ['/home/hplab/nocow/proj_clones/web/data/layer5/ward_demographics_hue_official.json']
    : []),
];
const officialDemoPath = officialDemoCandidates.find((p) => fs.existsSync(p));
const wardByCode = new Map(wardFeatures.map((wf) => [wf.properties.code, wf]));

let wardDemographicsJson = [];
let usedOfficialDemographics = false;
let officialDemoRaw = null;
let totalPopActual = 0;

if (officialDemoPath) {
  officialDemoRaw = fs.readFileSync(officialDemoPath, 'utf8');
  const parsed = JSON.parse(officialDemoRaw);
  if (!Array.isArray(parsed) || parsed.length !== wardFeatures.length + 1) {
    throw new Error(
      `Invalid official demographics array at ${officialDemoPath} (expected ${wardFeatures.length + 1} rows)`,
    );
  }
  const provRows = parsed.filter((r) => r?.level === 'province');
  const wardRows = parsed.filter((r) => r?.level === 'ward');
  if (provRows.length !== 1 || provRows[0].code !== provinceCode) {
    throw new Error(`Invalid official province demographics header at ${officialDemoPath}`);
  }
  if (wardRows.length !== wardFeatures.length) {
    throw new Error(
      `Official demographics ward parity mismatch at ${officialDemoPath} (${wardRows.length} vs ${wardFeatures.length})`,
    );
  }
  for (const r of wardRows) {
    if (!wardByCode.has(String(r.code ?? ''))) {
      throw new Error(`Official demographic ward code ${r.code} missing in wards.geojson`);
    }
  }
  wardDemographicsJson = parsed;
  totalPopActual = wardRows.reduce((s, r) => s + (r.population ?? 0), 0);
  usedOfficialDemographics = true;
  console.log(
    `  Loaded ${wardDemographicsJson.length} official demographics records from ${officialDemoPath} (skipped mock generation)`,
  );
} else {
  const gsoProvince = loadGsoProvinceDemographics(provinceCode);
  const targetProvincePop = gsoProvince
    ? gsoProvince.population
    : provinceCode === '22'
      ? 1430000
      : Math.round(wardFeatures.length * 26500);
  const rawWardPops = wardFeatures.map((wf, idx) => {
    const base = (urbanWeights[idx] / totalWeight) * targetProvincePop;
    return Math.max(2200, Math.round(base));
  });
  const popSumRaw = rawWardPops.reduce((a, b) => a + b, 0);
  const scalePop = targetProvincePop / popSumRaw;

  let runningWardPop = 0;
  const wardDemoRecords = wardFeatures.map((wf, idx) => {
    let pop;
    if (idx === wardFeatures.length - 1) {
      pop = Math.max(1500, targetProvincePop - runningWardPop);
    } else {
      pop = Math.max(1500, Math.round(rawWardPops[idx] * scalePop));
      runningWardPop += pop;
    }
    const areaKm2 = wf.properties.areaKm2 > 0 ? wf.properties.areaKm2 : 1;
    const density = Number((pop / areaKm2).toFixed(1));
    const avgHouseholdSize = randFloat(3.1, 3.9, 2);
    const households = Math.round(pop / avgHouseholdSize);
    const male = randFloat(48.5, 51.3, 1);
    const female = Number((100 - male).toFixed(1));
    const age0To14 = randFloat(21.0, 26.5, 1);
    const age15To64 = randFloat(62.5, 69.5, 1);
    const age65Plus = Number((100 - age0To14 - age15To64).toFixed(1));
    const isWard = wf.properties.unitType === 'Phường';
    const urbanizationRate = isWard
      ? randFloat(74, 96, 1)
      : wf.properties.unitType === 'Đặc khu'
        ? randFloat(38, 68, 1)
        : randFloat(12, 36, 1);
    const avgMonthlyIncome = isWard
      ? Math.round(randInt(54, 88) * 100000)
      : wf.properties.unitType === 'Đặc khu'
        ? Math.round(randInt(46, 72) * 100000)
        : Math.round(randInt(32, 54) * 100000);

    return {
      code: wf.properties.code,
      name: wf.properties.name,
      level: 'ward',
      areaKm2: wf.properties.areaKm2,
      population: pop,
      density,
      households,
      genderRatio: { male, female },
      ageGroups: { age0To14, age15To64, age65Plus },
      urbanizationRate,
      avgMonthlyIncome,
      dataSource: 'mock',
    };
  });

  totalPopActual = wardDemoRecords.reduce((s, r) => s + r.population, 0);
  const totalHouseholdsActual = wardDemoRecords.reduce((s, r) => s + r.households, 0);
  const weightedAvg = (getter) =>
    Number(
      (
        wardDemoRecords.reduce((s, r) => s + getter(r) * r.population, 0) /
        totalPopActual
      ).toFixed(1),
    );
  const provMale = gsoProvince ? gsoProvince.genderRatio.male : weightedAvg((r) => r.genderRatio.male);
  const provFemale = gsoProvince ? gsoProvince.genderRatio.female : Number((100 - provMale).toFixed(1));
  const provAge0To14 = weightedAvg((r) => r.ageGroups.age0To14);
  const provAge15To64 = weightedAvg((r) => r.ageGroups.age15To64);

  const provinceDemoRecord = {
    code: provinceCode,
    name: provinceName,
    level: 'province',
    areaKm2: gsoProvince ? gsoProvince.areaKm2 : provinceAreaKm2,
    population: totalPopActual,
    density: gsoProvince
      ? gsoProvince.density
      : Number((totalPopActual / provinceAreaKm2).toFixed(1)),
    households: totalHouseholdsActual,
    genderRatio: { male: provMale, female: provFemale },
    ageGroups: {
      age0To14: provAge0To14,
      age15To64: provAge15To64,
      age65Plus: Number((100 - provAge0To14 - provAge15To64).toFixed(1)),
    },
    urbanizationRate: gsoProvince ? gsoProvince.urbanizationRate : weightedAvg((r) => r.urbanizationRate),
    avgMonthlyIncome: gsoProvince
      ? gsoProvince.avgMonthlyIncome
      : Math.round(
          wardDemoRecords.reduce((s, r) => s + (r.avgMonthlyIncome ?? 0) * r.population, 0) /
            totalPopActual,
        ),
    dataSource: gsoProvince ? 'official' : 'mock',
  };

  wardDemographicsJson = [provinceDemoRecord, ...wardDemoRecords];
}

// 4. Load official roads.geojson if present, otherwise generate 260 mock LineString segments
const officialRoadCandidates = [
  `/home/hplab/nocow/proj_clones/web/data/layer3/roads_${provinceCode}_official.geojson`,
  ...(provinceCode === '46'
    ? ['/home/hplab/nocow/proj_clones/web/data/layer3/roads_hue_official.geojson']
    : []),
];
const officialRoadsPath = officialRoadCandidates.find((p) => fs.existsSync(p));

let roadFeatures = [];
let usedOfficialRoads = false;
let officialRoadsRaw = null;
if (officialRoadsPath) {
  officialRoadsRaw = fs.readFileSync(officialRoadsPath, 'utf8');
  const officialFc = JSON.parse(officialRoadsRaw);
  if (officialFc?.type !== 'FeatureCollection' || !Array.isArray(officialFc.features)) {
    throw new Error(`Invalid official roads GeoJSON at ${officialRoadsPath}`);
  }
  for (const rf of officialFc.features) {
    const p = rf?.properties || {};
    if (
      rf?.geometry?.type !== 'LineString' ||
      !Array.isArray(rf.geometry.coordinates) ||
      rf.geometry.coordinates.length < 2
    ) {
      throw new Error(`Invalid official road geometry for ${p.id ?? 'unknown'}`);
    }
    if (!wardByCode.has(String(p.wardCode ?? ''))) {
      throw new Error(`Official road ${p.id ?? 'unknown'} references unknown wardCode ${p.wardCode}`);
    }
    roadFeatures.push(rf);
  }
  usedOfficialRoads = true;
  console.log(
    `  Loaded ${roadFeatures.length} official roads from ${officialRoadsPath} (skipped mock generation)`,
  );
} else {
  let roadSeq = 1;
  const totalRoads = 260;

  for (let i = 0; i < totalRoads; i++) {
    const wf = i < wardFeatures.length ? wardFeatures[i] : pickWeightedWard();
    const roadClassRoll = rng();
    const roadClass =
      i === 0 ? 'arterial' : roadClassRoll < 0.22 ? 'arterial' : roadClassRoll < 0.65 ? 'street' : 'alley';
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
    const baseName = i === 0 ? ROAD_TEMPLATES.arterial[0] : pick(ROAD_TEMPLATES[roadClass]);
    const name =
      roadClass === 'alley'
        ? `${baseName} - ${wf.properties.name}`
        : `${baseName}${i !== 0 && rng() > 0.65 ? ` (${wf.properties.name})` : ''}`;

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
}

const roadsGeoJson = {
  type: 'FeatureCollection',
  features: roadFeatures,
};

// 5. Load official pois.geojson if present, otherwise generate official OSM POIs from git + 180 mock POIs
const officialPoiCandidates = [
  `/home/hplab/nocow/proj_clones/web/data/layer4/pois_${provinceCode}_official.geojson`,
  ...(provinceCode === '46'
    ? ['/home/hplab/nocow/proj_clones/web/data/layer4/pois_hue_official.geojson']
    : []),
];
const officialPoisPath = officialPoiCandidates.find((p) => fs.existsSync(p));

const poiFeatures = [];
let usedOfficialPois = false;
let officialPoisRaw = null;
if (officialPoisPath) {
  officialPoisRaw = fs.readFileSync(officialPoisPath, 'utf8');
  const officialFc = JSON.parse(officialPoisRaw);
  if (officialFc?.type !== 'FeatureCollection' || !Array.isArray(officialFc.features)) {
    throw new Error(`Invalid official POIs GeoJSON at ${officialPoisPath}`);
  }
  for (const pf of officialFc.features) {
    const p = pf?.properties || {};
    const coords = pf?.geometry?.coordinates;
    if (
      pf?.geometry?.type !== 'Point' ||
      !Array.isArray(coords) ||
      coords.length < 2 ||
      !Number.isFinite(coords[0]) ||
      !Number.isFinite(coords[1])
    ) {
      throw new Error(`Invalid official POI geometry for ${p.id ?? 'unknown'}`);
    }
    const wf = wardByCode.get(String(p.wardCode ?? ''));
    if (!wf || !turf.booleanPointInPolygon(turf.point([coords[0], coords[1]]), wf)) {
      throw new Error(`Official POI ${p.id ?? 'unknown'} outside assigned ward ${p.wardCode}`);
    }
    poiFeatures.push(pf);
  }
  usedOfficialPois = true;
  console.log(
    `  Loaded ${poiFeatures.length} official POIs from ${officialPoisPath} (skipped mock generation)`,
  );
} else {
  const oldPoisAll = readGitJson(`${FALLBACK_GIT_REF}:public/data/pois.geojson`);
  const oldProvincePois = oldPoisAll.features.filter((f) => f.properties?.regionCode === provinceCode);

  const mapOldPoiCategory = (cat) => {
    if (cat === 'mall' || cat === 'supermarket') return 'retail';
    return 'logistics';
  };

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
}

const poisGeoJson = {
  type: 'FeatureCollection',
  features: poiFeatures,
};

// 6. Load official companies.geojson if present, otherwise generate ~300 mock Point features
const officialCompanyCandidates = [
  `/home/hplab/nocow/proj_clones/web/data/layer6/companies_${provinceCode}_official.geojson`,
  ...(provinceCode === '46'
    ? ['/home/hplab/nocow/proj_clones/web/data/layer6/companies_hue_official.geojson']
    : []),
];
const officialCompaniesPath = officialCompanyCandidates.find((p) => fs.existsSync(p));

let companyFeatures = [];
let usedOfficialCompanies = false;
let officialCompaniesRaw = null;
if (officialCompaniesPath) {
  officialCompaniesRaw = fs.readFileSync(officialCompaniesPath, 'utf8');
  const officialFc = JSON.parse(officialCompaniesRaw);
  if (officialFc?.type !== 'FeatureCollection' || !Array.isArray(officialFc.features)) {
    throw new Error(`Invalid official companies GeoJSON at ${officialCompaniesPath}`);
  }
  for (const cf of officialFc.features) {
    const p = cf?.properties || {};
    const coords = cf?.geometry?.coordinates;
    if (
      cf?.geometry?.type !== 'Point' ||
      !Array.isArray(coords) ||
      coords.length < 2 ||
      !Number.isFinite(coords[0]) ||
      !Number.isFinite(coords[1])
    ) {
      throw new Error(`Invalid official company geometry for ${p.id ?? p.taxCode ?? 'unknown'}`);
    }
    const wf = wardByCode.get(String(p.wardCode ?? ''));
    if (!wf || !turf.booleanPointInPolygon(turf.point([coords[0], coords[1]]), wf)) {
      throw new Error(
        `Official company ${p.id ?? p.taxCode ?? 'unknown'} outside assigned ward ${p.wardCode}`,
      );
    }
    companyFeatures.push(cf);
  }
  usedOfficialCompanies = true;
  console.log(
    `  Loaded ${companyFeatures.length} official companies from ${officialCompaniesPath} (skipped mock generation)`,
  );
} else {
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
  zoom: DEFAULT_ZOOM,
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

const GENERIC_ROAD_NAME_RE =
  /^(Đường nội bộ|Đường dân sinh|Kiệt không tên|Ngõ không tên|Tuyến trục chính|Tuyến nhánh|Hẻm không tên|Unnamed)/i;
const roadSearchBest = new Map();
for (const rf of roadFeatures) {
  const p = rf.properties;
  if (!p.name || GENERIC_ROAD_NAME_RE.test(String(p.name).trim())) continue;
  const dedupKey = `${normalizeText(p.name)}|${p.wardCode}|${p.roadClass}`;
  const prev = roadSearchBest.get(dedupKey);
  if (!prev || (p.lengthKm ?? 0) > (prev.properties.lengthKm ?? 0)) {
    roadSearchBest.set(dedupKey, rf);
  }
}

for (const rf of roadSearchBest.values()) {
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
  ['province.geojson', provinceGeoJson, null],
  ['wards.geojson', wardsGeoJson, null],
  ['roads.geojson', roadsGeoJson, officialRoadsRaw],
  ['pois.geojson', poisGeoJson, officialPoisRaw],
  ['ward_demographics.json', wardDemographicsJson, officialDemoRaw],
  ['companies.geojson', companiesGeoJson, officialCompaniesRaw],
  ['search_index.json', searchIndex, null],
];

for (const [filename, payload, rawOverride] of outputs) {
  const filePath = path.join(DATA_DIR, filename);
  const content = rawOverride ?? JSON.stringify(payload);
  fs.writeFileSync(filePath, content, 'utf8');
  const kb = (Buffer.byteLength(content, 'utf8') / 1024).toFixed(1);
  console.log(`  ✓ ${filename.padEnd(24)} ${kb.padStart(7)} KB${rawOverride ? ' (official preserved)' : ''}`);
}

const officialPoiCount = poiFeatures.filter((f) => f.properties.dataSource === 'official').length;
const mockPoiCount = poiFeatures.length - officialPoiCount;
const officialRoadCount = roadFeatures.filter((f) => f.properties.dataSource === 'official').length;
const mockRoadCount = roadFeatures.length - officialRoadCount;
const officialCompanyCount = companyFeatures.filter((f) => f.properties.dataSource === 'official').length;
const mockCompanyCount = companyFeatures.length - officialCompanyCount;
const demoProvOfficial = wardDemographicsJson.find((d) => d.level === 'province')?.dataSource === 'official';
const demoWardOfficialCount = demoWards.filter((d) => d.dataSource === 'official').length;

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
  defaultZoom: ${DEFAULT_ZOOM},
};
`;
  fs.writeFileSync(configPath, configSrc, 'utf8');
  console.log(`  ✓ updated src/config/province.ts for "${provinceCode}"`);
}

console.log(
  `\nValidation PASSED: ${wardFeatures.length}/${demoWards.length} wards ` +
    `(demographics: ${demoProvOfficial ? 'official' : 'mock'} province, ${demoWardOfficialCount} official/${demoWards.length - demoWardOfficialCount} mock wards; usedOfficial=${usedOfficialDemographics}) | ` +
    `${poiContained}/${poiFeatures.length} POIs inside ward (${officialPoiCount} official + ${mockPoiCount} mock; usedOfficial=${usedOfficialPois}) | ` +
    `${companyContained}/${companyFeatures.length} companies inside ward (${officialCompanyCount} official + ${mockCompanyCount} mock; usedOfficial=${usedOfficialCompanies}) | ` +
    `${roadFeatures.length} roads (${officialRoadCount} official + ${mockRoadCount} mock; usedOfficial=${usedOfficialRoads}) | ` +
    `${searchIndex.length} search entries (${roadSearchBest.size} indexed roads) | ` +
    `Total pop: ${totalPopActual.toLocaleString('en-US')}`,
);
