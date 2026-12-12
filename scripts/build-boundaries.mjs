#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as turf from '@turf/turf';

const REPO_ROOT = process.cwd();
const RAW_ROOT = process.env.LAYER1_RAW_DIR || '/home/hplab/nocow/proj_clones/web/data/layer1';
const OUT_DIR = path.join(REPO_ROOT, 'public', 'data', 'boundaries');
const DEMOGRAPHICS_PATH = path.join(REPO_ROOT, 'public', 'data', 'demographics.json');
const ECOMMERCE_PATH = path.join(REPO_ROOT, 'public', 'data', 'ecommerce.json');

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB

// Authoritative 63-province lookup (ISO VN-* -> Raw Pre-2025 Name, Official Vi Name, GSO 2-digit, Post-07/2025 34-province target)
const PROVINCE_63_TABLE = [
  { code: 'VN-01', rawName: 'Lai Chau', nameVi: 'Tỉnh Lai Châu', gsoCode: '12', new34NameVi: 'Tỉnh Lai Châu', aliases: ['Lai Chau', 'LC'] },
  { code: 'VN-02', rawName: 'Lao Cai', nameVi: 'Tỉnh Lào Cai', gsoCode: '10', new34NameVi: 'Tỉnh Lào Cai', aliases: ['Lao Cai', 'Lào Cai mới'] },
  { code: 'VN-03', rawName: 'Ha Giang', nameVi: 'Tỉnh Hà Giang', gsoCode: '02', new34NameVi: 'Tỉnh Tuyên Quang', aliases: ['Ha Giang', 'Tuyên Quang mới'] },
  { code: 'VN-04', rawName: 'Cao Bang', nameVi: 'Tỉnh Cao Bằng', gsoCode: '04', new34NameVi: 'Tỉnh Cao Bằng', aliases: ['Cao Bang', 'CB'] },
  { code: 'VN-05', rawName: 'Son La', nameVi: 'Tỉnh Sơn La', gsoCode: '14', new34NameVi: 'Tỉnh Sơn La', aliases: ['Son La', 'SL'] },
  { code: 'VN-06', rawName: 'Yen Bai', nameVi: 'Tỉnh Yên Bái', gsoCode: '15', new34NameVi: 'Tỉnh Lào Cai', aliases: ['Yen Bai', 'Lào Cai mới'] },
  { code: 'VN-07', rawName: 'Tuyen Quang', nameVi: 'Tỉnh Tuyên Quang', gsoCode: '08', new34NameVi: 'Tỉnh Tuyên Quang', aliases: ['Tuyen Quang', 'Tuyên Quang mới'] },
  { code: 'VN-09', rawName: 'Lang Son', nameVi: 'Tỉnh Lạng Sơn', gsoCode: '20', new34NameVi: 'Tỉnh Lạng Sơn', aliases: ['Lang Son', 'LS'] },
  { code: 'VN-13', rawName: 'Quang Ninh', nameVi: 'Tỉnh Quảng Ninh', gsoCode: '22', new34NameVi: 'Tỉnh Quảng Ninh', aliases: ['Quang Ninh', 'QN', 'Hạ Long', 'Ha Long'] },
  { code: 'VN-14', rawName: 'Hoa Binh', nameVi: 'Tỉnh Hòa Bình', gsoCode: '17', new34NameVi: 'Tỉnh Phú Thọ', aliases: ['Hoa Binh', 'Hoà Bình', 'Phú Thọ mới'] },
  { code: 'VN-18', rawName: 'Ninh Binh', nameVi: 'Tỉnh Ninh Bình', gsoCode: '37', new34NameVi: 'Tỉnh Ninh Bình', aliases: ['Ninh Binh', 'Ninh Bình mới'] },
  { code: 'VN-20', rawName: 'Thai Binh', nameVi: 'Tỉnh Thái Bình', gsoCode: '34', new34NameVi: 'Tỉnh Hưng Yên', aliases: ['Thai Binh', 'Hưng Yên mới'] },
  { code: 'VN-21', rawName: 'Thanh Hoa', nameVi: 'Tỉnh Thanh Hóa', gsoCode: '38', new34NameVi: 'Tỉnh Thanh Hóa', aliases: ['Thanh Hoa', 'Thanh Hoá', 'TH'] },
  { code: 'VN-22', rawName: 'Nghe An', nameVi: 'Tỉnh Nghệ An', gsoCode: '40', new34NameVi: 'Tỉnh Nghệ An', aliases: ['Nghe An', 'Vinh'] },
  { code: 'VN-23', rawName: 'Ha Tinh', nameVi: 'Tỉnh Hà Tĩnh', gsoCode: '42', new34NameVi: 'Tỉnh Hà Tĩnh', aliases: ['Ha Tinh', 'HT'] },
  { code: 'VN-24', rawName: 'Quang Binh', nameVi: 'Tỉnh Quảng Bình', gsoCode: '44', new34NameVi: 'Tỉnh Quảng Trị', aliases: ['Quang Binh', 'Đồng Hới', 'Quảng Trị mới'] },
  { code: 'VN-25', rawName: 'Quang Tri', nameVi: 'Tỉnh Quảng Trị', gsoCode: '45', new34NameVi: 'Tỉnh Quảng Trị', aliases: ['Quang Tri', 'Quảng Trị mới'] },
  { code: 'VN-26', rawName: 'Thua Thien - Hue', nameVi: 'Tỉnh Thừa Thiên Huế', gsoCode: '46', new34NameVi: 'Thành phố Huế', aliases: ['Huế', 'Hue', 'Thành phố Huế', 'TP Huế', 'Thua Thien Hue', 'TT Hue'] },
  { code: 'VN-27', rawName: 'Quang Nam', nameVi: 'Tỉnh Quảng Nam', gsoCode: '49', new34NameVi: 'Thành phố Đà Nẵng', aliases: ['Quang Nam', 'Tam Kỳ', 'Hội An', 'Đà Nẵng mới'] },
  { code: 'VN-28', rawName: 'Kon Tum', nameVi: 'Tỉnh Kon Tum', gsoCode: '62', new34NameVi: 'Tỉnh Quảng Ngãi', aliases: ['Kon Tum', 'Quảng Ngãi mới'] },
  { code: 'VN-29', rawName: 'Quang Ngai', nameVi: 'Tỉnh Quảng Ngãi', gsoCode: '51', new34NameVi: 'Tỉnh Quảng Ngãi', aliases: ['Quang Ngai', 'Quảng Ngãi mới'] },
  { code: 'VN-30', rawName: 'Gia Lai', nameVi: 'Tỉnh Gia Lai', gsoCode: '64', new34NameVi: 'Tỉnh Gia Lai', aliases: ['Gia Lai', 'Pleiku', 'Gia Lai mới'] },
  { code: 'VN-31', rawName: 'Binh Dinh', nameVi: 'Tỉnh Bình Định', gsoCode: '52', new34NameVi: 'Tỉnh Gia Lai', aliases: ['Binh Dinh', 'Quy Nhơn', 'Gia Lai mới'] },
  { code: 'VN-32', rawName: 'Phu Yen', nameVi: 'Tỉnh Phú Yên', gsoCode: '54', new34NameVi: 'Tỉnh Đắk Lắk', aliases: ['Phu Yen', 'Tuy Hòa', 'Đắk Lắk mới'] },
  { code: 'VN-33', rawName: 'Dak Lak', nameVi: 'Tỉnh Đắk Lắk', gsoCode: '66', new34NameVi: 'Tỉnh Đắk Lắk', aliases: ['Dak Lak', 'Buôn Ma Thuột', 'Đắk Lắk mới'] },
  { code: 'VN-34', rawName: 'Khanh Hoa', nameVi: 'Tỉnh Khánh Hòa', gsoCode: '56', new34NameVi: 'Tỉnh Khánh Hòa', aliases: ['Khanh Hoa', 'Khánh Hoà', 'Nha Trang', 'Trường Sa', 'Truong Sa', 'Khánh Hòa mới'] },
  { code: 'VN-35', rawName: 'Lam Dong', nameVi: 'Tỉnh Lâm Đồng', gsoCode: '68', new34NameVi: 'Tỉnh Lâm Đồng', aliases: ['Lam Dong', 'Đà Lạt', 'Da Lat', 'Lâm Đồng mới'] },
  { code: 'VN-36', rawName: 'Ninh Thuan', nameVi: 'Tỉnh Ninh Thuận', gsoCode: '58', new34NameVi: 'Tỉnh Khánh Hòa', aliases: ['Ninh Thuan', 'Phan Rang', 'Khánh Hòa mới'] },
  { code: 'VN-37', rawName: 'Tay Ninh', nameVi: 'Tỉnh Tây Ninh', gsoCode: '72', new34NameVi: 'Tỉnh Tây Ninh', aliases: ['Tay Ninh', 'Tây Ninh mới'] },
  { code: 'VN-39', rawName: 'Dong Nai', nameVi: 'Tỉnh Đồng Nai', gsoCode: '75', new34NameVi: 'Tỉnh Đồng Nai', aliases: ['Dong Nai', 'Biên Hòa', 'Đồng Nai mới'] },
  { code: 'VN-40', rawName: 'Binh Thuan', nameVi: 'Tỉnh Bình Thuận', gsoCode: '60', new34NameVi: 'Tỉnh Lâm Đồng', aliases: ['Binh Thuan', 'Phan Thiết', 'Lâm Đồng mới'] },
  { code: 'VN-41', rawName: 'Long An', nameVi: 'Tỉnh Long An', gsoCode: '80', new34NameVi: 'Tỉnh Tây Ninh', aliases: ['Long An', 'Tân An', 'Tây Ninh mới'] },
  { code: 'VN-43', rawName: 'Ba Ria - Vung Tau', nameVi: 'Tỉnh Bà Rịa - Vũng Tàu', gsoCode: '77', new34NameVi: 'Thành phố Hồ Chí Minh', aliases: ['Ba Ria Vung Tau', 'BR-VT', 'BRVT', 'Vũng Tàu', 'TP. Hồ Chí Minh mới'] },
  { code: 'VN-44', rawName: 'An Giang', nameVi: 'Tỉnh An Giang', gsoCode: '89', new34NameVi: 'Tỉnh An Giang', aliases: ['An Giang', 'Long Xuyên', 'An Giang mới'] },
  { code: 'VN-45', rawName: 'Dong Thap', nameVi: 'Tỉnh Đồng Tháp', gsoCode: '87', new34NameVi: 'Tỉnh Đồng Tháp', aliases: ['Dong Thap', 'Cao Lãnh', 'Đồng Tháp mới'] },
  { code: 'VN-46', rawName: 'Tien Giang', nameVi: 'Tỉnh Tiền Giang', gsoCode: '82', new34NameVi: 'Tỉnh Đồng Tháp', aliases: ['Tien Giang', 'Mỹ Tho', 'Đồng Tháp mới'] },
  { code: 'VN-47', rawName: 'Kien Giang', nameVi: 'Tỉnh Kiên Giang', gsoCode: '91', new34NameVi: 'Tỉnh An Giang', aliases: ['Kien Giang', 'Phú Quốc', 'Rạch Giá', 'An Giang mới'] },
  { code: 'VN-49', rawName: 'Vinh Long', nameVi: 'Tỉnh Vĩnh Long', gsoCode: '86', new34NameVi: 'Tỉnh Vĩnh Long', aliases: ['Vinh Long', 'Vĩnh Long mới'] },
  { code: 'VN-50', rawName: 'Ben Tre', nameVi: 'Tỉnh Bến Tre', gsoCode: '83', new34NameVi: 'Tỉnh Vĩnh Long', aliases: ['Ben Tre', 'Vĩnh Long mới'] },
  { code: 'VN-51', rawName: 'Tra Vinh', nameVi: 'Tỉnh Trà Vinh', gsoCode: '84', new34NameVi: 'Tỉnh Vĩnh Long', aliases: ['Tra Vinh', 'Vĩnh Long mới'] },
  { code: 'VN-52', rawName: 'Soc Trang', nameVi: 'Tỉnh Sóc Trăng', gsoCode: '94', new34NameVi: 'Thành phố Cần Thơ', aliases: ['Soc Trang', 'Cần Thơ mới'] },
  { code: 'VN-53', rawName: 'Bac Kan', nameVi: 'Tỉnh Bắc Kạn', gsoCode: '06', new34NameVi: 'Tỉnh Thái Nguyên', aliases: ['Bac Kan', 'Bắc Cạn', 'Thái Nguyên mới'] },
  { code: 'VN-54', rawName: 'Bac Giang', nameVi: 'Tỉnh Bắc Giang', gsoCode: '24', new34NameVi: 'Tỉnh Bắc Ninh', aliases: ['Bac Giang', 'Bắc Ninh mới'] },
  { code: 'VN-55', rawName: 'Bac Lieu', nameVi: 'Tỉnh Bạc Liêu', gsoCode: '95', new34NameVi: 'Tỉnh Cà Mau', aliases: ['Bac Lieu', 'Cà Mau mới'] },
  { code: 'VN-56', rawName: 'Bac Ninh', nameVi: 'Tỉnh Bắc Ninh', gsoCode: '27', new34NameVi: 'Tỉnh Bắc Ninh', aliases: ['Bac Ninh', 'BN', 'Bắc Ninh mới'] },
  { code: 'VN-57', rawName: 'Binh Duong', nameVi: 'Tỉnh Bình Dương', gsoCode: '74', new34NameVi: 'Thành phố Hồ Chí Minh', aliases: ['Binh Duong', 'Thủ Dầu Một', 'TP. Hồ Chí Minh mới'] },
  { code: 'VN-58', rawName: 'Binh Phuoc', nameVi: 'Tỉnh Bình Phước', gsoCode: '70', new34NameVi: 'Tỉnh Đồng Nai', aliases: ['Binh Phuoc', 'Đồng Xoài', 'Đồng Nai mới'] },
  { code: 'VN-59', rawName: 'Ca Mau', nameVi: 'Tỉnh Cà Mau', gsoCode: '96', new34NameVi: 'Tỉnh Cà Mau', aliases: ['Ca Mau', 'Cà Mau mới'] },
  { code: 'VN-61', rawName: 'Hai Duong', nameVi: 'Tỉnh Hải Dương', gsoCode: '30', new34NameVi: 'Thành phố Hải Phòng', aliases: ['Hai Duong', 'Hải Phòng mới'] },
  { code: 'VN-63', rawName: 'Ha Nam', nameVi: 'Tỉnh Hà Nam', gsoCode: '35', new34NameVi: 'Tỉnh Ninh Bình', aliases: ['Ha Nam', 'Phủ Lý', 'Ninh Bình mới'] },
  { code: 'VN-66', rawName: 'Hung Yen', nameVi: 'Tỉnh Hưng Yên', gsoCode: '33', new34NameVi: 'Tỉnh Hưng Yên', aliases: ['Hung Yen', 'Hưng Yên mới'] },
  { code: 'VN-67', rawName: 'Nam Dinh', nameVi: 'Tỉnh Nam Định', gsoCode: '36', new34NameVi: 'Tỉnh Ninh Bình', aliases: ['Nam Dinh', 'Ninh Bình mới'] },
  { code: 'VN-68', rawName: 'Phu Tho', nameVi: 'Tỉnh Phú Thọ', gsoCode: '25', new34NameVi: 'Tỉnh Phú Thọ', aliases: ['Phu Tho', 'Việt Trì', 'Phú Thọ mới'] },
  { code: 'VN-69', rawName: 'Thai Nguyen', nameVi: 'Tỉnh Thái Nguyên', gsoCode: '19', new34NameVi: 'Tỉnh Thái Nguyên', aliases: ['Thai Nguyen', 'TN', 'Thái Nguyên mới'] },
  { code: 'VN-70', rawName: 'Vinh Phuc', nameVi: 'Tỉnh Vĩnh Phúc', gsoCode: '26', new34NameVi: 'Tỉnh Phú Thọ', aliases: ['Vinh Phuc', 'Vĩnh Yên', 'Phú Thọ mới'] },
  { code: 'VN-71', rawName: 'Dien Bien', nameVi: 'Tỉnh Điện Biên', gsoCode: '11', new34NameVi: 'Tỉnh Điện Biên', aliases: ['Dien Bien', 'Điện Biên Phủ'] },
  { code: 'VN-72', rawName: 'Dak Nong', nameVi: 'Tỉnh Đắk Nông', gsoCode: '67', new34NameVi: 'Tỉnh Lâm Đồng', aliases: ['Dak Nong', 'Gia Nghĩa', 'Lâm Đồng mới'] },
  { code: 'VN-73', rawName: 'Hau Giang', nameVi: 'Tỉnh Hậu Giang', gsoCode: '93', new34NameVi: 'Thành phố Cần Thơ', aliases: ['Hau Giang', 'Vị Thanh', 'Cần Thơ mới'] },
  { code: 'VN-CT', rawName: 'Can Tho city', nameVi: 'Thành phố Cần Thơ', gsoCode: '92', new34NameVi: 'Thành phố Cần Thơ', aliases: ['Can Tho', 'TP Cần Thơ', 'CT', 'Cần Thơ mới'] },
  { code: 'VN-DN', rawName: 'Da Nang city', nameVi: 'Thành phố Đà Nẵng', gsoCode: '48', new34NameVi: 'Thành phố Đà Nẵng', aliases: ['Da Nang', 'TP Đà Nẵng', 'ĐN', 'DN', 'Hoàng Sa', 'Hoang Sa', 'Đà Nẵng mới'] },
  { code: 'VN-HN', rawName: 'Ha Noi city', nameVi: 'Thành phố Hà Nội', gsoCode: '01', new34NameVi: 'Thành phố Hà Nội', aliases: ['Ha Noi', 'Hà Nội', 'TP Hà Nội', 'HN', 'Hanoi'] },
  { code: 'VN-HP', rawName: 'Hai Phong city', nameVi: 'Thành phố Hải Phòng', gsoCode: '31', new34NameVi: 'Thành phố Hải Phòng', aliases: ['Hai Phong', 'TP Hải Phòng', 'HP', 'Hải Phòng mới'] },
  { code: 'VN-SG', rawName: 'Ho Chi Minh city', nameVi: 'Thành phố Hồ Chí Minh', gsoCode: '79', new34NameVi: 'Thành phố Hồ Chí Minh', aliases: ['Ho Chi Minh', 'TP HCM', 'TPHCM', 'HCM', 'Sài Gòn', 'Sai Gon', 'SG', 'TP. Hồ Chí Minh mới'] },
];

const NEW_34_CODE_BY_NAME = {
  'Thành phố Hà Nội': '11',
  'Thành phố Hồ Chí Minh': '12',
  'Thành phố Đà Nẵng': '13',
  'Thành phố Hải Phòng': '14',
  'Thành phố Cần Thơ': '15',
  'Thành phố Huế': '16',
  'Tỉnh An Giang': '17',
  'Tỉnh Bắc Ninh': '18',
  'Tỉnh Cà Mau': '19',
  'Tỉnh Cao Bằng': '20',
  'Tỉnh Đắk Lắk': '21',
  'Tỉnh Điện Biên': '22',
  'Tỉnh Đồng Nai': '23',
  'Tỉnh Đồng Tháp': '24',
  'Tỉnh Gia Lai': '25',
  'Tỉnh Hà Tĩnh': '26',
  'Tỉnh Hưng Yên': '27',
  'Tỉnh Khánh Hòa': '28',
  'Tỉnh Lai Châu': '29',
  'Tỉnh Lâm Đồng': '30',
  'Tỉnh Lạng Sơn': '31',
  'Tỉnh Lào Cai': '32',
  'Tỉnh Nghệ An': '33',
  'Tỉnh Ninh Bình': '34',
  'Tỉnh Phú Thọ': '35',
  'Tỉnh Quảng Ngãi': '36',
  'Tỉnh Quảng Ninh': '37',
  'Tỉnh Quảng Trị': '38',
  'Tỉnh Sơn La': '39',
  'Tỉnh Tây Ninh': '40',
  'Tỉnh Thái Nguyên': '41',
  'Tỉnh Thanh Hóa': '42',
  'Tỉnh Tuyên Quang': '43',
  'Tỉnh Vĩnh Long': '44',
};

const PARENT_PROVINCE_ISO_BY_GSO = {
  '01': 'VN-HN',
  '48': 'VN-DN',
  '79': 'VN-SG',
};

const WARDS_WITH_CHILDREN = new Set(['005', '006', '760', '778']);
const PROVINCES_WITH_CHILDREN = new Set(['VN-HN', 'VN-DN', 'VN-SG']);

function roundCoord(val) {
  return Math.round(val * 1e5) / 1e5;
}

function roundCoordsRecursive(coords) {
  if (typeof coords[0] === 'number') {
    return [roundCoord(coords[0]), roundCoord(coords[1])];
  }
  return coords.map(roundCoordsRecursive);
}

function normalizeForMatch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function stripAdminPrefix(name) {
  return String(name || '')
    .replace(/^(Thành phố|Tỉnh|Quận|Huyện|Thị xã|Phường|Xã|Thị trấn)\s+/i, '')
    .trim();
}

function normalizeGeoPolygons(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates;
  return [];
}

function simplifyFeatureGeometry(feature, tolerance) {
  const originalPolys = normalizeGeoPolygons(feature.geometry);
  if (originalPolys.length === 0) {
    throw new Error(`Unsupported geometry type: ${feature.geometry?.type}`);
  }

  let simplified;
  try {
    simplified = turf.simplify(feature, { tolerance, highQuality: true, mutate: false });
  } catch {
    simplified = feature;
  }

  let polys = normalizeGeoPolygons(simplified.geometry).filter(
    (poly) => Array.isArray(poly) && poly.length > 0 && Array.isArray(poly[0]) && poly[0].length >= 4
  );

  // Safeguard: never drop tiny island features (e.g. Hoang Sa, Truong Sa, Con Dao)
  if (polys.length === 0) {
    polys = originalPolys.filter(
      (poly) => Array.isArray(poly) && poly.length > 0 && Array.isArray(poly[0]) && poly[0].length >= 4
    );
  }

  const roundedPolys = polys.map((poly) =>
    poly
      .filter((ring) => Array.isArray(ring) && ring.length >= 4)
      .map((ring) => roundCoordsRecursive(ring))
  ).filter((poly) => poly.length > 0);

  if (roundedPolys.length === 1) {
    return {
      type: 'Polygon',
      coordinates: roundedPolys[0],
    };
  }
  return {
    type: 'MultiPolygon',
    coordinates: roundedPolys,
  };
}

function computeCenterAndBbox(geometry) {
  const feat = { type: 'Feature', properties: {}, geometry };
  const bbox = turf.bbox(feat).map(roundCoord);

  // Pick largest polygon by area so distant islands (Hoang Sa, Truong Sa, Con Dao, Phu Quoc)
  // never pull the focus center out into the open sea.
  let targetFeat = feat;
  if (geometry.type === 'MultiPolygon' && geometry.coordinates.length > 1) {
    let bestPoly = geometry.coordinates[0];
    let bestArea = -1;
    for (const poly of geometry.coordinates) {
      const polyFeat = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: poly } };
      const area = turf.area(polyFeat);
      if (area > bestArea) {
        bestArea = area;
        bestPoly = poly;
      }
    }
    targetFeat = { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: bestPoly } };
  }

  let centerPt = turf.centerOfMass(targetFeat);
  if (!turf.booleanPointInPolygon(centerPt, targetFeat)) {
    centerPt = turf.pointOnFeature(targetFeat);
  }
  const center = [
    roundCoord(centerPt.geometry.coordinates[0]),
    roundCoord(centerPt.geometry.coordinates[1]),
  ];
  return { center, bbox };
}

function writeJsonAndCheckSize(filePath, data) {
  const serialized = JSON.stringify(data);
  const bytes = Buffer.byteLength(serialized, 'utf8');
  if (bytes >= MAX_FILE_BYTES) {
    throw new Error(`Output ${filePath} exceeds 2 MB limit (${bytes} bytes)`);
  }
  fs.writeFileSync(filePath, serialized, 'utf8');
  return bytes;
}

function findDirBySubstring(parentDir, sub) {
  const entries = fs.readdirSync(parentDir);
  const found = entries.find((e) => e.includes(sub));
  if (!found) throw new Error(`Directory matching "${sub}" not found in ${parentDir}`);
  return path.join(parentDir, found);
}

function main() {
  if (!fs.existsSync(RAW_ROOT)) {
    throw new Error(`Raw data directory not found: ${RAW_ROOT}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const demoData = JSON.parse(fs.readFileSync(DEMOGRAPHICS_PATH, 'utf8'));
  const ecomData = JSON.parse(fs.readFileSync(ECOMMERCE_PATH, 'utf8'));
  const expectedDemoCodes = new Set(demoData.map((d) => d.code));
  const expectedEcomCodes = new Set(ecomData.map((e) => e.code));

  const freeGisDir = path.join(RAW_ROOT, 'Free-GIS-Data');
  const pre2025Dir = findDirBySubstring(freeGisDir, 'Pre-2025');
  const post2025Dir = findDirBySubstring(freeGisDir, 'Post-2025');
  const thuDucDir = findDirBySubstring(freeGisDir, 'Thu Duc');

  const preGeo = JSON.parse(
    fs.readFileSync(path.join(pre2025Dir, 'Provinces_included_Paracel_SpratlyIslands.geojson'), 'utf8')
  );
  const postGeo = JSON.parse(fs.readFileSync(path.join(post2025Dir, 'Provinces.geojson'), 'utf8'));

  // Build SapNhap lookup from Post-2025 GeoJSON for extra aliases
  const postSapNhapMap = new Map();
  for (const f of postGeo.features) {
    const { TinhThanh, SapNhap } = f.properties || {};
    if (TinhThanh && SapNhap) {
      postSapNhapMap.set(normalizeForMatch(TinhThanh), SapNhap);
    }
  }

  // Group Pre-2025 features by rawName (merging Hoang Sa -> Da Nang city, Truong Sa -> Khanh Hoa)
  const mainlandByRawName = new Map();
  const islandPolygonsByRawName = new Map();

  for (const feature of preGeo.features) {
    const rawName = feature.properties?.Name;
    const note = feature.properties?.Note;
    if (!rawName) continue;

    if (note && (note.includes('Hoang Sa') || note.includes('Truong Sa'))) {
      const existing = islandPolygonsByRawName.get(rawName) || [];
      existing.push(feature);
      islandPolygonsByRawName.set(rawName, existing);
    } else {
      mainlandByRawName.set(rawName, feature);
    }
  }

  // 1. Build provinces.geojson (63 features) and country.geojson (1 combined MultiPolygon)
  const provinceFeatures = [];
  const countryPolygons = [];
  const mapping63To34 = [];

  for (const entry of PROVINCE_63_TABLE) {
    const mainlandFeat = mainlandByRawName.get(entry.rawName);
    if (!mainlandFeat) {
      throw new Error(`Mainland feature missing in Pre-2025 GeoJSON for ${entry.rawName}`);
    }

    const simplifiedMainlandGeom = simplifyFeatureGeometry(mainlandFeat, 0.0045);
    const { center: mainlandCenter, bbox: mainlandBbox } = computeCenterAndBbox(simplifiedMainlandGeom);

    const combinedPolys = [...normalizeGeoPolygons(simplifiedMainlandGeom)];
    const islandFeatures = islandPolygonsByRawName.get(entry.rawName) || [];
    for (const islandFeat of islandFeatures) {
      // Preserve island geometry fidelity with finer tolerance
      const simplifiedIslandGeom = simplifyFeatureGeometry(islandFeat, 0.001);
      combinedPolys.push(...normalizeGeoPolygons(simplifiedIslandGeom));
    }

    for (const poly of combinedPolys) {
      countryPolygons.push(poly);
    }

    const provinceGeometry =
      combinedPolys.length === 1
        ? { type: 'Polygon', coordinates: combinedPolys[0] }
        : { type: 'MultiPolygon', coordinates: combinedPolys };

    const fullBbox =
      islandFeatures.length > 0
        ? mainlandBbox
        : turf.bbox({ type: 'Feature', properties: {}, geometry: provinceGeometry }).map(roundCoord);

    provinceFeatures.push({
      type: 'Feature',
      properties: {
        code: entry.code,
        name: entry.nameVi,
        level: 'province',
        parentCode: 'VN',
        center: mainlandCenter,
        hasChildren: PROVINCES_WITH_CHILDREN.has(entry.code),
        bbox: fullBbox,
      },
      geometry: provinceGeometry,
    });

    const new34Code = NEW_34_CODE_BY_NAME[entry.new34NameVi] || entry.gsoCode;
    const sapNhapRaw = postSapNhapMap.get(normalizeForMatch(stripAdminPrefix(entry.new34NameVi)));
    const extraAliases = new Set([
      ...entry.aliases,
      stripAdminPrefix(entry.nameVi),
      entry.new34NameVi,
      stripAdminPrefix(entry.new34NameVi),
    ]);
    if (sapNhapRaw) {
      for (const part of sapNhapRaw.split(',')) {
        const trimmed = part.trim();
        if (trimmed) extraAliases.add(trimmed);
      }
    }

    mapping63To34.push({
      code: entry.code,
      nameVi: entry.nameVi,
      gsoCode: entry.gsoCode,
      new34Code,
      new34NameVi: entry.new34NameVi,
      aliases: Array.from(extraAliases),
    });
  }

  const provincesCollection = {
    type: 'FeatureCollection',
    features: provinceFeatures,
  };

  const countryGeometry = {
    type: 'MultiPolygon',
    coordinates: countryPolygons,
  };
  const countryBbox = turf.bbox({ type: 'Feature', properties: {}, geometry: countryGeometry }).map(roundCoord);
  const countryCollection = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {
          code: 'VN',
          name: 'Việt Nam',
          level: 'country',
          center: [106.5, 16.0],
          hasChildren: true,
          bbox: countryBbox,
        },
        geometry: countryGeometry,
      },
    ],
  };

  // 2. Parse v2.0.0 CSV crosswalk for 29 districts and 20 wards
  const csvStr = execFileSync(
    'git',
    [
      '-C',
      path.join(RAW_ROOT, 'vietnamese-provinces-database'),
      'show',
      'v2.0.0:dataset-generation-scripts/resources/vn_provinces_ds__15_04_2023.csv',
    ],
    { encoding: 'utf8', maxBuffer: 50 * 1024 * 1024 }
  );

  const expectedDistrictCodes = [...expectedDemoCodes].filter((c) => /^\d{3}$/.test(c));
  const expectedWardCodes = [...expectedDemoCodes].filter((c) => /^\d{5}$/.test(c));

  const districtMetaByCode = new Map();
  const wardMetaByCode = new Map();

  for (const line of csvStr.split('\n').slice(1)) {
    if (!line.trim()) continue;
    const [provName, provCode, distName, distCode, wardName, wardCode] = line.split(',');
    if (expectedDistrictCodes.includes(distCode) && !districtMetaByCode.has(distCode)) {
      districtMetaByCode.set(distCode, {
        code: distCode,
        name: distName.trim(),
        parentCode: PARENT_PROVINCE_ISO_BY_GSO[provCode],
        provName: provName.trim(),
      });
    }
    if (expectedWardCodes.includes(wardCode) && !wardMetaByCode.has(wardCode)) {
      wardMetaByCode.set(wardCode, {
        code: wardCode,
        name: wardName.trim(),
        parentCode: distCode,
        distName: distName.trim(),
        provName: provName.trim(),
      });
    }
  }

  if (districtMetaByCode.size !== 29) {
    throw new Error(`Expected 29 district metadata entries from v2.0.0 CSV, got ${districtMetaByCode.size}`);
  }
  if (wardMetaByCode.size !== 20) {
    throw new Error(`Expected 20 ward metadata entries from v2.0.0 CSV, got ${wardMetaByCode.size}`);
  }

  // 3. Build districts.geojson (28 from GADM2 + 769 from ThuDucCity_boundary.json)
  const gadm2 = JSON.parse(
    execFileSync('unzip', ['-p', path.join(RAW_ROOT, 'gadm', 'gadm41_VNM_2.json.zip')], {
      encoding: 'utf8',
      maxBuffer: 100 * 1024 * 1024,
    })
  );
  const thuDucGeo = JSON.parse(fs.readFileSync(path.join(thuDucDir, 'ThuDucCity_boundary.json'), 'utf8'));

  const gadm2Lookup = new Map();
  for (const feat of gadm2.features) {
    const pKey = normalizeForMatch(feat.properties?.NAME_1);
    const dKey = normalizeForMatch(feat.properties?.NAME_2);
    gadm2Lookup.set(`${pKey}::${dKey}`, feat);
  }

  const districtFeatures = [];
  for (const code of expectedDistrictCodes) {
    const meta = districtMetaByCode.get(code);
    let rawFeat;
    if (code === '769') {
      rawFeat = thuDucGeo.features?.[0] ?? thuDucGeo;
    } else {
      const pKey = normalizeForMatch(stripAdminPrefix(meta.provName));
      const dKeyWithPrefix = normalizeForMatch(meta.name);
      const dKeyStripped = normalizeForMatch(stripAdminPrefix(meta.name));
      rawFeat = gadm2Lookup.get(`${pKey}::${dKeyWithPrefix}`) ?? gadm2Lookup.get(`${pKey}::${dKeyStripped}`);
    }

    if (!rawFeat) {
      throw new Error(`District geometry not found in GADM2 for ${code} (${meta.name}, ${meta.provName})`);
    }

    const simplifiedGeom = simplifyFeatureGeometry(rawFeat, 0.0003);
    const { center, bbox } = computeCenterAndBbox(simplifiedGeom);

    districtFeatures.push({
      type: 'Feature',
      properties: {
        code: meta.code,
        name: meta.name,
        level: 'district',
        parentCode: meta.parentCode,
        center,
        hasChildren: WARDS_WITH_CHILDREN.has(meta.code),
        bbox,
      },
      geometry: simplifiedGeom,
    });
  }

  const districtsCollection = {
    type: 'FeatureCollection',
    features: districtFeatures,
  };

  // 4. Build wards.geojson (20 from GADM3)
  const gadm3 = JSON.parse(
    execFileSync('unzip', ['-p', path.join(RAW_ROOT, 'gadm', 'gadm41_VNM_3.json.zip')], {
      encoding: 'utf8',
      maxBuffer: 200 * 1024 * 1024,
    })
  );

  const gadm3Lookup = new Map();
  for (const feat of gadm3.features) {
    const dKey = normalizeForMatch(feat.properties?.NAME_2);
    const wKey = normalizeForMatch(feat.properties?.NAME_3);
    gadm3Lookup.set(`${dKey}::${wKey}`, feat);
  }

  const wardFeatures = [];
  for (const code of expectedWardCodes) {
    const meta = wardMetaByCode.get(code);
    const dKeyWithPrefix = normalizeForMatch(meta.distName);
    const dKeyStripped = normalizeForMatch(stripAdminPrefix(meta.distName));
    const wKeyStripped = normalizeForMatch(stripAdminPrefix(meta.name));
    const wKeyWithPrefix = normalizeForMatch(meta.name);

    const rawFeat =
      gadm3Lookup.get(`${dKeyWithPrefix}::${wKeyStripped}`) ??
      gadm3Lookup.get(`${dKeyStripped}::${wKeyStripped}`) ??
      gadm3Lookup.get(`${dKeyWithPrefix}::${wKeyWithPrefix}`) ??
      gadm3Lookup.get(`${dKeyStripped}::${wKeyWithPrefix}`);

    if (!rawFeat) {
      throw new Error(`Ward geometry not found in GADM3 for ${code} (${meta.name}, ${meta.distName})`);
    }

    const simplifiedGeom = simplifyFeatureGeometry(rawFeat, 0.0001);
    const { center, bbox } = computeCenterAndBbox(simplifiedGeom);

    wardFeatures.push({
      type: 'Feature',
      properties: {
        code: meta.code,
        name: meta.name,
        level: 'ward',
        parentCode: meta.parentCode,
        center,
        hasChildren: false,
        bbox,
      },
      geometry: simplifiedGeom,
    });
  }

  const wardsCollection = {
    type: 'FeatureCollection',
    features: wardFeatures,
  };

  // 5. Parity verification across all 113 codes before writing
  const generatedCodes = new Set([
    ...countryCollection.features.map((f) => f.properties.code),
    ...provincesCollection.features.map((f) => f.properties.code),
    ...districtsCollection.features.map((f) => f.properties.code),
    ...wardsCollection.features.map((f) => f.properties.code),
  ]);

  if (generatedCodes.size !== 113) {
    throw new Error(`Expected 113 unique boundary codes, got ${generatedCodes.size}`);
  }
  for (const code of expectedDemoCodes) {
    if (!generatedCodes.has(code)) {
      throw new Error(`Missing code from demographics.json: ${code}`);
    }
  }
  for (const code of expectedEcomCodes) {
    if (!generatedCodes.has(code)) {
      throw new Error(`Missing code from ecommerce.json: ${code}`);
    }
  }

  // 6. Write outputs and report sizes
  const outputs = [
    ['country.geojson', countryCollection, countryCollection.features.length],
    ['provinces.geojson', provincesCollection, provincesCollection.features.length],
    ['districts.geojson', districtsCollection, districtsCollection.features.length],
    ['wards.geojson', wardsCollection, wardsCollection.features.length],
    ['mapping_63_to_34.json', mapping63To34, mapping63To34.length],
  ];

  for (const [filename, payload, count] of outputs) {
    const outPath = path.join(OUT_DIR, filename);
    const bytes = writeJsonAndCheckSize(outPath, payload);
    console.log(`${filename}: ${count} entries, ${(bytes / 1024).toFixed(1)} KB (${bytes} bytes)`);
  }

  console.log(`Verified 113/113 code parity against demographics.json & ecommerce.json.`);
}

main();
