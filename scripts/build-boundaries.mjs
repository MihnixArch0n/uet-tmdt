#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import * as turf from '@turf/turf';

const REPO_ROOT = process.cwd();
const RAW_ROOT = process.env.LAYER1_RAW_DIR || '/home/hplab/nocow/proj_clones/web/data/layer1';
const VPD_DIR = path.join(RAW_ROOT, 'vietnamese-provinces-database', 'json');
const VPD_UNITS_PATH = path.join(VPD_DIR, 'full_json_generated_data_vn_units.json');
const VPD_GEOJSON_DIR = path.join(VPD_DIR, 'geojson');
const GSO1_JSON_PATH =
  process.env.GSO1_JSON_PATH || '/home/hplab/nocow/proj_clones/web/data/gso/1/PL.V02.01.json';
const OUT_DIR = path.join(REPO_ROOT, 'public', 'data', 'boundaries');
const WARDS_OUT_DIR = path.join(OUT_DIR, 'wards');

const ONE_MB = 1024 * 1024;
const TWO_MB = 2 * 1024 * 1024;
const TARGET_WARD_BYTES = 450 * 1024; // Prefer 50-450 KB while strictly < 2 MB
const MAPPING_MAX_BYTES = 100 * 1024;

const LEGACY_FILES_TO_DELETE = [
  'districts.geojson',
  'wards.geojson',
  'provinces_sample.geojson',
];

// Official VPD v5.2.0 (388/NQ-UBTVQH16, 20/09/2026):
// - 9 Centrally-Governed Cities (01, 22, 24, 31, 46, 48, 75, 79, 92) + 25 Provinces = 34
// - Canonical modern tone placement for Thanh Hóa ("38") and Khánh Hòa ("56")
const PROVINCE_NAME_OVERRIDES = {
  '38': 'Tỉnh Thanh Hóa',
  '56': 'Tỉnh Khánh Hòa',
};

const PROVINCE_NAME_EN_OVERRIDES = {
  '01': 'Hanoi City',
  '31': 'Hai Phong City',
};

const WARD_NAME_EN_BASE_OVERRIDES = {
  '20333': 'Hoang Sa',
  '22736': 'Truong Sa',
};

const WARD_UNIT_TYPE_EN = {
  'Phường': 'Ward',
  'Xã': 'Commune',
  'Đặc khu': 'Special Zone',
};

const PROVINCE_EXTRA_ALIASES = {
  '01': ['Hà Nội', 'Ha Noi', 'Hanoi', 'TP Hà Nội', 'HN'],
  '22': ['Quảng Ninh', 'Quang Ninh', 'Thành phố Quảng Ninh', 'TP Quảng Ninh', 'Quang Ninh City', 'Hạ Long', 'Ha Long', 'QN'],
  '24': ['Bắc Ninh', 'Bac Ninh', 'Thành phố Bắc Ninh', 'TP Bắc Ninh', 'Bac Ninh City', 'Bắc Giang', 'Bac Giang', 'BN'],
  '31': ['Hải Phòng', 'Hai Phong', 'Haiphong', 'TP Hải Phòng', 'HP', 'Bạch Long Vĩ', 'Cát Hải'],
  '38': ['Thanh Hóa', 'Thanh Hoá', 'Tỉnh Thanh Hoá', 'Thanh Hoa', 'TH'],
  '44': ['Quảng Trị', 'Quang Tri', 'Cồn Cỏ', 'Con Co'],
  '46': ['Huế', 'Hue', 'Thành phố Huế', 'TP Huế', 'Thừa Thiên Huế'],
  '48': ['Đà Nẵng', 'Da Nang', 'TP Đà Nẵng', 'ĐN', 'Hoàng Sa', 'Hoang Sa'],
  '51': ['Quảng Ngãi', 'Quang Ngai', 'Lý Sơn', 'Ly Son'],
  '56': ['Khánh Hòa', 'Khánh Hoà', 'Tỉnh Khánh Hoà', 'Khanh Hoa', 'Nha Trang', 'Trường Sa', 'Truong Sa'],
  '68': ['Lâm Đồng', 'Lam Dong', 'Đà Lạt', 'Da Lat', 'Phú Quý'],
  '75': ['Đồng Nai', 'Dong Nai', 'Thành phố Đồng Nai', 'TP Đồng Nai', 'Dong Nai City', 'Biên Hòa', 'Bien Hoa'],
  '79': ['Hồ Chí Minh', 'Ho Chi Minh', 'TP HCM', 'TPHCM', 'HCM', 'Sài Gòn', 'Sai Gon', 'SG', 'Côn Đảo', 'Con Dao'],
  '91': ['An Giang', 'An Giang', 'Phú Quốc', 'Phu Quoc', 'Long Xuyên'],
  '92': ['Cần Thơ', 'Can Tho', 'TP Cần Thơ', 'CT'],
};

// Authoritative 63-province legacy table -> VPD v5.2.0 34-province target (9 Cities + 25 Provinces)
const PROVINCE_63_TABLE = [
  { code: 'VN-01', nameVi: 'Tỉnh Lai Châu', gsoCode: '12', new34NameVi: 'Tỉnh Lai Châu', aliases: ['Lai Chau', 'LC'] },
  { code: 'VN-02', nameVi: 'Tỉnh Lào Cai', gsoCode: '10', new34NameVi: 'Tỉnh Lào Cai', aliases: ['Lao Cai', 'Lào Cai mới'] },
  { code: 'VN-03', nameVi: 'Tỉnh Hà Giang', gsoCode: '02', new34NameVi: 'Tỉnh Tuyên Quang', aliases: ['Ha Giang', 'Tuyên Quang mới'] },
  { code: 'VN-04', nameVi: 'Tỉnh Cao Bằng', gsoCode: '04', new34NameVi: 'Tỉnh Cao Bằng', aliases: ['Cao Bang', 'CB'] },
  { code: 'VN-05', nameVi: 'Tỉnh Sơn La', gsoCode: '14', new34NameVi: 'Tỉnh Sơn La', aliases: ['Son La', 'SL'] },
  { code: 'VN-06', nameVi: 'Tỉnh Yên Bái', gsoCode: '15', new34NameVi: 'Tỉnh Lào Cai', aliases: ['Yen Bai', 'Lào Cai mới'] },
  { code: 'VN-07', nameVi: 'Tỉnh Tuyên Quang', gsoCode: '08', new34NameVi: 'Tỉnh Tuyên Quang', aliases: ['Tuyen Quang', 'Tuyên Quang mới'] },
  { code: 'VN-09', nameVi: 'Tỉnh Lạng Sơn', gsoCode: '20', new34NameVi: 'Tỉnh Lạng Sơn', aliases: ['Lang Son', 'LS'] },
  { code: 'VN-13', nameVi: 'Tỉnh Quảng Ninh', gsoCode: '22', new34NameVi: 'Thành phố Quảng Ninh', aliases: ['Quang Ninh', 'QN', 'Hạ Long', 'Ha Long'] },
  { code: 'VN-14', nameVi: 'Tỉnh Hòa Bình', gsoCode: '17', new34NameVi: 'Tỉnh Phú Thọ', aliases: ['Hoa Binh', 'Hoà Bình', 'Phú Thọ mới'] },
  { code: 'VN-18', nameVi: 'Tỉnh Ninh Bình', gsoCode: '37', new34NameVi: 'Tỉnh Ninh Bình', aliases: ['Ninh Binh', 'Ninh Bình mới'] },
  { code: 'VN-20', nameVi: 'Tỉnh Thái Bình', gsoCode: '34', new34NameVi: 'Tỉnh Hưng Yên', aliases: ['Thai Binh', 'Hưng Yên mới'] },
  { code: 'VN-21', nameVi: 'Tỉnh Thanh Hóa', gsoCode: '38', new34NameVi: 'Tỉnh Thanh Hóa', aliases: ['Thanh Hoa', 'Thanh Hoá', 'TH'] },
  { code: 'VN-22', nameVi: 'Tỉnh Nghệ An', gsoCode: '40', new34NameVi: 'Tỉnh Nghệ An', aliases: ['Nghe An', 'Vinh'] },
  { code: 'VN-23', nameVi: 'Tỉnh Hà Tĩnh', gsoCode: '42', new34NameVi: 'Tỉnh Hà Tĩnh', aliases: ['Ha Tinh', 'HT'] },
  { code: 'VN-24', nameVi: 'Tỉnh Quảng Bình', gsoCode: '44', new34NameVi: 'Tỉnh Quảng Trị', aliases: ['Quang Binh', 'Đồng Hới', 'Quảng Trị mới'] },
  { code: 'VN-25', nameVi: 'Tỉnh Quảng Trị', gsoCode: '45', new34NameVi: 'Tỉnh Quảng Trị', aliases: ['Quang Tri', 'Quảng Trị mới'] },
  { code: 'VN-26', nameVi: 'Tỉnh Thừa Thiên Huế', gsoCode: '46', new34NameVi: 'Thành phố Huế', aliases: ['Huế', 'Hue', 'Thành phố Huế', 'TP Huế', 'Thua Thien Hue', 'TT Hue'] },
  { code: 'VN-27', nameVi: 'Tỉnh Quảng Nam', gsoCode: '49', new34NameVi: 'Thành phố Đà Nẵng', aliases: ['Quang Nam', 'Tam Kỳ', 'Hội An', 'Đà Nẵng mới'] },
  { code: 'VN-28', nameVi: 'Tỉnh Kon Tum', gsoCode: '62', new34NameVi: 'Tỉnh Quảng Ngãi', aliases: ['Kon Tum', 'Quảng Ngãi mới'] },
  { code: 'VN-29', nameVi: 'Tỉnh Quảng Ngãi', gsoCode: '51', new34NameVi: 'Tỉnh Quảng Ngãi', aliases: ['Quang Ngai', 'Quảng Ngãi mới'] },
  { code: 'VN-30', nameVi: 'Tỉnh Gia Lai', gsoCode: '64', new34NameVi: 'Tỉnh Gia Lai', aliases: ['Gia Lai', 'Pleiku', 'Gia Lai mới'] },
  { code: 'VN-31', nameVi: 'Tỉnh Bình Định', gsoCode: '52', new34NameVi: 'Tỉnh Gia Lai', aliases: ['Binh Dinh', 'Quy Nhơn', 'Gia Lai mới'] },
  { code: 'VN-32', nameVi: 'Tỉnh Phú Yên', gsoCode: '54', new34NameVi: 'Tỉnh Đắk Lắk', aliases: ['Phu Yen', 'Tuy Hòa', 'Đắk Lắk mới'] },
  { code: 'VN-33', nameVi: 'Tỉnh Đắk Lắk', gsoCode: '66', new34NameVi: 'Tỉnh Đắk Lắk', aliases: ['Dak Lak', 'Buôn Ma Thuột', 'Đắk Lắk mới'] },
  { code: 'VN-34', nameVi: 'Tỉnh Khánh Hòa', gsoCode: '56', new34NameVi: 'Tỉnh Khánh Hòa', aliases: ['Khanh Hoa', 'Khánh Hoà', 'Nha Trang', 'Trường Sa', 'Truong Sa', 'Khánh Hòa mới'] },
  { code: 'VN-35', nameVi: 'Tỉnh Lâm Đồng', gsoCode: '68', new34NameVi: 'Tỉnh Lâm Đồng', aliases: ['Lam Dong', 'Đà Lạt', 'Da Lat', 'Lâm Đồng mới'] },
  { code: 'VN-36', nameVi: 'Tỉnh Ninh Thuận', gsoCode: '58', new34NameVi: 'Tỉnh Khánh Hòa', aliases: ['Ninh Thuan', 'Phan Rang', 'Khánh Hòa mới'] },
  { code: 'VN-37', nameVi: 'Tỉnh Tây Ninh', gsoCode: '72', new34NameVi: 'Tỉnh Tây Ninh', aliases: ['Tay Ninh', 'Tây Ninh mới'] },
  { code: 'VN-39', nameVi: 'Tỉnh Đồng Nai', gsoCode: '75', new34NameVi: 'Thành phố Đồng Nai', aliases: ['Dong Nai', 'Biên Hòa', 'Đồng Nai mới'] },
  { code: 'VN-40', nameVi: 'Tỉnh Bình Thuận', gsoCode: '60', new34NameVi: 'Tỉnh Lâm Đồng', aliases: ['Binh Thuan', 'Phan Thiết', 'Lâm Đồng mới'] },
  { code: 'VN-41', nameVi: 'Tỉnh Long An', gsoCode: '80', new34NameVi: 'Tỉnh Tây Ninh', aliases: ['Long An', 'Tân An', 'Tây Ninh mới'] },
  { code: 'VN-43', nameVi: 'Tỉnh Bà Rịa - Vũng Tàu', gsoCode: '77', new34NameVi: 'Thành phố Hồ Chí Minh', aliases: ['Ba Ria Vung Tau', 'BR-VT', 'BRVT', 'Vũng Tàu', 'TP. Hồ Chí Minh mới'] },
  { code: 'VN-44', nameVi: 'Tỉnh An Giang', gsoCode: '89', new34NameVi: 'Tỉnh An Giang', aliases: ['An Giang', 'Long Xuyên', 'An Giang mới'] },
  { code: 'VN-45', nameVi: 'Tỉnh Đồng Tháp', gsoCode: '87', new34NameVi: 'Tỉnh Đồng Tháp', aliases: ['Dong Thap', 'Cao Lãnh', 'Đồng Tháp mới'] },
  { code: 'VN-46', nameVi: 'Tỉnh Tiền Giang', gsoCode: '82', new34NameVi: 'Tỉnh Đồng Tháp', aliases: ['Tien Giang', 'Mỹ Tho', 'Đồng Tháp mới'] },
  { code: 'VN-47', nameVi: 'Tỉnh Kiên Giang', gsoCode: '91', new34NameVi: 'Tỉnh An Giang', aliases: ['Kien Giang', 'Phú Quốc', 'Rạch Giá', 'An Giang mới'] },
  { code: 'VN-49', nameVi: 'Tỉnh Vĩnh Long', gsoCode: '86', new34NameVi: 'Tỉnh Vĩnh Long', aliases: ['Vinh Long', 'Vĩnh Long mới'] },
  { code: 'VN-50', nameVi: 'Tỉnh Bến Tre', gsoCode: '83', new34NameVi: 'Tỉnh Vĩnh Long', aliases: ['Ben Tre', 'Vĩnh Long mới'] },
  { code: 'VN-51', nameVi: 'Tỉnh Trà Vinh', gsoCode: '84', new34NameVi: 'Tỉnh Vĩnh Long', aliases: ['Tra Vinh', 'Vĩnh Long mới'] },
  { code: 'VN-52', nameVi: 'Tỉnh Sóc Trăng', gsoCode: '94', new34NameVi: 'Thành phố Cần Thơ', aliases: ['Soc Trang', 'Cần Thơ mới'] },
  { code: 'VN-53', nameVi: 'Tỉnh Bắc Kạn', gsoCode: '06', new34NameVi: 'Tỉnh Thái Nguyên', aliases: ['Bac Kan', 'Bắc Cạn', 'Thái Nguyên mới'] },
  { code: 'VN-54', nameVi: 'Tỉnh Bắc Giang', gsoCode: '24', new34NameVi: 'Thành phố Bắc Ninh', aliases: ['Bac Giang', 'Bắc Ninh mới'] },
  { code: 'VN-55', nameVi: 'Tỉnh Bạc Liêu', gsoCode: '95', new34NameVi: 'Tỉnh Cà Mau', aliases: ['Bac Lieu', 'Cà Mau mới'] },
  { code: 'VN-56', nameVi: 'Tỉnh Bắc Ninh', gsoCode: '27', new34NameVi: 'Thành phố Bắc Ninh', aliases: ['Bac Ninh', 'BN', 'Bắc Ninh mới'] },
  { code: 'VN-57', nameVi: 'Tỉnh Bình Dương', gsoCode: '74', new34NameVi: 'Thành phố Hồ Chí Minh', aliases: ['Binh Duong', 'Thủ Dầu Một', 'TP. Hồ Chí Minh mới'] },
  { code: 'VN-58', nameVi: 'Tỉnh Bình Phước', gsoCode: '70', new34NameVi: 'Thành phố Đồng Nai', aliases: ['Binh Phuoc', 'Đồng Xoài', 'Đồng Nai mới'] },
  { code: 'VN-59', nameVi: 'Tỉnh Cà Mau', gsoCode: '96', new34NameVi: 'Tỉnh Cà Mau', aliases: ['Ca Mau', 'Cà Mau mới'] },
  { code: 'VN-61', nameVi: 'Tỉnh Hải Dương', gsoCode: '30', new34NameVi: 'Thành phố Hải Phòng', aliases: ['Hai Duong', 'Hải Phòng mới'] },
  { code: 'VN-63', nameVi: 'Tỉnh Hà Nam', gsoCode: '35', new34NameVi: 'Tỉnh Ninh Bình', aliases: ['Ha Nam', 'Phủ Lý', 'Ninh Bình mới'] },
  { code: 'VN-66', nameVi: 'Tỉnh Hưng Yên', gsoCode: '33', new34NameVi: 'Tỉnh Hưng Yên', aliases: ['Hung Yen', 'Hưng Yên mới'] },
  { code: 'VN-67', nameVi: 'Tỉnh Nam Định', gsoCode: '36', new34NameVi: 'Tỉnh Ninh Bình', aliases: ['Nam Dinh', 'Ninh Bình mới'] },
  { code: 'VN-68', nameVi: 'Tỉnh Phú Thọ', gsoCode: '25', new34NameVi: 'Tỉnh Phú Thọ', aliases: ['Phu Tho', 'Việt Trì', 'Phú Thọ mới'] },
  { code: 'VN-69', nameVi: 'Tỉnh Thái Nguyên', gsoCode: '19', new34NameVi: 'Tỉnh Thái Nguyên', aliases: ['Thai Nguyen', 'TN', 'Thái Nguyên mới'] },
  { code: 'VN-70', nameVi: 'Tỉnh Vĩnh Phúc', gsoCode: '26', new34NameVi: 'Tỉnh Phú Thọ', aliases: ['Vinh Phuc', 'Vĩnh Yên', 'Phú Thọ mới'] },
  { code: 'VN-71', nameVi: 'Tỉnh Điện Biên', gsoCode: '11', new34NameVi: 'Tỉnh Điện Biên', aliases: ['Dien Bien', 'Điện Biên Phủ'] },
  { code: 'VN-72', nameVi: 'Tỉnh Đắk Nông', gsoCode: '67', new34NameVi: 'Tỉnh Lâm Đồng', aliases: ['Dak Nong', 'Gia Nghĩa', 'Lâm Đồng mới'] },
  { code: 'VN-73', nameVi: 'Tỉnh Hậu Giang', gsoCode: '93', new34NameVi: 'Thành phố Cần Thơ', aliases: ['Hau Giang', 'Vị Thanh', 'Cần Thơ mới'] },
  { code: 'VN-CT', nameVi: 'Thành phố Cần Thơ', gsoCode: '92', new34NameVi: 'Thành phố Cần Thơ', aliases: ['Can Tho', 'TP Cần Thơ', 'CT', 'Cần Thơ mới'] },
  { code: 'VN-DN', nameVi: 'Thành phố Đà Nẵng', gsoCode: '48', new34NameVi: 'Thành phố Đà Nẵng', aliases: ['Da Nang', 'TP Đà Nẵng', 'ĐN', 'DN', 'Hoàng Sa', 'Hoang Sa', 'Đà Nẵng mới'] },
  { code: 'VN-HN', nameVi: 'Thành phố Hà Nội', gsoCode: '01', new34NameVi: 'Thành phố Hà Nội', aliases: ['Ha Noi', 'Hà Nội', 'TP Hà Nội', 'HN', 'Hanoi'] },
  { code: 'VN-HP', nameVi: 'Thành phố Hải Phòng', gsoCode: '31', new34NameVi: 'Thành phố Hải Phòng', aliases: ['Hai Phong', 'TP Hải Phòng', 'HP', 'Hải Phòng mới'] },
  { code: 'VN-SG', nameVi: 'Thành phố Hồ Chí Minh', gsoCode: '79', new34NameVi: 'Thành phố Hồ Chí Minh', aliases: ['Ho Chi Minh', 'TP HCM', 'TPHCM', 'HCM', 'Sài Gòn', 'Sai Gon', 'SG', 'TP. Hồ Chí Minh mới'] },
];

function roundCoord(val) {
  return Math.round(val * 1e5) / 1e5;
}

function roundCoordsRecursive(coords) {
  if (typeof coords[0] === 'number') {
    return [roundCoord(coords[0]), roundCoord(coords[1])];
  }
  return coords.map(roundCoordsRecursive);
}

function normalizeVietnameseText(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function toAsciiTitle(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .trim();
}

function formatLegacyProvinceNameEn(nameVi) {
  if (nameVi === 'Thành phố Hà Nội') return 'Hanoi City';
  if (nameVi === 'Thành phố Hải Phòng') return 'Hai Phong City';
  if (nameVi === 'Thành phố Đà Nẵng') return 'Da Nang City';
  if (nameVi === 'Thành phố Hồ Chí Minh') return 'Ho Chi Minh City';
  if (nameVi === 'Thành phố Cần Thơ') return 'Can Tho City';
  if (nameVi === 'Thành phố Huế') return 'Hue City';
  const stripped = toAsciiTitle(stripAdminPrefix(nameVi));
  if (nameVi.startsWith('Thành phố ')) return `${stripped} City`;
  return `${stripped} Province`;
}

function stripAdminPrefix(name) {
  return String(name ?? '')
    .replace(/^(Thành phố|Tỉnh|Phường|Xã|Đặc khu)\s+/i, '')
    .trim();
}

function normalizeGeoPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function simplifySinglePolygon(polyCoords, tolerance) {
  const polyFeat = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'Polygon', coordinates: polyCoords },
  };
  let candidate = polyCoords;
  try {
    const simplified = turf.simplify(polyFeat, {
      tolerance,
      highQuality: true,
      mutate: false,
    });
    const out = simplified?.geometry?.coordinates;
    if (Array.isArray(out) && out.length > 0 && Array.isArray(out[0]) && out[0].length >= 4) {
      candidate = out;
    }
  } catch {
    candidate = polyCoords;
  }

  const validRings = candidate
    .filter((ring) => Array.isArray(ring) && ring.length >= 4)
    .map((ring) => roundCoordsRecursive(ring));

  if (validRings.length > 0 && validRings[0].length >= 4) {
    return validRings;
  }

  // Fallback to 5-decimal-rounded original rings so tiny island polygons are never dropped
  return polyCoords
    .filter((ring) => Array.isArray(ring) && ring.length >= 4)
    .map((ring) => roundCoordsRecursive(ring));
}

function simplifyPolygonsWithTolerance(rawPolys, mainlandTol, islandTol) {
  if (rawPolys.length === 0) {
    throw new Error('Feature has zero polygons');
  }
  const areas = rawPolys.map((poly) =>
    turf.area({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: poly } })
  );
  const maxArea = Math.max(...areas);

  const result = [];
  for (let i = 0; i < rawPolys.length; i++) {
    const poly = rawPolys[i];
    const polyBbox = turf.bbox({
      type: 'Feature',
      properties: {},
      geometry: { type: 'Polygon', coordinates: poly },
    });
    const isIslandOrSmall = areas[i] < maxArea * 0.1 || areas[i] < 500e6 || polyBbox[0] > 109.6;
    const tol = isIslandOrSmall ? islandTol : mainlandTol;
    const simplifiedRings = simplifySinglePolygon(poly, tol);
    if (simplifiedRings.length > 0) {
      result.push(simplifiedRings);
    }
  }

  if (result.length === 0) {
    throw new Error('All polygons dropped after simplification');
  }
  return result;
}

function toGeometry(polys) {
  if (polys.length === 1) {
    return { type: 'Polygon', coordinates: polys[0] };
  }
  return { type: 'MultiPolygon', coordinates: polys };
}

function computeCenterAndBboxFromRawOrSimplified(geometry) {
  const polys = normalizeGeoPolygons(geometry);
  if (polys.length === 0) {
    throw new Error('Cannot compute center/bbox of empty geometry');
  }

  let bestIdx = 0;
  let bestArea = -1;
  const polyMetas = polys.map((poly, idx) => {
    const feat = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: poly } };
    const area = turf.area(feat);
    const bbox = turf.bbox(feat).map(roundCoord);
    if (area > bestArea) {
      bestArea = area;
      bestIdx = idx;
    }
    return { feat, area, bbox };
  });

  const largestFeat = polyMetas[bestIdx].feat;
  const largestBbox = polyMetas[bestIdx].bbox;

  let centerPt = turf.centerOfMass(largestFeat);
  if (!turf.booleanPointInPolygon(centerPt, largestFeat)) {
    centerPt = turf.pointOnFeature(largestFeat);
  }
  const center = [
    roundCoord(centerPt.geometry.coordinates[0]),
    roundCoord(centerPt.geometry.coordinates[1]),
  ];

  // Exclude distant offshore islands (> 1.0 deg from mainland bbox) from fitBounds bbox
  // while retaining all island polygons in geometry.
  const nearbyPolys = polyMetas.filter(({ bbox }) => {
    const dx = Math.max(largestBbox[0] - bbox[2], bbox[0] - largestBbox[2], 0);
    const dy = Math.max(largestBbox[1] - bbox[3], bbox[1] - largestBbox[3], 0);
    return dx <= 1.0 && dy <= 1.0;
  });

  const bboxPolys = nearbyPolys.length > 0 ? nearbyPolys : polyMetas;
  const bbox = [
    Math.min(...bboxPolys.map((p) => p.bbox[0])),
    Math.min(...bboxPolys.map((p) => p.bbox[1])),
    Math.max(...bboxPolys.map((p) => p.bbox[2])),
    Math.max(...bboxPolys.map((p) => p.bbox[3])),
  ].map(roundCoord);

  return { center, bbox };
}

function loadGsoAreaMap() {
  const map = new Map();
  if (!fs.existsSync(GSO1_JSON_PATH)) return map;
  try {
    const rawText = fs.readFileSync(GSO1_JSON_PATH, 'utf8').replace(/\0+$/g, '').trim();
    const raw = JSON.parse(rawText);
    const labels = raw?.dataset?.dimension?.['Địa phương']?.category?.label || {};
    const values = raw?.dataset?.value || [];
    for (const [idxStr, label] of Object.entries(labels)) {
      const idx = Number(idxStr);
      const area = values[idx * 3];
      if (typeof area === 'number' && Number.isFinite(area)) {
        const cleanLabel = String(label).replace(/^TP\.\s*/i, '');
        map.set(normalizeVietnameseText(cleanLabel), Math.round(area * 100) / 100);
      }
    }
  } catch (err) {
    console.warn(`Warning: unable to parse ${GSO1_JSON_PATH}:`, err.message);
  }
  return map;
}

function writeJsonStrict(filePath, data, maxBytes) {
  const serialized = JSON.stringify(data);
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes >= maxBytes) {
    throw new Error(`Output ${filePath} exceeds limit (${bytes} >= ${maxBytes} bytes)`);
  }
  fs.writeFileSync(filePath, serialized, 'utf8');
  return bytes;
}

function main() {
  if (!fs.existsSync(VPD_UNITS_PATH)) {
    throw new Error(`VPD units JSON not found: ${VPD_UNITS_PATH}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.rmSync(WARDS_OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(WARDS_OUT_DIR, { recursive: true });

  // Delete legacy pre-07/2025 artifacts
  for (const legacyFile of LEGACY_FILES_TO_DELETE) {
    const target = path.join(OUT_DIR, legacyFile);
    if (fs.existsSync(target)) {
      fs.rmSync(target, { force: true });
      console.log(`Deleted legacy boundary file: ${legacyFile}`);
    }
  }

  const vpdUnits = JSON.parse(fs.readFileSync(VPD_UNITS_PATH, 'utf8'));
  if (!Array.isArray(vpdUnits) || vpdUnits.length !== 34) {
    throw new Error(`Expected 34 provinces in VPD JSON, got ${vpdUnits?.length}`);
  }

  const gsoAreaMap = loadGsoAreaMap();

  const provinceNameByCode = new Map();
  const provinceNameEnByCode = new Map();
  const provinceCodeByNormName = new Map();
  for (const p of vpdUnits) {
    const canonicalName = PROVINCE_NAME_OVERRIDES[p.Code] || p.FullName;
    const canonicalNameEn = PROVINCE_NAME_EN_OVERRIDES[p.Code] || p.FullNameEn;
    provinceNameByCode.set(p.Code, canonicalName);
    provinceNameEnByCode.set(p.Code, canonicalNameEn);
    provinceCodeByNormName.set(normalizeVietnameseText(canonicalName), p.Code);
    provinceCodeByNormName.set(normalizeVietnameseText(p.FullName), p.Code);
  }

  // Build mapping_63_to_34.json with official 2-digit GSO new34Code & canonical VI/EN names
  const mapping63To34 = PROVINCE_63_TABLE.map((entry) => {
    const new34Code = provinceCodeByNormName.get(normalizeVietnameseText(entry.new34NameVi));
    if (!new34Code) {
      throw new Error(`Unable to resolve new34Code for ${entry.new34NameVi}`);
    }
    const new34NameVi = provinceNameByCode.get(new34Code);
    const new34NameEn = provinceNameEnByCode.get(new34Code);
    const nameEn = formatLegacyProvinceNameEn(entry.nameVi);
    const aliasSet = new Set([
      ...entry.aliases,
      nameEn,
      stripAdminPrefix(entry.nameVi),
      new34NameVi,
      new34NameEn,
      stripAdminPrefix(new34NameVi),
    ]);
    return {
      code: entry.code,
      nameVi: entry.nameVi,
      nameEn,
      gsoCode: entry.gsoCode,
      new34Code,
      new34NameVi,
      new34NameEn,
      aliases: Array.from(aliasSet),
    };
  });

  if (mapping63To34.length !== 63) {
    throw new Error(`Expected 63 entries in mapping_63_to_34, got ${mapping63To34.length}`);
  }

  const mappingsByNew34 = new Map();
  for (const m of mapping63To34) {
    const arr = mappingsByNew34.get(m.new34Code) || [];
    arr.push(m);
    mappingsByNew34.set(m.new34Code, arr);
  }

  const provinceFeatures = [];
  const countryPolygons = [];
  const searchIndex = [
    {
      code: 'VN',
      name: 'Việt Nam',
      nameEn: 'Vietnam',
      normalizedName: 'viet nam',
      level: 'country',
      aliases: ['Vietnam', 'Việt Nam', 'VN', 'Toàn quốc'],
      normalizedAliases: ['vietnam', 'viet nam', 'vn', 'toan quoc'],
      center: [106.0, 16.0],
      zoom: 5.5,
    },
  ];

  let totalWardsWritten = 0;
  let maxWardFileBytes = 0;
  let minWardFileBytes = Infinity;
  let cityCount = 0;
  let tinhCount = 0;
  let cityEnCount = 0;
  let tinhEnCount = 0;
  const wardSearchEntries = [];

  for (const p of vpdUnits) {
    const code = p.Code;
    const name = PROVINCE_NAME_OVERRIDES[code] || p.FullName;
    const nameEn = PROVINCE_NAME_EN_OVERRIDES[code] || p.FullNameEn;
    if (name.startsWith('Thành phố ')) cityCount++;
    else if (name.startsWith('Tỉnh ')) tinhCount++;
    if (nameEn.endsWith(' City')) cityEnCount++;
    else if (nameEn.endsWith(' Province')) tinhEnCount++;

    const provDir = path.join(VPD_GEOJSON_DIR, `${code}_${p.CodeName}`);
    const provGeoPath = path.join(provDir, `${code}_${p.CodeName}.geojson`);
    const provGeoRaw = JSON.parse(fs.readFileSync(provGeoPath, 'utf8'));
    const provFeatRaw = provGeoRaw.features[0];
    const rawProvPolys = normalizeGeoPolygons(provFeatRaw.geometry);
    const rawPolygonCount = rawProvPolys.length;

    const simplifiedProvPolys = simplifyPolygonsWithTolerance(rawProvPolys, 0.0045, 0.001);
    if (simplifiedProvPolys.length < rawPolygonCount) {
      throw new Error(`Province ${code} dropped polygons (${simplifiedProvPolys.length} < ${rawPolygonCount})`);
    }

    for (const poly of simplifiedProvPolys) {
      countryPolygons.push(poly);
    }

    const provGeometry = toGeometry(simplifiedProvPolys);
    const { center: provCenter, bbox: provBbox } = computeCenterAndBboxFromRawOrSimplified(provGeometry);
    const gsoArea = gsoAreaMap.get(normalizeVietnameseText(stripAdminPrefix(name)));
    const provAreaKm2 =
      typeof gsoArea === 'number'
        ? gsoArea
        : typeof provFeatRaw.properties?.areaKm2 === 'number'
          ? provFeatRaw.properties.areaKm2
          : null;

    provinceFeatures.push({
      type: 'Feature',
      properties: {
        code,
        name,
        nameEn,
        level: 'province',
        parentCode: 'VN',
        center: provCenter,
        areaKm2: provAreaKm2,
        wardCount: p.Wards.length,
        hasChildren: true,
        bbox: provBbox,
      },
      geometry: provGeometry,
    });

    const provMappings = mappingsByNew34.get(code) || [];
    const normCoreName = normalizeVietnameseText(stripAdminPrefix(name));
    const mergedEntries = provMappings.filter(
      (m) => normalizeVietnameseText(stripAdminPrefix(m.nameVi)) !== normCoreName
    );
    const mergedFrom = Array.from(new Set(mergedEntries.map((m) => m.nameVi)));
    const mergedFromEn = Array.from(new Set(mergedEntries.map((m) => m.nameEn)));
    const provAliasSet = new Set([
      stripAdminPrefix(name),
      p.Name,
      p.NameEn,
      p.FullName,
      p.FullNameEn,
      nameEn,
      code,
      ...(PROVINCE_EXTRA_ALIASES[code] || []),
    ]);
    for (const m of provMappings) {
      provAliasSet.add(m.nameVi);
      provAliasSet.add(m.nameEn);
      provAliasSet.add(stripAdminPrefix(m.nameVi));
      provAliasSet.add(m.code);
      provAliasSet.add(m.gsoCode);
      for (const a of m.aliases) provAliasSet.add(a);
    }
    const provAliases = Array.from(provAliasSet).filter(Boolean);
    const provNormAliases = Array.from(
      new Set(provAliases.map((a) => normalizeVietnameseText(a)).filter(Boolean))
    );

    searchIndex.push({
      code,
      name,
      nameEn,
      normalizedName: normalizeVietnameseText(name),
      level: 'province',
      parentCode: 'VN',
      parentName: 'Việt Nam',
      parentNameEn: 'Vietnam',
      areaKm2: provAreaKm2,
      ...(mergedFrom.length > 0 ? { mergedFrom, mergedFromEn } : {}),
      aliases: provAliases,
      normalizedAliases: provNormAliases,
      center: provCenter,
      zoom: 9.2,
    });

    // Build ward features for this province using adaptive tolerance (< 2 MB hard cap, target 50-450 KB)
    const wardsDir = path.join(provDir, 'wards');
    const rawWards = p.Wards.map((w) => {
      const unitType = w.AdministrativeUnitShortName;
      const unitEn = WARD_UNIT_TYPE_EN[unitType];
      if (!unitEn) {
        throw new Error(`Unknown ward unitType "${unitType}" for ${w.Code}`);
      }
      const wardNameVi = w.FullName.startsWith(`${unitType} `)
        ? w.FullName
        : `${unitType} ${w.Name}`;
      const baseEn = WARD_NAME_EN_BASE_OVERRIDES[w.Code] || w.NameEn;
      const wardNameEn = `${baseEn} ${unitEn}`;

      if (!wardNameVi.startsWith(`${unitType} `)) {
        throw new Error(`Ward ${w.Code} VI name casing invalid: "${wardNameVi}"`);
      }
      if (!wardNameEn.endsWith(` ${unitEn}`)) {
        throw new Error(`Ward ${w.Code} EN name suffix invalid: "${wardNameEn}"`);
      }

      const wGeoPath = path.join(wardsDir, `${w.Code}_${w.CodeName}.geojson`);
      const wGeoRaw = JSON.parse(fs.readFileSync(wGeoPath, 'utf8'));
      const wFeatRaw = wGeoRaw.features[0];
      const rawWardPolys = normalizeGeoPolygons(wFeatRaw.geometry);
      const { center: wCenter, bbox: wBbox } = computeCenterAndBboxFromRawOrSimplified(wFeatRaw.geometry);
      return {
        meta: w,
        wardNameVi,
        wardNameEn,
        unitType,
        rawPolys: rawWardPolys,
        areaKm2:
          typeof wFeatRaw.properties?.areaKm2 === 'number' ? wFeatRaw.properties.areaKm2 : null,
        center: wCenter,
        bbox: wBbox,
      };
    });

    const tolerances = [0.0005, 0.0008, 0.0012, 0.0018, 0.0025, 0.0035, 0.005, 0.007];
    let chosenCollection = null;
    let chosenTol = tolerances[0];

    for (const tol of tolerances) {
      const features = rawWards.map((rw) => {
        const simplifiedPolys = simplifyPolygonsWithTolerance(rw.rawPolys, tol, Math.min(tol, 0.001));
        if (simplifiedPolys.length < rw.rawPolys.length) {
          throw new Error(`Ward ${rw.meta.Code} dropped polygons`);
        }
        return {
          type: 'Feature',
          properties: {
            code: rw.meta.Code,
            name: rw.wardNameVi,
            nameEn: rw.wardNameEn,
            level: 'ward',
            parentCode: code,
            center: rw.center,
            unitType: rw.unitType,
            areaKm2: rw.areaKm2,
            hasChildren: false,
            bbox: rw.bbox,
          },
          geometry: toGeometry(simplifiedPolys),
        };
      });

      const collection = { type: 'FeatureCollection', features };
      const bytes = Buffer.byteLength(JSON.stringify(collection), 'utf8');
      chosenCollection = collection;
      chosenTol = tol;
      if (bytes <= TARGET_WARD_BYTES) {
        break;
      }
      if (tol >= 0.0025 && bytes < TWO_MB) {
        // Already comfortably below 2 MB while preserving fine ward shape
        break;
      }
    }

    const wardOutPath = path.join(WARDS_OUT_DIR, `${code}.geojson`);
    const writtenWardBytes = writeJsonStrict(wardOutPath, chosenCollection, TWO_MB);
    maxWardFileBytes = Math.max(maxWardFileBytes, writtenWardBytes);
    minWardFileBytes = Math.min(minWardFileBytes, writtenWardBytes);
    totalWardsWritten += chosenCollection.features.length;

    console.log(
      `wards/${code}.geojson (${name}): ${chosenCollection.features.length} wards, tol=${chosenTol}, ${(writtenWardBytes / 1024).toFixed(1)} KB`
    );

    for (const rw of rawWards) {
      const wNorm = normalizeVietnameseText(rw.wardNameVi);
      const shortNorm = normalizeVietnameseText(rw.meta.Name);
      const aliasList = [];
      const normAliasSet = new Set();
      for (const candidate of [
        rw.wardNameEn,
        rw.meta.Name,
        rw.meta.NameEn,
        rw.meta.FullNameEn,
        rw.meta.Code,
      ]) {
        if (!candidate) continue;
        const cNorm = normalizeVietnameseText(candidate);
        if (cNorm && cNorm !== wNorm && !normAliasSet.has(cNorm)) {
          aliasList.push(candidate);
          normAliasSet.add(cNorm);
        }
      }
      if (shortNorm && !normAliasSet.has(shortNorm) && shortNorm !== wNorm) {
        aliasList.push(rw.meta.Name);
        normAliasSet.add(shortNorm);
      }

      wardSearchEntries.push({
        code: rw.meta.Code,
        name: rw.wardNameVi,
        nameEn: rw.wardNameEn,
        normalizedName: wNorm,
        level: 'ward',
        parentCode: code,
        parentName: name,
        parentNameEn: nameEn,
        unitType: rw.unitType,
        areaKm2: rw.areaKm2,
        aliases: aliasList,
        normalizedAliases: Array.from(normAliasSet),
        center: rw.center,
        zoom: 13.2,
      });
    }
  }

  searchIndex.push(...wardSearchEntries);

  if (cityCount !== 9 || tinhCount !== 25) {
    throw new Error(`Expected 9 Thành phố + 25 Tỉnh, got ${cityCount} + ${tinhCount}`);
  }
  if (cityEnCount !== 9 || tinhEnCount !== 25) {
    throw new Error(`Expected 9 City + 25 Province (EN), got ${cityEnCount} + ${tinhEnCount}`);
  }
  if (provinceFeatures.length !== 34) {
    throw new Error(`Expected 34 province features, got ${provinceFeatures.length}`);
  }
  if (totalWardsWritten !== 3321) {
    throw new Error(`Expected 3,321 wards written, got ${totalWardsWritten}`);
  }
  if (searchIndex.length !== 3356) {
    throw new Error(`Expected 3,356 search_index entries, got ${searchIndex.length}`);
  }

  // Verify Hoàng Sa (20333 in 48), Trường Sa (22736 in 56), and Xã Bắc Sơn (06325 in 20)
  const daNangWards = JSON.parse(fs.readFileSync(path.join(WARDS_OUT_DIR, '48.geojson'), 'utf8'));
  const khanhHoaWards = JSON.parse(fs.readFileSync(path.join(WARDS_OUT_DIR, '56.geojson'), 'utf8'));
  const langSonWards = JSON.parse(fs.readFileSync(path.join(WARDS_OUT_DIR, '20.geojson'), 'utf8'));
  const hoangSa = daNangWards.features.find((f) => f.properties.code === '20333');
  const truongSa = khanhHoaWards.features.find((f) => f.properties.code === '22736');
  const bacSon = langSonWards.features.find((f) => f.properties.code === '06325');
  if (!hoangSa || hoangSa.properties.nameEn !== 'Hoang Sa Special Zone') {
    throw new Error('Missing or misnamed Đặc khu Hoàng Sa (20333) in wards/48.geojson');
  }
  if (!truongSa || truongSa.properties.nameEn !== 'Truong Sa Special Zone') {
    throw new Error('Missing or misnamed Đặc khu Trường Sa (22736) in wards/56.geojson');
  }
  if (!bacSon || bacSon.properties.name !== 'Xã Bắc Sơn' || bacSon.properties.nameEn !== 'Bac Son Commune') {
    throw new Error('Ward 06325 (Xã Bắc Sơn) failed normalization check in wards/20.geojson');
  }

  const provincesCollection = { type: 'FeatureCollection', features: provinceFeatures };
  const countryGeometry = { type: 'MultiPolygon', coordinates: countryPolygons };
  const countryBbox = turf.bbox({ type: 'Feature', properties: {}, geometry: countryGeometry }).map(roundCoord);
  const countryCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          code: 'VN',
          name: 'Việt Nam',
          nameEn: 'Vietnam',
          level: 'country',
          center: [106.0, 16.0],
          hasChildren: true,
          bbox: countryBbox,
        },
        geometry: countryGeometry,
      },
    ],
  };

  const countryBytes = writeJsonStrict(path.join(OUT_DIR, 'country.geojson'), countryCollection, ONE_MB);
  const provBytes = writeJsonStrict(path.join(OUT_DIR, 'provinces.geojson'), provincesCollection, ONE_MB);
  const searchBytes = writeJsonStrict(path.join(OUT_DIR, 'search_index.json'), searchIndex, TWO_MB);
  const mapBytes = writeJsonStrict(path.join(OUT_DIR, 'mapping_63_to_34.json'), mapping63To34, MAPPING_MAX_BYTES);

  console.log('--- SUMMARY ---');
  console.log(`country.geojson: 1 feature, ${(countryBytes / 1024).toFixed(1)} KB (${countryBytes} bytes)`);
  console.log(`provinces.geojson: ${provinceFeatures.length} features (${cityCount} Thành phố + ${tinhCount} Tỉnh | ${cityEnCount} City + ${tinhEnCount} Province), ${(provBytes / 1024).toFixed(1)} KB (${provBytes} bytes)`);
  console.log(`wards/*.geojson: 34 files, ${totalWardsWritten} wards total, size range ${(minWardFileBytes / 1024).toFixed(1)} KB .. ${(maxWardFileBytes / 1024).toFixed(1)} KB`);
  console.log(`search_index.json: ${searchIndex.length} entries, ${(searchBytes / 1024).toFixed(1)} KB (${searchBytes} bytes)`);
  console.log(`mapping_63_to_34.json: ${mapping63To34.length} entries, ${(mapBytes / 1024).toFixed(1)} KB (${mapBytes} bytes)`);
}

main();
