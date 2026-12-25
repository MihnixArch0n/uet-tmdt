#!/usr/bin/env node
/**
 * Build Layer 6 official Huế companies dataset for AtlasIQ.
 *
 * Reads all raw shard files from:
 *   /home/hplab/nocow/proj_clones/web/data/layer6/raw/shard_*.json
 *
 * Produces:
 *   /home/hplab/nocow/proj_clones/web/data/layer6/geocode_cache.json
 *   /home/hplab/nocow/proj_clones/web/data/layer6/companies_hue_raw_merged.json
 *   /home/hplab/nocow/proj_clones/web/data/layer6/companies_hue_official.geojson
 *   /home/hplab/nocow/proj_clones/web/data/layer6/rejected_records.json
 *   /home/hplab/nocow/proj_clones/web/data/layer6/DATA_SOURCES.md
 *   /home/hplab/code/uet-tmdt/public/data/companies.geojson
 *   /home/hplab/code/uet-tmdt/public/data/search_index.json
 *
 * Usage:
 *   node scripts/build-layer6-companies.mjs [options]
 *     --dry-run         Validate and report stats without writing output files
 *     --offline         Skip network geocoding (use cache + Tier 3 + Tier 4 only)
 *     --check-anchors   Verify KCN/KKT/CCN anchors and legacy ward codes vs wards.geojson
 *     --skip-wemap      Skip WeMap v2 API calls
 *     --skip-nominatim  Skip Nominatim API calls
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as turf from '@turf/turf';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..');

const LAYER6_DIR = '/home/hplab/nocow/proj_clones/web/data/layer6';
const RAW_DIR = path.join(LAYER6_DIR, 'raw');
const CACHE_PATH = path.join(LAYER6_DIR, 'geocode_cache.json');
const MERGED_PATH = path.join(LAYER6_DIR, 'companies_hue_raw_merged.json');
const OFFICIAL_GEOJSON_PATH = path.join(LAYER6_DIR, 'companies_hue_official.geojson');
const REJECTED_PATH = path.join(LAYER6_DIR, 'rejected_records.json');
const DATA_SOURCES_PATH = path.join(LAYER6_DIR, 'DATA_SOURCES.md');

const PUBLIC_DATA_DIR = path.join(REPO_ROOT, 'public', 'data');
const PROVINCE_PATH = path.join(PUBLIC_DATA_DIR, 'province.geojson');
const WARDS_PATH = path.join(PUBLIC_DATA_DIR, 'wards.geojson');
const COMPANIES_OUT_PATH = path.join(PUBLIC_DATA_DIR, 'companies.geojson');
const SEARCH_INDEX_PATH = path.join(PUBLIC_DATA_DIR, 'search_index.json');

const PROVINCE_CODE = '46';
const HUE_BBOX = {
  minLon: 107.03286,
  minLat: 15.99615,
  maxLon: 108.19216,
  maxLat: 16.74393,
};

const VALID_INDUSTRIES = new Set([
  'manufacturing',
  'trade_retail',
  'logistics_port',
  'tourism_hospitality',
  'tech_services',
  'construction_real_estate',
  'agriculture_fishery',
]);

const VALID_EMPLOYEE_BANDS = new Set(['micro', 'small', 'medium', 'large']);
const PRECISION_PRIORITY = {
  exact: 0,
  street: 1,
  industrial_zone: 2,
  ward: 3,
};

const TAX_CODE_RE = /^\d{10}(-\d{3})?$/;
const GOLDEN_ANGLE = 2.399963229728653; // radians (~137.508 deg)
const NOMINATIM_UA = 'AtlasIQ-Hue-MarketResearch/1.0';
const WEMAP_CONCURRENCY = 3;
const REQUEST_TIMEOUT_MS = 12000;

// ── CLI flags ───────────────────────────────────────────────────────────────
const rawArgs = process.argv.slice(2);
const args = new Set(rawArgs);
const DRY_RUN = args.has('--dry-run');
const OFFLINE = args.has('--offline');
const CHECK_ANCHORS = args.has('--check-anchors');
const SKIP_WEMAP = args.has('--skip-wemap') || OFFLINE;
const SKIP_NOMINATIM = args.has('--skip-nominatim') || OFFLINE;
const KEEP_ALL = args.has('--all');
const targetArg = rawArgs.find((a) => a.startsWith('--target='));
const TARGET_COUNT = KEEP_ALL ? Infinity : targetArg ? Number.parseInt(targetArg.split('=')[1], 10) || 500 : 500;
const TIER1_SHARDS = new Set(['shard_industrial.json', 'shard_services.json']);

const TAX_CODE_ADDRESS_FIXES = new Map([
  // Fix mojibake (\uFFFD) from raw registry scrape for MB Bank Huế without modifying raw shards
  ['0100283873-019', 'Số 11 Lý Thường Kiệt, Phường Thuận Hóa, Thành phố Huế'],
  // Authoritative HQ address for CTCP May Nhật Hà (3300369308-001 branch is at CCN Tứ Hạ)
  ['3300369308', 'Số 2, đường số 5, Cụm Công nghiệp An Hòa, Phường Hương An, Thành phố Huế'],
]);

// ── Verified Industrial Zone / Economic Zone / Cluster Anchors ──────────────
// Coordinates verified via OpenStreetMap/Nominatim & official sources inside
// Thành phố Huế post-2025 ward polygons (checked with --check-anchors).
const INDUSTRIAL_ANCHORS = [
  {
    id: 'kcn_phu_bai',
    label: 'KCN Phú Bài',
    aliases: ['kcn phu bai', 'khu cong nghiep phu bai', 'phu bai industrial park', 'phu bai ip', 'kcn phubai'],
    coordinates: [107.69451, 16.38755],
    wardCode: '19960',
    radiusMinM: 30,
    radiusMaxM: 95,
    source: 'OSM Nominatim (industrial: Khu công nghiệp Phú Bài)',
  },
  {
    id: 'kcn_phong_dien_khu_b',
    label: 'KCN Phong Điền - Khu B',
    aliases: ['khu b khu cong nghiep phong dien', 'khu b kcn phong dien', 'kcn phong dien khu b'],
    coordinates: [107.3755, 16.605],
    wardCode: '19831',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'Verified Khu B zone inside 19831 Phường Phong Dinh',
  },
  {
    id: 'kcn_phong_dien',
    label: 'KCN Phong Điền',
    aliases: ['kcn phong dien', 'khu cong nghiep phong dien', 'phong dien viglacera', 'phong dien industrial park', 'kcn viglacera phong dien'],
    coordinates: [107.38146, 16.58939],
    wardCode: '19819',
    radiusMinM: 30,
    radiusMaxM: 95,
    source: 'OSM Nominatim (industrial: Khu công nghiệp Phong Điền)',
  },
  {
    id: 'kcn_phu_da',
    label: 'KCN Phú Đa',
    aliases: ['kcn phu da', 'khu cong nghiep phu da', 'phu da industrial park'],
    coordinates: [107.74236, 16.46499],
    wardCode: '19942',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'OSM Nominatim (Phú Đa / Xã Phú Vang)',
  },
  {
    id: 'kcn_huong_so',
    label: 'KCN Hương Sơ',
    aliases: ['kcn huong so', 'khu cong nghiep huong so', 'ccn huong so', 'cum cong nghiep huong so'],
    coordinates: [107.56768, 16.49613],
    wardCode: '19804',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'OSM Nominatim (TDP Hương Sơ / Phường Hương An)',
  },
  {
    id: 'tieu_kcn_da_le',
    label: 'Tiểu KCN Làng nghề Dạ Lê',
    aliases: ['tieu kcn lang nghe da le', 'kcn lang nghe da le', 'kcn da le', 'lang nghe da le'],
    coordinates: [107.62672, 16.40895],
    wardCode: '19969',
    radiusMinM: 25,
    radiusMaxM: 80,
    source: 'OSM Nominatim (Dạ Lê, TDP Thủy Phương 6 / Phường Thanh Thuỷ)',
  },
  {
    id: 'kcn_tu_ha',
    label: 'KCN Tứ Hạ',
    aliases: ['kcn tu ha', 'khu cong nghiep tu ha', 'tu ha industrial park'],
    coordinates: [107.48391, 16.51806],
    wardCode: '19996',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'OSM Nominatim (QL1 bypass Tứ Hạ, Phường Hương Trà)',
  },
  {
    id: 'ccn_tu_ha',
    label: 'CCN Tứ Hạ',
    aliases: ['ccn tu ha', 'cum cong nghiep tu ha'],
    coordinates: [107.47754, 16.52304],
    wardCode: '19996',
    radiusMinM: 25,
    radiusMaxM: 80,
    source: 'OSM Nominatim (suburb: Tứ Hạ, Phường Hương Trà)',
  },
  {
    id: 'cang_chan_may',
    label: 'Cảng Chân Mây',
    aliases: ['cang chan may', 'chan may port', 'ben cang chan may'],
    coordinates: [108.02493, 16.32409],
    wardCode: '20137',
    radiusMinM: 25,
    radiusMaxM: 75,
    source: 'OSM Nominatim (industrial: Cảng Chân Mây)',
  },
  {
    id: 'kcn_chan_may',
    label: 'KCN & KPTQ Sài Gòn - Chân Mây',
    aliases: [
      'kcn kptq sai gon chan may',
      'kcn kptq sai gon - chan may',
      'kptq sai gon - chan may',
      'kptq sai gon chan may',
      'kcn chan may',
      'khu cong nghiep chan may',
      'khu phi thue quan chan may',
      'khu cong nghiep va phi thue quan sai gon chan may',
    ],
    coordinates: [108.0195, 16.308],
    wardCode: '20137',
    radiusMinM: 30,
    radiusMaxM: 95,
    source: 'Verified anchor inside 20137 Xã Chân Mây - Lăng Cô',
  },
  {
    id: 'kkt_chan_may_lang_co',
    label: 'KKT Chân Mây - Lăng Cô',
    aliases: [
      'kkt chan may - lang co',
      'kkt chan may lang co',
      'kkt chan may',
      'khu kinh te chan may - lang co',
      'khu kinh te chan may lang co',
      'khu kinh te chan may',
      'chan may lang co economic zone',
    ],
    coordinates: [108.01039, 16.24713],
    wardCode: '20137',
    radiusMinM: 30,
    radiusMaxM: 95,
    source: 'Published center of KKT Chân Mây - Lăng Cô (16.24713N, 108.01039E)',
  },
  {
    id: 'kcn_la_son',
    label: 'KCN La Sơn',
    aliases: ['kcn la son', 'khu cong nghiep la son', 'la son industrial park'],
    coordinates: [107.73876, 16.34768],
    wardCode: '20131',
    radiusMinM: 25,
    radiusMaxM: 90,
    source: 'OSM Nominatim (Lộc Sơn / Xã Hưng Lộc)',
  },
  {
    id: 'kcn_quang_vinh',
    label: 'KCN Quảng Vinh',
    aliases: ['kcn quang vinh', 'khu cong nghiep quang vinh', 'quang vinh industrial park'],
    coordinates: [107.49812, 16.56226],
    wardCode: '19885',
    radiusMinM: 25,
    radiusMaxM: 90,
    source: 'OSM Nominatim (Quảng Vinh / Xã Đan Điền)',
  },
  {
    id: 'ccn_an_hoa',
    label: 'CCN An Hòa',
    aliases: ['ccn an hoa', 'cum cong nghiep an hoa', 'an hoa industrial cluster'],
    coordinates: [107.55278, 16.47869],
    wardCode: '19804',
    radiusMinM: 25,
    radiusMaxM: 80,
    source: 'OSM Nominatim (An Hòa / Phường Hương An)',
  },
  {
    id: 'ccn_thuy_phuong',
    label: 'CCN Thủy Phương',
    aliases: ['ccn thuy phuong', 'cum cong nghiep thuy phuong', 'thuy phuong industrial cluster', 'ccn thuy phuong 2'],
    coordinates: [107.63572, 16.43082],
    wardCode: '19969',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'OSM Nominatim (quarter: Thủy Phương, Phường Thanh Thuỷ)',
  },
  {
    id: 'go_big_c_hue',
    label: 'TTTM Big C / GO! Huế',
    aliases: ['trung tam thuong mai big c', 'tttm big c', 'big c hue', 'go! hue', 'sieu thi big c'],
    coordinates: [107.59948, 16.46037],
    wardCode: '19789',
    radiusMinM: 15,
    radiusMaxM: 55,
    source: 'Published GO! Huế (174-181 Bà Triệu, Phường Thuận Hoá)',
  },
  {
    id: 'kdt_an_cuu_city',
    label: 'KĐT An Cựu City',
    aliases: ['khu do thi an cuu city', 'kdt an cuu city', 'an cuu city'],
    coordinates: [107.6062, 16.4472],
    wardCode: '19815',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'Verified An Cựu City inside 19815 Phường An Cựu',
  },
  {
    id: 'kdt_phu_my_an',
    label: 'KĐT mới Phú Mỹ An',
    aliases: ['khu do thi moi phu my an', 'kdt moi phu my an', 'kdt phu my an', 'phu my an'],
    coordinates: [107.628, 16.494],
    wardCode: '19930',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'Verified inside 19930 Phường Mỹ Thượng',
  },
  {
    id: 'kdt_dong_nam_thuy_an_ancuu',
    label: 'KĐT Đông Nam Thủy An (An Cựu)',
    aliases: ['khu do thi dong nam thuy an', 'kdt dong nam thuy an', 'tdc dong nam thuy an', 'dong nam thuy an'],
    coordinates: [107.61473, 16.45021],
    wardCode: '19815',
    radiusMinM: 25,
    radiusMaxM: 80,
    source: 'OSM Nominatim (Đông Nam Thủy An Đường Số 5, Phường An Cựu)',
  },
  {
    id: 'kdt_dong_nam_thuy_an_thanhthuy',
    label: 'KĐT Đông Nam Thủy An (Thanh Thuỷ)',
    aliases: ['khu do thi dong nam thuy an', 'kdt dong nam thuy an', 'tdc dong nam thuy an', 'dong nam thuy an'],
    coordinates: [107.6152, 16.4418],
    wardCode: '19969',
    radiusMinM: 25,
    radiusMaxM: 80,
    source: 'Verified south portion inside 19969 Phường Thanh Thuỷ',
  },
  {
    id: 'kqh_vy_da_7',
    label: 'KQH Vỹ Dạ 7',
    aliases: ['kqh vy da 7', 'khu quy hoach vy da 7'],
    coordinates: [107.6075, 16.4765],
    wardCode: '19777',
    radiusMinM: 20,
    radiusMaxM: 70,
    source: 'Verified inside 19777 Phường Vỹ Dạ',
  },
  {
    id: 'kdt_an_van_duong_vyda',
    label: 'KĐT mới An Vân Dương (Vỹ Dạ)',
    aliases: ['kdt moi an van duong', 'khu do thi moi an van duong', 'an van duong'],
    coordinates: [107.615, 16.4745],
    wardCode: '19777',
    radiusMinM: 25,
    radiusMaxM: 85,
    source: 'Verified inside 19777 Phường Vỹ Dạ',
  },
];

// ── Complete Legacy-to-2025 Huế Ward Mapping (NQ 1314/2024 & NQ 1675/2025) ─
// Keys are normalized (unaccented lowercase, collapsed spaces).
// Checked with district-disambiguated rules first, then exact ward/commune phrases.
const DISAMBIGUATED_RULES = [
  // "Phú Xuân": old xã in H. Phú Vang -> Xã Phú Hồ (19918), vs phường/quận Phú Xuân -> 19753
  {
    test: (norm) =>
      /\bphu xuan\b/.test(norm) &&
      (/\bphu vang\b/.test(norm) || /\bxa phu xuan\b/.test(norm) || /\bphu ho\b/.test(norm)) &&
      !/\bphuong phu xuan\b/.test(norm) &&
      !/\bquan phu xuan\b/.test(norm),
    wardCode: '19918',
    label: 'Xã Phú Xuân (Phú Vang cũ)',
  },
  // "Phú Vinh": old xã in H. A Lưới -> Xã A Lưới 3 (20071), vs xã Phú Vinh (2025 Phú Vang) -> 19945
  {
    test: (norm) => /\bphu vinh\b/.test(norm) && /\ba luoi\b/.test(norm),
    wardCode: '20071',
    label: 'Xã Phú Vinh (A Lưới cũ)',
  },
  // "Phú Thuận": old xã in H. Phú Vang -> Phường Thuận An (19900)
  {
    test: (norm) => /\bphu thuan\b/.test(norm),
    wardCode: '19900',
    label: 'Xã Phú Thuận (Phú Vang cũ)',
  },
  // "Thuận Hóa" (district name vs new ward name — check if inner old ward is already named first!)
  // Handled by placing all specific constituent ward names BEFORE generic district fallbacks.
];

// Specific pre-2025 & 2025 ward/commune names -> exact 5-digit GSO code in wards.geojson
const LEGACY_WARD_MAP = [
  // ── 19753 Phường Phú Xuân (NQ 1675: Gia Hội, Phú Hậu, Tây Lộc, Thuận Lộc, Thuận Hòa, Đông Ba + earlier Phú Cát, Phú Hiệp, Phú Bình, Phú Hòa, Thuận Thành)
  ['phuong phu xuan', '19753'],
  ['gia hoi', '19753'],
  ['phu hau', '19753'],
  ['tay loc', '19753'],
  ['thuan loc', '19753'],
  ['thuan hoa cu', '19753'],
  ['phuong thuan hoa', '19789'], // post-2025 Phường Thuận Hóa (handled carefully below!)
  ['dong ba', '19753'],
  ['phu cat', '19753'],
  ['phu hiep', '19753'],
  ['phu binh', '19753'],
  ['phu hoa', '19753'],
  ['thuan thanh', '19753'],

  // ── 19774 Phường Kim Long (Long Hồ, Hương Long, Kim Long)
  ['kim long', '19774'],
  ['huong long', '19774'],
  ['long ho', '19774'],

  // ── 19777 Phường Vỹ Dạ (Thủy Vân, Xuân Phú, Vỹ Dạ)
  ['vy da', '19777'],
  ['vi da', '19777'],
  ['xuan phu', '19777'],
  ['thuy van', '19777'],

  // ── 19789 Phường Thuận Hoá (Phú Hội, Phú Nhuận, Phường Đúc, Vĩnh Ninh, Phước Vĩnh, Trường An)
  ['phu hoi', '19789'],
  ['phu nhuan', '19789'],
  ['phuong duc', '19789'],
  ['vinh ninh', '19789'],
  ['phuoc vinh', '19789'],
  ['truong an', '19789'],

  // ── 19804 Phường Hương An (An Hòa, Hương Sơ, Hương An)
  ['huong an', '19804'],
  ['an hoa', '19804'],
  ['huong so', '19804'],

  // ── 19813 Phường Thuỷ Xuân (Thủy Biều, Thủy Bằng, Thủy Xuân)
  ['thuy xuan', '19813'],
  ['thuy bieu', '19813'],
  ['thuy bang', '19813'],

  // ── 19815 Phường An Cựu (An Đông, An Tây, An Cựu)
  ['an cuu', '19815'],
  ['an dong', '19815'],
  ['an tay', '19815'],

  // ── 19819 Phường Phong Điền (Phong Thu, Phong Mỹ, Phong Xuân + TT Phong Điền cũ)
  ['phong thu', '19819'],
  ['phong my', '19819'],
  ['phong xuan', '19819'],
  ['thi tran phong dien', '19819'],
  ['tt phong dien', '19819'],
  ['tt. phong dien', '19819'],
  ['phuong phong dien', '19819'],

  // ── 19828 Phường Phong Phú (Phong Phú, Phong Thạnh + Điền Lộc/Điền Hòa/Điền Hải)
  ['phong phu', '19828'],
  ['phong thanh', '19828'],
  ['dien loc', '19828'],
  ['dien hoa', '19828'],
  ['dien hai', '19828'],

  // ── 19831 Phường Phong Dinh (Phong Hòa, Phong Bình, Phong Chương)
  ['phong dinh', '19831'],
  ['phong hoa', '19831'],
  ['phong binh', '19831'],
  ['phong chuong', '19831'],

  // ── 19858 Phường Phong Thái (Phong An, Phong Hiền, Phong Sơn)
  ['phong thai', '19858'],
  ['phong an', '19858'],
  ['phong hien', '19858'],
  ['phong son', '19858'],

  // ── 19867 Xã Quảng Điền (TT Sịa, Quảng Phước, Quảng An, Quảng Thọ)
  ['thi tran sia', '19867'],
  ['tt sia', '19867'],
  ['quang phuoc', '19867'],
  ['quang an', '19867'],
  ['quang tho', '19867'],
  ['xa quang dien', '19867'],

  // ── 19873 Phường Phong Quảng (Phong Hải, Quảng Công, Quảng Ngạn)
  ['phong quang', '19873'],
  ['phong hai', '19873'],
  ['quang cong', '19873'],
  ['quang ngan', '19873'],

  // ── 19885 Xã Đan Điền (Quảng Thái, Quảng Lợi, Quảng Vinh, Quảng Phú)
  ['dan dien', '19885'],
  ['quang thai', '19885'],
  ['quang loi', '19885'],
  ['quang vinh', '19885'],
  ['quang phu', '19885'],

  // ── 19900 Phường Thuận An (Thuận An cũ, Hải Dương, Phú Hải, Phú Thuận)
  ['thuan an', '19900'],
  ['hai duong', '19900'],
  ['phu hai', '19900'],
  ['phu thuan', '19900'],

  // ── 19909 Phường Dương Nỗ (Dương Nỗ, Phú Dương, Phú Mậu, Phú Thanh)
  ['duong no', '19909'],
  ['phu duong', '19909'],
  ['phu mau', '19909'],
  ['phu thanh', '19909'],

  // ── 19918 Xã Phú Hồ (Phú Lương, Phú Hồ cũ, Phú Xuân cũ)
  ['phu ho', '19918'],
  ['phu luong', '19918'],

  // ── 19930 Phường Mỹ Thượng (Phú Thượng, Phú An, Phú Mỹ)
  ['my thuong', '19930'],
  ['phu thuong', '19930'],
  ['phu an', '19930'],
  ['phu my', '19930'],

  // ── 19942 Xã Phú Vang (TT Phú Đa, Phú Gia, Vinh Hà)
  ['phu da', '19942'],
  ['phu gia', '19942'],
  ['vinh ha', '19942'],
  ['xa phu vang', '19942'],

  // ── 19945 Xã Phú Vinh (Phú Diên, Vinh Xuân, Vinh An, Vinh Thanh)
  ['phu dien', '19945'],
  ['vinh xuan', '19945'],
  ['vinh an', '19945'],
  ['vinh thanh', '19945'],
  ['xa phu vinh', '19945'],

  // ── 19960 Phường Phú Bài (Phú Bài cũ, Thủy Phù, Phú Sơn, Dương Hòa)
  ['phu bai', '19960'],
  ['thuy phu', '19960'],
  ['phu son', '19960'],
  ['duong hoa', '19960'],

  // ── 19969 Phường Thanh Thuỷ (Thủy Dương, Thủy Phương, Thủy Thanh)
  ['thanh thuy', '19969'],
  ['thuy duong', '19969'],
  ['thuy phuong', '19969'],
  ['thuy thanh', '19969'],

  // ── 19975 Phường Hương Thuỷ (Thủy Lương, Thủy Châu, Thủy Tân)
  ['thuy luong', '19975'],
  ['thuy chau', '19975'],
  ['thuy tan', '19975'],
  ['phuong huong thuy', '19975'],

  // ── 19996 Phường Hương Trà (Tứ Hạ, Hương Văn, Hương Vân)
  ['tu ha', '19996'],
  ['huong van', '19996'], // matches both Hương Văn & Hương Vân
  ['phuong huong tra', '19996'],

  // ── 20014 Phường Hoá Châu (Hương Phong, Hương Vinh, Quảng Thành)
  ['hoa chau', '20014'],
  ['huong phong', '20014'],
  ['huong vinh', '20014'],
  ['quang thanh', '20014'],

  // ── 20017 Phường Kim Trà (Hương Xuân, Hương Chữ, Hương Toàn)
  ['kim tra', '20017'],
  ['huong xuan', '20017'], // note: check Nam Đông cũ Hương Xuân below in disambiguation!
  ['huong chu', '20017'],
  ['huong toan', '20017'],

  // ── 20035 Xã Bình Điền (Hương Bình, Bình Thành, Bình Tiến)
  ['binh dien', '20035'],
  ['huong binh', '20035'],
  ['binh thanh', '20035'],
  ['binh tien', '20035'],

  // ── 20056 Xã A Lưới 1 (Hồng Thủy, Hồng Vân, Trung Sơn, Hồng Kim)
  ['a luoi 1', '20056'],
  ['hong thuy', '20056'],
  ['hong van', '20056'],
  ['trung son', '20056'],
  ['hong kim', '20056'],
  ['hong trung', '20056'],

  // ── 20044 Xã A Lưới 2 (TT A Lưới, Hồng Bắc, Quảng Nhâm, A Ngo)
  ['a luoi 2', '20044'],
  ['thi tran a luoi', '20044'],
  ['tt a luoi', '20044'],
  ['hong bac', '20044'],
  ['quang nham', '20044'],
  ['hong quang', '20044'],
  ['a ngo', '20044'],

  // ── 20071 Xã A Lưới 3 (Sơn Thủy, Hồng Thượng, Phú Vinh cũ, Hồng Thái)
  ['a luoi 3', '20071'],
  ['son thuy', '20071'],
  ['hong thuong', '20071'],
  ['hong thai', '20071'],

  // ── 20101 Xã A Lưới 4 (Hương Phong A Lưới / Hương Lâm, A Roàng, Đông Sơn, Lâm Đớt)
  ['a luoi 4', '20101'],
  ['a roang', '20101'],
  ['dong son', '20101'],
  ['lam dot', '20101'],
  ['huong lam', '20101'],

  // ── 20050 Xã A Lưới 5 (Hương Nguyên, Hồng Hạ)
  ['a luoi 5', '20050'],
  ['huong nguyen', '20050'],
  ['hong ha', '20050'],

  // ── 20107 Xã Phú Lộc (TT Phú Lộc, Lộc Trì, Lộc Bình)
  ['thi tran phu loc', '20107'],
  ['tt phu loc', '20107'],
  ['loc tri', '20107'],
  ['loc binh', '20107'],
  ['xa phu loc', '20107'],

  // ── 20122 Xã Vinh Lộc (Vinh Hưng, Vinh Mỹ, Giang Hải, Vinh Hiền)
  ['vinh loc', '20122'],
  ['vinh hung', '20122'],
  ['vinh my', '20122'],
  ['giang hai', '20122'],
  ['vinh hien', '20122'],

  // ── 20131 Xã Hưng Lộc (TT Lộc Sơn, Lộc Bổn, Xuân Lộc)
  ['hung loc', '20131'],
  ['loc son', '20131'],
  ['loc bon', '20131'],
  ['xuan loc', '20131'],

  // ── 20137 Xã Chân Mây - Lăng Cô (TT Lăng Cô, Lộc Tiến, Lộc Vĩnh, Lộc Thủy)
  ['chan may - lang co', '20137'],
  ['chan may lang co', '20137'],
  ['lang co', '20137'],
  ['loc tien', '20137'],
  ['loc vinh', '20137'],
  ['loc thuy', '20137'],

  // ── 20140 Xã Lộc An (Lộc Hòa, Lộc Điền, Lộc An)
  ['loc an', '20140'],
  ['loc hoa', '20140'],
  ['loc dien', '20140'],

  // ── 20161 Xã Khe Tre (TT Khe Tre, Hương Phú, Hương Lộc, Thượng Lộ)
  ['khe tre', '20161'],
  ['huong phu', '20161'],
  ['huong loc', '20161'],
  ['thuong lo', '20161'],

  // ── 20179 Xã Nam Đông (Hương Xuân Nam Đông, Thượng Nhật, Hương Sơn)
  ['thuong nhat', '20179'],
  ['huong son', '20179'],
  ['xa nam dong', '20179'],

  // ── 20182 Xã Long Quảng (Thượng Quảng, Thượng Long, Hương Hữu)
  ['long quang', '20182'],
  ['thuong quang', '20182'],
  ['thuong long', '20182'],
  ['huong huu', '20182'],

  // ── Verified hamlet / landmark aliases for shortened registry addresses
  ['thon cong thanh', '19858'], // Alba Thanh Tân, Xã Phong Sơn cũ -> Phường Phong Thái
  ['thon la y', '19930'],       // La Ỷ, Phú Thượng cũ -> Phường Mỹ Thượng
  ['khu quy hoach dong da hung vuong ba trieu', '19789'], // Phường Phú Nhuận cũ -> Phường Thuận Hoá
  ['dong da hung vuong ba trieu', '19789'],
  ['dong da', '19789'],         // Đường Đống Đa, Phú Nhuận cũ -> Phường Thuận Hoá
  ['phan boi chau', '19789'],   // Phường Trường An cũ -> Phường Thuận Hoá
];

// District / Town level fallbacks — ALWAYS checked AFTER all specific ward/commune names!
const LEGACY_DISTRICT_FALLBACKS = [
  ['thi xa huong thuy', '19975'],
  ['tx huong thuy', '19975'],
  ['huong thuy', '19975'],
  ['thi xa huong tra', '19996'],
  ['tx huong tra', '19996'],
  ['huong tra', '19996'],
  ['thi xa phong dien', '19819'],
  ['huyen phong dien', '19819'],
  ['phong dien', '19819'],
  ['huyen quang dien', '19867'],
  ['quang dien', '19867'],
  ['huyen phu vang', '19942'],
  ['phu vang', '19942'],
  ['huyen phu loc', '20107'],
  ['phu loc', '20107'],
  ['huyen nam dong', '20161'],
  ['nam dong', '20179'],
  ['huyen a luoi', '20044'],
  ['a luoi', '20044'],
  ['quan phu xuan', '19753'],
  ['quan thuan hoa', '19789'],
  ['phu xuan', '19753'],
  ['thuan hoa', '19789'],
  ['phu vinh', '19945'],
];

// Additional cross-district disambiguation for names duplicated across districts
// (e.g. Hương Xuân in Nam Đông vs Hương Trà; Hương Phong in A Lưới vs Hương Trà; Quảng Thành etc.)
const EXTRA_DISAMBIGUATED_RULES = [
  {
    test: (norm) =>
      /\bhuong xuan\b/.test(norm) &&
      (/\bnam dong\b/.test(norm) || (/\bxa huong xuan\b/.test(norm) && !/\bhuong tra\b/.test(norm))),
    wardCode: '20179',
    label: 'Xã Hương Xuân (Nam Đông cũ)',
  },
  {
    test: (norm) => /\bhuong phong\b/.test(norm) && /\ba luoi\b/.test(norm),
    wardCode: '20101',
    label: 'Xã Hương Phong (A Lưới cũ)',
  },
  {
    // Pre-2025 "Phường Thuận Hòa" inside old TP Huế / Quận Phú Xuân -> 19753 (Phú Xuân),
    // vs post-2025 "Phường Thuận Hóa" with no old inner ward -> 19789 (Thuận Hóa).
    test: (norm) =>
      /\bthuan hoa\b/.test(norm) &&
      (/\bquan phu xuan\b/.test(norm) || /\bphuong thuan hoa.*thanh pho hue\b/.test(norm) && /\bquan phu xuan\b/.test(norm)),
    wardCode: '19753',
    label: 'Phường Thuận Hòa (Q. Phú Xuân cũ)',
  },
  {
    // Old Huế city "Đường ..." with no ward named -> skip so fallback goes only to explicit ward names,
    // not accidentally matching "Phú Xuân" inside "Nguyễn Phú Xuân"! (We use word boundaries.)
    test: () => false,
    wardCode: '',
    label: '',
  },
];

// ── Text & Math Helpers ─────────────────────────────────────────────────────
function cleanText(val) {
  if (val === null || val === undefined) return '';
  return String(val).normalize('NFC').replace(/\s+/g, ' ').trim();
}

function cleanAddress(val) {
  return cleanText(val)
    .replace(/\s*thông\s+tin\s+xuất\s+hóa\s+đơn\s*$/i, '')
    .replace(/[\s,;]+$/g, '')
    .trim();
}

function normalizeText(val) {
  return cleanText(val)
    .replace(/[–—−]/g, '-')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[.,;:/\\()\[\]{}'"`]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTaxCode(val) {
  const s = cleanText(val).replace(/[^\d-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!TAX_CODE_RE.test(s)) return null;
  return s;
}

function normalizeEmployeeBand(val) {
  const s = normalizeText(val);
  if (VALID_EMPLOYEE_BANDS.has(s)) return s;
  return null;
}

function normalizeRevenueBand(val) {
  const s = cleanText(val);
  return s.length > 0 ? s : null;
}

function normalizeFoundedYear(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = typeof val === 'number' ? val : Number.parseInt(String(val).trim(), 10);
  if (!Number.isInteger(n) || n < 1945 || n > 2026) return null;
  return n;
}

function normalizeUrl(val) {
  const s = cleanText(val);
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.toString();
  } catch {
    return null;
  }
  return null;
}

function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function offsetMeters(lng, lat, radiusM, angleRad) {
  const dLat = (radiusM * Math.sin(angleRad)) / 111320;
  const dLng = (radiusM * Math.cos(angleRad)) / (111320 * Math.cos((lat * Math.PI) / 180));
  return [lng + dLng, lat + dLat];
}

function round5(n) {
  return Number(n.toFixed(5));
}

function isInHueBbox(lng, lat) {
  return (
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= HUE_BBOX.minLon - 0.05 &&
    lng <= HUE_BBOX.maxLon + 0.05 &&
    lat >= HUE_BBOX.minLat - 0.05 &&
    lat <= HUE_BBOX.maxLat + 0.05
  );
}

// ── Industry Mapping (VSIC 2018 + Keyword Fallback) ─────────────────────────
function mapVsicToIndustry(code) {
  const digits = cleanText(code).replace(/\D/g, '');
  if (digits.length < 2) return null;
  const div = Number.parseInt(digits.slice(0, 2), 10);
  if (Number.isNaN(div)) return null;
  if (div >= 1 && div <= 9) return 'agriculture_fishery';
  if ((div >= 10 && div <= 33) || (div >= 35 && div <= 39)) return 'manufacturing';
  if (div >= 41 && div <= 43) return 'construction_real_estate';
  if (div >= 45 && div <= 47) return 'trade_retail';
  if (div >= 49 && div <= 53) return 'logistics_port';
  if (div === 55 || div === 56 || div === 79 || (div >= 90 && div <= 93)) return 'tourism_hospitality';
  if (div === 68) return 'construction_real_estate';
  if ((div >= 58 && div <= 66) || (div >= 69 && div <= 78) || (div >= 80 && div <= 88) || (div >= 94 && div <= 96)) {
    return 'tech_services';
  }
  return null;
}

function mapKeywordsToIndustry(text) {
  const n = normalizeText(text);
  if (!n) return null;
  if (/\b(khach san|nha hang|resort|lu hanh|du lich|am thuc|cafe|ca phe|luu tru|spa|nghi duong|hotel|hospitality|travel|tour)\b/.test(n)) {
    return 'tourism_hospitality';
  }
  if (/\b(van tai|logistics|cang |kho bai|chuyen phat|buu chinh|giao nhan|shipping|forward|freight|xe buyt|taxi|hang hai)\b/.test(n)) {
    return 'logistics_port';
  }
  if (/\b(xay dung|bat dong san|xay lap|kien truc|noi that cong trinh|ha tang|be tong|san lap|cau duong|real estate|construction|dia oc)\b/.test(n)) {
    return 'construction_real_estate';
  }
  if (/\b(phan mem|cong nghe|vien thong|truyen thong|quang cao|tu van|ke toan|kiem toan|giao duc|dao tao|benh vien|y te|nha khoa|ngan hang|bao hiem|software|digital|tech|media|telecom|bpo|thiet ke web|in an so)\b/.test(n)) {
    return 'tech_services';
  }
  if (/\b(nong nghiep|lam nghiep|thuy san|hai san|trong trot|chan nuoi|nuoi trong|cao su|che bien go|hat giong|phan bon|nong san|hop tac xa nong|fishery|aqua)\b/.test(n)) {
    return 'agriculture_fishery';
  }
  if (/\b(san xuat|che bien|det may|may mac|soi |bao bi|nhua |xi mang|thuy dien|dien luc|cap nuoc|bia |thuy tinh|co khi|thep |gach |che tao|duoc pham|gao|thuc pham|manufacturing|industrial|nha may)\b/.test(n)) {
    return 'manufacturing';
  }
  if (/\b(thuong mai|ban le|ban buon|sieu thi|phan phoi|nhap khau|xuat khau|o to|xe may|xang dau|vat lieu|duoc |my pham|vang bac|trang suc|dien may|noi that|retail|trading|showroom|dai ly|cua hang)\b/.test(n)) {
    return 'trade_retail';
  }
  return null;
}

function resolveIndustry(rec) {
  const rawInd = normalizeText(rec.industry);
  if (VALID_INDUSTRIES.has(rawInd)) return rawInd;
  const byVsic = mapVsicToIndustry(rec.mainIndustryCode);
  if (byVsic) return byVsic;
  const byName = mapKeywordsToIndustry(`${rec.mainIndustryName || ''} ${rec.name || ''}`);
  if (byName) return byName;
  return null;
}

// ── Env Loader (never logs secrets!) ────────────────────────────────────────
function loadWeMapToken() {
  if (process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN?.trim()) {
    return process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN.trim();
  }
  for (const filename of ['.env.local', '.env']) {
    const p = path.join(REPO_ROOT, filename);
    if (!fs.existsSync(p)) continue;
    const lines = fs.readFileSync(p, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const m = line.match(/^\s*NEXT_PUBLIC_WEMAP_ACCESS_TOKEN\s*=\s*(.*)\s*$/);
      if (m) {
        const val = m[1].trim().replace(/^["']|["']$/g, '');
        if (val) return val;
      }
    }
  }
  return '';
}

// ── Spatial Index Helpers ───────────────────────────────────────────────────
function loadSpatialBoundaries() {
  const province = JSON.parse(fs.readFileSync(PROVINCE_PATH, 'utf8'));
  const wards = JSON.parse(fs.readFileSync(WARDS_PATH, 'utf8'));
  const wardByCode = new Map();
  const wardBboxes = new Map();
  const wardInteriorPoints = new Map();
  const officialWardPatterns = [];

  for (const wf of wards.features) {
    const code = wf.properties.code;
    wardByCode.set(code, wf);
    wardBboxes.set(code, turf.bbox(wf));
    officialWardPatterns.push({
      code,
      name: wf.properties.name,
      norm: normalizeText(wf.properties.name),
    });
  }
  officialWardPatterns.sort((a, b) => b.norm.length - a.norm.length);

  // Pick an interior point strictly inside wf AND exclusively inside wf (avoiding
  // overlapping borders on simplified polygons like 19804/19774, 19975/19960, 20014/19909).
  for (const wf of wards.features) {
    const code = wf.properties.code;
    const pof = turf.pointOnFeature(wf).geometry.coordinates;
    const pofHits = findAllContainingWards(pof[0], pof[1], wards, wardBboxes);
    if (pofHits.length === 1 && pofHits[0].properties.code === code) {
      wardInteriorPoints.set(code, pof);
      continue;
    }
    const bb = wardBboxes.get(code);
    let chosen = pof;
    let found = false;
    for (let i = 2; i <= 18 && !found; i++) {
      for (let j = 2; j <= 18 && !found; j++) {
        const lng = bb[0] + (bb[2] - bb[0]) * (i / 20);
        const lat = bb[1] + (bb[3] - bb[1]) * (j / 20);
        const hits = findAllContainingWards(lng, lat, wards, wardBboxes);
        if (hits.length === 1 && hits[0].properties.code === code) {
          chosen = [lng, lat];
          found = true;
        }
      }
    }
    wardInteriorPoints.set(code, chosen);
  }

  return { province, wards, wardByCode, wardBboxes, wardInteriorPoints, officialWardPatterns };
}

function findAllContainingWards(lng, lat, wards, wardBboxes) {
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return [];
  const pt = turf.point([lng, lat]);
  const hits = [];
  for (const wf of wards.features) {
    const bb = wardBboxes.get(wf.properties.code);
    if (bb && (lng < bb[0] || lng > bb[2] || lat < bb[1] || lat > bb[3])) continue;
    if (turf.booleanPointInPolygon(pt, wf)) {
      hits.push(wf);
    }
  }
  return hits;
}

function findContainingWard(lng, lat, wards, wardBboxes, preferredWardCode = null) {
  const hits = findAllContainingWards(lng, lat, wards, wardBboxes);
  if (hits.length === 0) return null;
  if (preferredWardCode) {
    const pref = hits.find((wf) => wf.properties.code === preferredWardCode);
    if (pref) return pref;
  }
  return hits[0];
}

function placeInsideWard(baseLng, baseLat, wardFeature, radiusMinM, radiusMaxM, slotIndex, seedKey, wards = null, wardBboxes = null) {
  const targetCode = wardFeature.properties.code;
  const isExclusive = (rLng, rLat) => {
    const pt = turf.point([rLng, rLat]);
    if (!turf.booleanPointInPolygon(pt, wardFeature)) return false;
    if (!wards || !wardBboxes) return true;
    const hits = findAllContainingWards(rLng, rLat, wards, wardBboxes);
    return hits.length === 1 && hits[0].properties.code === targetCode;
  };
  const isInsideTarget = (rLng, rLat) => turf.booleanPointInPolygon(turf.point([rLng, rLat]), wardFeature);

  const startAngle = ((hashString(seedKey) % 3600) / 3600) * Math.PI * 2;
  const angle = startAngle + slotIndex * GOLDEN_ANGLE;
  const frac = ((slotIndex % 17) + 1) / 17;
  const radius = radiusMinM + (radiusMaxM - radiusMinM) * Math.sqrt(frac);

  for (const check of [isExclusive, isInsideTarget]) {
    for (const scale of [1, 0.7, 0.45, 0.25, 0.1, 0]) {
      const [candLng, candLat] = scale === 0
        ? [baseLng, baseLat]
        : offsetMeters(baseLng, baseLat, radius * scale, angle);
      const rLng = round5(candLng);
      const rLat = round5(candLat);
      if (check(rLng, rLat)) return [rLng, rLat];
    }
  }

  // Last resort: turf.pointOnFeature inside polygon
  const pof = turf.pointOnFeature(wardFeature).geometry.coordinates;
  return [round5(pof[0]), round5(pof[1])];
}

// ── Address Matching (Explicit 2025 Ward, Tier 3 & Tier 4) ──────────────────
function matchExplicit2025Ward(address, officialWardPatterns) {
  const text = normalizeText(address || '');
  if (!text || !officialWardPatterns?.length) return null;
  for (const wp of officialWardPatterns) {
    const escaped = wp.norm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
    if (re.test(text)) {
      return { wardCode: wp.code, matched: `official2025:${wp.name}` };
    }
  }
  return null;
}

function matchAnchorInText(text, preferredWardCode = null) {
  if (!text) return null;
  const matches = [];
  for (const anchor of INDUSTRIAL_ANCHORS) {
    for (const alias of anchor.aliases) {
      const normAlias = normalizeText(alias);
      const escaped = normAlias.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
      if (re.test(text)) {
        matches.push({ anchor, len: normAlias.length });
      }
    }
  }
  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    // Strongly prefer anchor matching explicit 2025 ward if present
    const aPref = preferredWardCode && a.anchor.wardCode === preferredWardCode ? 1 : 0;
    const bPref = preferredWardCode && b.anchor.wardCode === preferredWardCode ? 1 : 0;
    if (aPref !== bPref) return bPref - aPref;
    return b.len - a.len;
  });
  return matches[0].anchor;
}

function matchIndustrialAnchor(rec, officialWardPatterns = []) {
  const explicit = matchExplicit2025Ward(rec.address, officialWardPatterns);
  const explicitCode = explicit ? explicit.wardCode : null;

  // Match address FIRST so a stale/mistyped geocodeHint (e.g. BGI 3301674745)
  // can never override the real legal address!
  const addrNorm = normalizeText(rec.address || '');
  const byAddr = matchAnchorInText(addrNorm, explicitCode);
  if (byAddr) return byAddr;

  // Fallback to geocodeHint ONLY if it doesn't contradict an explicit 2025 ward in address
  const hintNorm = normalizeText(rec.geocodeHint || '');
  const byHint = matchAnchorInText(hintNorm, explicitCode);
  if (byHint) {
    if (!explicitCode || byHint.wardCode === explicitCode) return byHint;
  }
  return null;
}

function matchLegacyWard(address, geocodeHint = '', officialWardPatterns = []) {
  const addrNorm = normalizeText(address || '');
  // 0) Handle cross-district homonyms BEFORE official 2025 names (e.g. old Xã Phú Vinh in H. A Lưới vs 2025 Xã Phú Vinh in Phú Vang)
  for (const rule of [...DISAMBIGUATED_RULES, ...EXTRA_DISAMBIGUATED_RULES]) {
    if (rule.wardCode && rule.test(addrNorm)) {
      return { wardCode: rule.wardCode, matched: rule.label };
    }
  }

  // 1) ALWAYS match explicit post-2025 ward name from wards.geojson in address FIRST!
  const explicit = matchExplicit2025Ward(address, officialWardPatterns);
  if (explicit) return explicit;

  const text = normalizeText(`${address || ''} ${geocodeHint || ''}`);
  if (!text) return null;

  for (const rule of [...DISAMBIGUATED_RULES, ...EXTRA_DISAMBIGUATED_RULES]) {
    if (rule.wardCode && rule.test(text)) {
      return { wardCode: rule.wardCode, matched: rule.label };
    }
  }

  // Prefer matches explicitly prefixed with admin keywords (phuong/xa/thi tran) first,
  // checking specific ward/commune names BEFORE district/town fallbacks.
  const sortedWards = [...LEGACY_WARD_MAP].sort((a, b) => b[0].length - a[0].length);
  const sortedDistricts = [...LEGACY_DISTRICT_FALLBACKS].sort((a, b) => b[0].length - a[0].length);

  for (const [phrase, wardCode] of sortedWards) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const adminRe = new RegExp(`(?:^|\\s)(?:phuong|xa|thi tran|tt|p|x)\\s+${escaped}(?:$|\\s)`);
    if (adminRe.test(text)) {
      return { wardCode, matched: `admin:${phrase}` };
    }
  }

  for (const [phrase, wardCode] of sortedWards) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
    if (re.test(text)) {
      return { wardCode, matched: phrase };
    }
  }

  for (const [phrase, wardCode] of sortedDistricts) {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`);
    if (re.test(text)) {
      return { wardCode, matched: `district:${phrase}` };
    }
  }

  return null;
}

// ── Address Cleaning for Geocoding Queries ──────────────────────────────────
function stripNoisePrefixes(address) {
  let s = cleanText(address);
  // Drop room/floor/kiosk prefixes that confuse geocoders
  s = s.replace(/^(?:tầng|lầu|phòng|gian hàng|ki[\s-]?ốt|kios|số phòng|tầng trệt|lô|ô)\s*[^,]+,\s*/i, '');
  // Normalize 2025/pre-2025 province suffix
  s = s.replace(/,?\s*(?:tỉnh\s*)?thừa\s*thiên[\s-]*huế\b/gi, '');
  s = s.replace(/,?\s*việt\s*nam\b/gi, '');
  s = s.replace(/,?\s*(?:thành\s*phố|tp\.?)\s*huế\b/gi, '');
  s = s.replace(/\s*,\s*,/g, ',').replace(/^,\s*|,\s*$/g, '').trim();
  return s;
}

function extractStreetQuery(address) {
  const cleaned = stripNoisePrefixes(address);
  if (!cleaned) return '';
  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return '';
  // Look for a part that resembles a numbered street or named road (Đường, QL, Quốc lộ, TL, ...)
  const streetIdx = parts.findIndex((p) => {
    const n = normalizeText(p);
    return (
      /\b(duong|so |ql|quoc lo|tinh lo|dt|ngo |hem |kiet |dai lo)\b/.test(n) ||
      /^\d+[a-z]?(\/\d+)?\s+[a-z]/.test(n)
    );
  });
  if (streetIdx >= 0) {
    const streetPart = parts[streetIdx]
      .replace(/^(?:số nhà|số)\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const locPart = parts[streetIdx + 1] ? parts[streetIdx + 1] : '';
    const joined = locPart && !/\b(thon|to dan pho|tdp|khu vuc|ap|cum)\b/.test(normalizeText(locPart))
      ? `${streetPart}, ${locPart}, Huế`
      : `${streetPart}, Huế`;
    return joined;
  }
  return '';
}

function extractCleanStreetOnlyQuery(address) {
  const cleaned = stripNoisePrefixes(address);
  if (!cleaned) return '';
  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  for (const rawPart of parts) {
    const n = normalizeText(rawPart);
    // Skip pure administrative, hamlet, or floor/lot segments
    if (/^(?:phuong|xa|thi tran|huyen|quan|tinh|thanh pho|tp|thon|to dan pho|tdp|to|xom|ap|khu vuc|tang|lau|phong|shop|gian hang|kios|vi tri|lo)\b/.test(n)) {
      continue;
    }
    // Strip leading house numbers/ranges (e.g. "41-43", "12/211", "Số 08", "06A") and "kiệt XX"
    let s = rawPart
      .replace(/^(?:số\s+nhà|số)\s*/i, '')
      .replace(/^(?:lô|ô|ki[\s-]?ốt|kios|shop|tầng|lầu|phòng|vị\s+trí)\s+[^,\s]+\s*/i, '')
      .replace(/^\d+[a-z]?(\s*[-/]\s*\d+[a-z]?)*\s+/i, '')
      .replace(/^(?:kiet|kiệt|hẻm|hem|ngõ|ngo)\s+\d+[a-z]?\s+/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const sn = normalizeText(s);
    if (sn.length >= 4 && !/^(?:thon|to|tdp|xom|khu|cum|kcn|ccn|kdt|kqh)/.test(sn) && !/\d{3,}/.test(sn)) {
      // Remove leading "Đường " duplication while keeping street name clean
      s = s.replace(/^đường\s+/i, '').trim();
      if (s.length >= 4) return `${s}, Huế`;
    }
  }
  return '';
}

function extractExactQuery(rec) {
  const cleaned = stripNoisePrefixes(rec.address);
  if (cleaned) return `${cleaned}, Huế`;
  if (rec.geocodeHint) return `${cleanText(rec.geocodeHint)}, Huế`;
  return '';
}

// Check whether a geocoder candidate actually relates to the queried text
// (prevents false-positive fallbacks like unrelated pharmacies/schools).
const STOP_WORDS = new Set([
  'so', 'duong', 'phuong', 'xa', 'thi', 'tran', 'huyen', 'quan', 'tp', 'thanh', 'pho',
  'hue', 'thua', 'thien', 'tinh', 'viet', 'nam', 'cong', 'ty', 'tnhh', 'co', 'phan',
  'ctcp', 'chi', 'nhanh', 'mot', 'thanh', 'vien', 'mtv', 'tap', 'doan', 'tt', 'lo',
  'tdp', 'to', 'dan', 'thon', 'khu', 'cong', 'nghiep', 'cum', 'kcn', 'ccn', 'kkt',
]);

function significantTokens(text) {
  return normalizeText(text)
    .split(' ')
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t) && !/^\d+$/.test(t));
}

function candidateMatchesQuery(candidate, queryText, companyName = '') {
  const displayNorm = normalizeText(`${candidate.name || ''} ${candidate.display_name || ''}`);
  if (!displayNorm) return false;

  // Reject pure city/province-level administrative hits
  const isAdmin = candidate.category === 'boundary' && candidate.type === 'administrative';
  if (isAdmin && displayNorm === 'thanh pho hue viet nam') return false;

  const displayTokens = new Set(displayNorm.split(' '));
  const qTokens = Array.from(new Set(significantTokens(queryText)));
  const nameTokens = Array.from(new Set(significantTokens(companyName)));

  const qHits = qTokens.filter((t) => displayTokens.has(t)).length;
  const nameHits = nameTokens.filter((t) => displayTokens.has(t)).length;

  // Require word-token intersection so short syllables like "an" don't match "thuan"
  if (qHits >= 2) return true;
  if (qTokens.length === 1 && qHits === 1) return true;
  if (nameTokens.length >= 2 && nameHits >= 2) return true;
  // Special case: highway / QL codes like "ql1a", "1a", "49"
  const qNorm = normalizeText(queryText);
  if (/\b(?:ql|quoc lo)\s*1a?\b/.test(qNorm) && /\b(?:ql|quoc lo)\s*1a?\b/.test(displayNorm)) return true;

  return false;
}

function isWardLevelAdminHit(candidate) {
  const cat = String(candidate.category || candidate.class || '').toLowerCase();
  const type = String(candidate.type || '').toLowerCase();
  return cat === 'boundary' && type === 'administrative';
}

// ── HTTP Geocoding Clients + Disk Cache ─────────────────────────────────────
function loadCache() {
  if (!fs.existsSync(CACHE_PATH)) return {};
  try {
    const raw = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

function saveCache(cache) {
  if (DRY_RUN) return;
  fs.mkdirSync(LAYER6_DIR, { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2) + '\n', 'utf8');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJsonWithRetry(url, headers = {}, maxRetries = 3) {
  let attempt = 0;
  let lastErr = null;
  while (attempt <= maxRetries) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, { headers, signal: ac.signal });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        const waitMs = Math.min(8000, 600 * 2 ** attempt);
        lastErr = new Error(`HTTP ${res.status}`);
        attempt++;
        if (attempt <= maxRetries) {
          await sleep(waitMs);
          continue;
        }
        return { ok: false, status: res.status, error: lastErr.message };
      }
      if (!res.ok) {
        return { ok: false, status: res.status, error: `HTTP ${res.status}` };
      }
      const data = await res.json();
      return { ok: true, status: res.status, data };
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      attempt++;
      if (attempt <= maxRetries) {
        await sleep(Math.min(5000, 500 * 2 ** attempt));
        continue;
      }
      return { ok: false, status: 0, error: String(err?.message || err) };
    }
  }
  return { ok: false, status: 0, error: String(lastErr?.message || 'unknown') };
}

class GeocoderService {
  constructor(token, cache, wards, wardBboxes) {
    this.token = token;
    this.cache = cache;
    this.wards = wards;
    this.wardBboxes = wardBboxes;
    this.dirtyCount = 0;
    this.lastNominatimAt = 0;
    this.stats = {
      wemapHits: 0,
      wemapMisses: 0,
      wemapErrors: 0,
      nominatimHits: 0,
      nominatimMisses: 0,
      nominatimErrors: 0,
      cacheHits: 0,
    };
  }

  maybeFlush() {
    if (this.dirtyCount >= 25) {
      saveCache(this.cache);
      this.dirtyCount = 0;
    }
  }

  // WeMap v2 geocode-2 uses ?q= and returns a Nominatim-compatible JSON array.
  async queryWeMap(queryText) {
    const key = `wm2:${normalizeText(queryText)}`;
    if (key in this.cache) {
      this.stats.cacheHits++;
      return this.cache[key];
    }
    if (SKIP_WEMAP || !this.token) {
      return null;
    }

    const params = new URLSearchParams({
      q: queryText,
      key: this.token,
      limit: '5',
      countrycodes: 'vn',
      viewbox: `${HUE_BBOX.minLon},${HUE_BBOX.maxLat},${HUE_BBOX.maxLon},${HUE_BBOX.minLat}`,
      bounded: '1',
    });
    const url = `https://apis.wemap.asia/v2/geocode-2/search?${params.toString()}`;
    const res = await fetchJsonWithRetry(url, {}, 2);
    if (!res.ok) {
      this.stats.wemapErrors++;
      return null;
    }
    const items = Array.isArray(res.data) ? res.data : [];
    const normalized = items
      .map((it) => ({
        lng: Number.parseFloat(it.lon),
        lat: Number.parseFloat(it.lat),
        category: it.category || it.class || '',
        type: it.type || '',
        name: it.name || '',
        display_name: it.display_name || '',
      }))
      .filter((it) => Number.isFinite(it.lng) && Number.isFinite(it.lat));

    const entry = {
      provider: 'wemap-v2',
      results: normalized,
      checkedAt: new Date().toISOString(),
    };
    this.cache[key] = entry;
    this.dirtyCount++;
    if (normalized.length > 0) this.stats.wemapHits++;
    else this.stats.wemapMisses++;
    this.maybeFlush();
    return entry;
  }

  // Nominatim polite queue (<= 1 req/s).
  async queryNominatim(queryText) {
    const key = `nom:${normalizeText(queryText)}`;
    if (key in this.cache) {
      this.stats.cacheHits++;
      return this.cache[key];
    }
    if (SKIP_NOMINATIM) {
      return null;
    }

    const now = Date.now();
    const waitMs = Math.max(0, 1050 - (now - this.lastNominatimAt));
    if (waitMs > 0) await sleep(waitMs);
    this.lastNominatimAt = Date.now();

    const params = new URLSearchParams({
      format: 'json',
      limit: '3',
      countrycodes: 'vn',
      viewbox: `${HUE_BBOX.minLon},${HUE_BBOX.maxLat},${HUE_BBOX.maxLon},${HUE_BBOX.minLat}`,
      bounded: '1',
      q: queryText,
    });
    const url = `https://nominatim.openstreetmap.org/search?${params.toString()}`;
    const res = await fetchJsonWithRetry(url, { 'User-Agent': NOMINATIM_UA }, 2);
    if (!res.ok) {
      this.stats.nominatimErrors++;
      return null;
    }
    const items = Array.isArray(res.data) ? res.data : [];
    const normalized = items
      .map((it) => ({
        lng: Number.parseFloat(it.lon),
        lat: Number.parseFloat(it.lat),
        category: it.category || it.class || '',
        type: it.type || '',
        name: it.name || '',
        display_name: it.display_name || '',
      }))
      .filter((it) => Number.isFinite(it.lng) && Number.isFinite(it.lat));

    const entry = {
      provider: 'nominatim',
      results: normalized,
      checkedAt: new Date().toISOString(),
    };
    this.cache[key] = entry;
    this.dirtyCount++;
    if (normalized.length > 0) this.stats.nominatimHits++;
    else this.stats.nominatimMisses++;
    this.maybeFlush();
    return entry;
  }

  pickValidResult(entry, queryText, companyName = '', requireNonAdmin = true, preferredWardCode = null) {
    if (!entry || !Array.isArray(entry.results)) return null;
    const valid = [];
    for (const cand of entry.results) {
      if (!isInHueBbox(cand.lng, cand.lat)) continue;
      if (requireNonAdmin && isWardLevelAdminHit(cand)) continue;
      if (!candidateMatchesQuery(cand, queryText, companyName)) continue;
      const wf = findContainingWard(cand.lng, cand.lat, this.wards, this.wardBboxes, preferredWardCode);
      if (wf) valid.push({ cand, wardFeature: wf });
    }
    if (valid.length === 0) return null;
    if (preferredWardCode) {
      const inPref = valid.find((v) => v.wardFeature.properties.code === preferredWardCode);
      if (inPref) return inPref;
      // Reject wild cross-ward hits (like matching "số 23, xóm 4" in another district)
      return null;
    }
    return valid[0];
  }
}

// ── Shard Loader, Normalizer & Deduplicator ─────────────────────────────────
function readRawShards() {
  if (!fs.existsSync(RAW_DIR)) {
    return { shardFiles: [], rawRows: [] };
  }
  const shardFiles = fs
    .readdirSync(RAW_DIR)
    .filter((f) => /^shard_.*\.json$/i.test(f))
    .sort();

  const rawRows = [];
  for (const file of shardFiles) {
    const full = path.join(RAW_DIR, file);
    const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.companies)
        ? parsed.companies
        : Array.isArray(parsed?.data)
          ? parsed.data
          : [];
    for (const item of list) {
      rawRows.push({ shard: file, item });
    }
  }
  return { shardFiles, rawRows };
}

function validRawCoords(coords) {
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const lng = Number(coords[0]);
  const lat = Number(coords[1]);
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null;
  if (!isInHueBbox(lng, lat)) return null;
  return [lng, lat];
}

function mergeRecord(existing, incoming) {
  const prefer = (a, b) => (a !== null && a !== undefined && a !== '' ? a : b);
  const preferLonger = (a, b) => {
    const sa = cleanText(a);
    const sb = cleanText(b);
    return sb.length > sa.length ? sb : sa;
  };
  return {
    ...existing,
    name: preferLonger(existing.name, incoming.name),
    legalType: prefer(existing.legalType, incoming.legalType),
    industry: prefer(existing.industry, incoming.industry),
    mainIndustryCode: prefer(existing.mainIndustryCode, incoming.mainIndustryCode),
    mainIndustryName: prefer(existing.mainIndustryName, incoming.mainIndustryName),
    foundedYear: prefer(existing.foundedYear, incoming.foundedYear),
    address: preferLonger(existing.address, incoming.address),
    employeeBand: prefer(existing.employeeBand, incoming.employeeBand),
    revenueBand: prefer(existing.revenueBand, incoming.revenueBand),
    coordinates: prefer(existing.coordinates, incoming.coordinates),
    geocodeHint: preferLonger(existing.geocodeHint, incoming.geocodeHint),
    sourceUrl: prefer(existing.sourceUrl, incoming.sourceUrl),
    sourceShards: Array.from(new Set([...existing.sourceShards, ...incoming.sourceShards])).sort(),
  };
}

function normalizeAndDedup(rawRows) {
  const rejected = [];
  const byTax = new Map();
  let activeCount = 0;
  let validTaxCount = 0;

  for (const { shard, item } of rawRows) {
    if (!item || typeof item !== 'object') {
      rejected.push({ shard, reason: 'invalid_record', raw: item });
      continue;
    }

    const name = cleanText(item.name);
    const taxCode = normalizeTaxCode(item.taxCode);
    const status = normalizeText(item.status || 'active');
    const address = (taxCode && TAX_CODE_ADDRESS_FIXES.get(taxCode)) || cleanAddress(item.address);

    if (status !== 'active') {
      rejected.push({ shard, taxCode: taxCode || item.taxCode || null, name, reason: `inactive_status:${status}` });
      continue;
    }
    activeCount++;

    if (!taxCode) {
      rejected.push({ shard, taxCode: item.taxCode || null, name, reason: 'invalid_tax_code' });
      continue;
    }
    validTaxCount++;

    if (!name) {
      rejected.push({ shard, taxCode, name: null, reason: 'missing_name' });
      continue;
    }

    const industry = resolveIndustry(item);
    if (!industry) {
      rejected.push({
        shard,
        taxCode,
        name,
        mainIndustryCode: item.mainIndustryCode || null,
        mainIndustryName: item.mainIndustryName || null,
        reason: 'invalid_industry',
      });
      continue;
    }

    const norm = {
      name,
      taxCode,
      legalType: cleanText(item.legalType) || null,
      industry,
      mainIndustryCode: cleanText(item.mainIndustryCode) || null,
      mainIndustryName: cleanText(item.mainIndustryName) || null,
      foundedYear: normalizeFoundedYear(item.foundedYear),
      address,
      status: 'active',
      employeeBand: normalizeEmployeeBand(item.employeeBand),
      revenueBand: normalizeRevenueBand(item.revenueBand),
      coordinates: validRawCoords(item.coordinates),
      geocodeHint: cleanText(item.geocodeHint) || '',
      sourceUrl: normalizeUrl(item.sourceUrl),
      sourceShards: [shard],
    };

    if (byTax.has(taxCode)) {
      byTax.set(taxCode, mergeRecord(byTax.get(taxCode), norm));
    } else {
      byTax.set(taxCode, norm);
    }
  }

  return {
    merged: Array.from(byTax.values()).sort((a, b) => a.taxCode.localeCompare(b.taxCode)),
    rejected,
    stats: {
      rawTotal: rawRows.length,
      activeCount,
      validTaxCount,
      dedupedCount: byTax.size,
      duplicatesRemoved: validTaxCount - rejected.filter((r) => r.reason === 'missing_name' || r.reason === 'invalid_industry').length - byTax.size,
    },
  };
}

// ── Target Curation (Keep 100% Tier-1, maximize 40/40 wards, balance) ──────
function legalTypeScore(legalType) {
  const n = normalizeText(legalType || '');
  if (!n) return 0;
  if (/\b(co phan|ctcp|fdi|nuoc ngoai|nha nuoc|tap doan)\b/.test(n)) return 40;
  if (/\b(2tv|hai thanh vien|2 thanh vien)\b/.test(n)) return 28;
  if (/\b(hop tac xa|htx|don vi su nghiep|trung tam)\b/.test(n)) return 24;
  if (/\b(chi nhanh|vpdd|don vi phu thuoc)\b/.test(n)) return 22;
  if (/\b(mtv|mot thanh vien)\b/.test(n)) return 16;
  if (/\b(tnhh|trach nhiem huu han)\b/.test(n)) return 18;
  if (/\b(doanh nghiep tu nhan|dntn)\b/.test(n)) return 8;
  return 10;
}

function precisionScore(precision) {
  if (precision === 'exact') return 300;
  if (precision === 'street') return 200;
  if (precision === 'industrial_zone') return 150;
  return 50;
}

function candidateBaseScore(entry) {
  const r = entry.rec;
  const yearBonus = r.foundedYear ? Math.min(25, Math.max(0, 2026 - r.foundedYear)) : 0;
  const metaBonus = (r.mainIndustryCode ? 5 : 0) + (r.sourceUrl ? 3 : 0);
  return precisionScore(entry.precision) + legalTypeScore(r.legalType) + yearBonus + metaBonus;
}

function selectTargetCompanies(placedEntries, targetCount) {
  if (!Number.isFinite(targetCount) || placedEntries.length <= targetCount) {
    return { selected: placedEntries, trimmed: [] };
  }

  const isTier1 = (entry) => entry.rec.sourceShards.some((s) => TIER1_SHARDS.has(s));
  const selected = [];
  const selectedTax = new Set();
  const wardCounts = new Map();
  const indCounts = new Map();

  const addEntry = (entry) => {
    selected.push(entry);
    selectedTax.add(entry.rec.taxCode);
    const wc = entry.wardCode;
    wardCounts.set(wc, (wardCounts.get(wc) || 0) + 1);
    const ind = entry.rec.industry;
    indCounts.set(ind, (indCounts.get(ind) || 0) + 1);
  };

  // 1) Always keep 100% of Tier-1 companies (shard_industrial + shard_services)
  const tier1 = placedEntries
    .filter(isTier1)
    .sort((a, b) => a.rec.taxCode.localeCompare(b.rec.taxCode));
  for (const e of tier1) addEntry(e);

  const remainingPool = placedEntries
    .filter((e) => !selectedTax.has(e.rec.taxCode))
    .sort((a, b) => {
      const diff = candidateBaseScore(b) - candidateBaseScore(a);
      if (diff !== 0) return diff;
      return a.rec.taxCode.localeCompare(b.rec.taxCode);
    });

  // 2) Ward coverage guarantee: ensure every ward with available candidates gets >= 2
  const wardGroups = new Map();
  for (const e of remainingPool) {
    if (!wardGroups.has(e.wardCode)) wardGroups.set(e.wardCode, []);
    wardGroups.get(e.wardCode).push(e);
  }
  const sortedWardCodes = Array.from(wardGroups.keys()).sort();
  for (const targetMin of [1, 2]) {
    for (const wc of sortedWardCodes) {
      if (selected.length >= targetCount) break;
      if ((wardCounts.get(wc) || 0) >= targetMin) continue;
      const cand = wardGroups.get(wc).find((e) => !selectedTax.has(e.rec.taxCode));
      if (cand) addEntry(cand);
    }
  }

  // 3) Greedy fill to targetCount balancing precision/quality + underrepresented industries
  const available = remainingPool.filter((e) => !selectedTax.has(e.rec.taxCode));
  while (selected.length < targetCount && available.length > 0) {
    let bestIdx = 0;
    let bestScore = -Infinity;
    let minIndCount = Infinity;
    for (const e of available) {
      const c = indCounts.get(e.rec.industry) || 0;
      if (c < minIndCount) minIndCount = c;
    }
    for (let i = 0; i < available.length; i++) {
      const e = available[i];
      const indGap = (indCounts.get(e.rec.industry) || 0) - minIndCount;
      // Gentle industry-balance bonus (+30 for lowest, fading as gap grows)
      const balanceBonus = Math.max(0, 30 - indGap * 1.2);
      const score = candidateBaseScore(e) + balanceBonus;
      if (
        score > bestScore ||
        (score === bestScore && e.rec.taxCode.localeCompare(available[bestIdx].rec.taxCode) < 0)
      ) {
        bestScore = score;
        bestIdx = i;
      }
    }
    const [picked] = available.splice(bestIdx, 1);
    addEntry(picked);
  }

  const trimmed = available.sort((a, b) => a.rec.taxCode.localeCompare(b.rec.taxCode));
  return { selected, trimmed };
}

// ── Search Index Rebuilder ──────────────────────────────────────────────────
function rebuildSearchIndex(companyFeatures) {
  const existing = fs.existsSync(SEARCH_INDEX_PATH)
    ? JSON.parse(fs.readFileSync(SEARCH_INDEX_PATH, 'utf8'))
    : [];
  const preserved = existing.filter((e) => e.entityType !== 'company');
  const companyEntries = companyFeatures.map((cf) => {
    const p = cf.properties;
    return {
      entityType: 'company',
      code: p.id,
      name: p.name,
      normalizedName: normalizeText(`${p.name} ${p.taxCode} ${p.wardName}`),
      subtitle: `${p.wardName} · MST ${p.taxCode}`,
      wardCode: p.wardCode,
      center: cf.geometry.coordinates,
      zoom: 15,
      industry: p.industry,
    };
  });
  return [...preserved, ...companyEntries];
}

// ── Anchor Verification Mode ────────────────────────────────────────────────
function runAnchorCheck(wards, wardBboxes, wardByCode, officialWardPatterns) {
  console.log('=== Verifying Industrial Zone / Cluster / Urban Anchors vs wards.geojson ===');
  let failures = 0;
  for (const a of INDUSTRIAL_ANCHORS) {
    const [lng, lat] = a.coordinates;
    const allHits = findAllContainingWards(lng, lat, wards, wardBboxes);
    const wf = allHits.find((w) => w.properties.code === a.wardCode) || allHits[0] || null;
    const match = allHits.length === 1 && allHits[0].properties.code === a.wardCode;
    const status = allHits.length
      ? (match ? 'OK' : `WARN(hits=${allHits.map((w) => w.properties.code).join(',')}, expected ${a.wardCode})`)
      : 'FAIL(OUTSIDE)';
    if (!match) failures++;
    console.log(`  [${status}] ${a.label.padEnd(36)} ${JSON.stringify(a.coordinates)} -> ${wf ? `${wf.properties.code} ${wf.properties.name}` : 'NONE'}`);
  }

  console.log('\n=== Verifying Legacy Ward Mapping Target Codes vs wards.geojson ===');
  let badCodes = 0;
  const targetCodes = new Set();
  for (const [, code] of LEGACY_WARD_MAP) {
    targetCodes.add(code);
    if (!wardByCode.has(code)) {
      console.log(`  [FAIL] Invalid target wardCode: ${code}`);
      badCodes++;
    }
  }
  for (const r of [...DISAMBIGUATED_RULES, ...EXTRA_DISAMBIGUATED_RULES]) {
    if (r.wardCode) {
      targetCodes.add(r.wardCode);
      if (!wardByCode.has(r.wardCode)) {
        console.log(`  [FAIL] Invalid disambiguated wardCode: ${r.wardCode}`);
        badCodes++;
      }
    }
  }
  console.log(`  Mapped unique target wards: ${targetCodes.size}/${wards.features.length} | bad codes: ${badCodes}`);
  const missing = wards.features.filter((w) => !targetCodes.has(w.properties.code));
  if (missing.length > 0) {
    console.log('  Missing wards in mapping:', missing.map((m) => `${m.properties.code} ${m.properties.name}`).join(', '));
  }

  // Smoke-test tricky disambiguation cases
  const tests = [
    ['Số 10 Lê Lợi, Phường Vĩnh Ninh, TP Huế', '19789'],
    ['Số 5 Trần Hưng Đạo, Phường Phú Hòa, Quận Phú Xuân, TP Huế', '19753'],
    ['Thôn 2, Xã Phú Xuân, Huyện Phú Vang, Thừa Thiên Huế', '19918'],
    ['Lô B8, KCN Phú Bài, Phường Phú Bài, TX Hương Thủy, Thừa Thiên Huế', '19960'],
    ['Xã Thủy Phù, TX Hương Thủy, Thừa Thiên Huế', '19960'],
    ['Phường Thủy Phương, TX Hương Thủy, Thừa Thiên Huế', '19969'],
    ['Phường Thủy Dương, TX Hương Thủy, Thừa Thiên Huế', '19969'],
    ['Thị trấn Sịa, Huyện Quảng Điền, Thừa Thiên Huế', '19867'],
    ['Thị trấn Lăng Cô, Huyện Phú Lộc, Thừa Thiên Huế', '20137'],
    ['Xã Lộc Vĩnh, Huyện Phú Lộc, Thừa Thiên Huế', '20137'],
    ['Xã Lộc Thủy, Huyện Phú Lộc, Thừa Thiên Huế', '20137'],
    ['Xã Hương Xuân, Huyện Nam Đông, Thừa Thiên Huế', '20179'],
    ['Phường Hương Xuân, TX Hương Trà, Thừa Thiên Huế', '20017'],
    ['Xã Phú Vinh, Huyện A Lưới, Thừa Thiên Huế', '20071'],
    ['Thôn 1, Xã Phú Diên, Huyện Phú Vang, Thừa Thiên Huế', '19945'],
    ['Xã Hồng Thủy, Huyện A Lưới, Thừa Thiên Huế', '20056'],
    ['Thị trấn A Lưới, Huyện A Lưới, Thừa Thiên Huế', '20044'],
    ['Xã A Roàng, Huyện A Lưới, Thừa Thiên Huế', '20101'],
    ['Xã Hương Nguyên, Huyện A Lưới, Thừa Thiên Huế', '20050'],
    ['Thị trấn Khe Tre, Huyện Nam Đông, Thừa Thiên Huế', '20161'],
    ['Xã Thượng Quảng, Huyện Nam Đông, Thừa Thiên Huế', '20182'],
    ['Xã Hải Dương, TP Huế, Thừa Thiên Huế', '19900'],
    ['Xã Phú Dương, TP Huế, Thừa Thiên Huế', '19909'],
    ['Xã Quảng Vinh, Huyện Quảng Điền, Thừa Thiên Huế', '19885'],
    ['Xã Phong Thu, Huyện Phong Điền, Thừa Thiên Huế', '19819'],
    ['Phường Hương Phong, Quận Thuận Hóa, TP Huế', '20014'],
    ['Phường Thủy Vân, Quận Thuận Hóa, TP Huế', '19777'],
    ['Phường An Đông, TP Huế, Thừa Thiên Huế', '19815'],
    ['Phường Thủy Biều, TP Huế, Thừa Thiên Huế', '19813'],
    ['Phường Hương Long, TP Huế, Thừa Thiên Huế', '19774'],
    ['Phường Hương An, TP Huế, Thừa Thiên Huế', '19804'],
    ['Xã Bình Thành, TX Hương Trà, Thừa Thiên Huế', '20035'],
  ];
  let testFail = 0;
  console.log('\n=== Legacy Address Disambiguation Smoke Tests ===');
  for (const [addr, expected] of tests) {
    const m = matchLegacyWard(addr, '', officialWardPatterns);
    const ok = m && m.wardCode === expected;
    if (!ok) {
      testFail++;
      console.log(`  [FAIL] "${addr}" -> got ${m ? m.wardCode : 'null'} (${m?.matched}), expected ${expected}`);
    }
  }
  console.log(`  Passed ${tests.length - testFail}/${tests.length} smoke tests.`);

  return failures === 0 && badCodes === 0 && missing.length === 0 && testFail === 0;
}

// ── Markdown Documentation Writer ───────────────────────────────────────────
function buildDataSourcesMd({
  shardFiles,
  normStats,
  rejected,
  trimmedCount,
  precisionCounts,
  allGeocodedPrecisionCounts,
  industryCounts,
  wardCoverage,
  totalWards,
  geocodeStats,
  features,
}) {
  const retrievedDate = new Date().toISOString().slice(0, 10);
  const rejectByReason = {};
  for (const r of rejected) {
    rejectByReason[r.reason] = (rejectByReason[r.reason] || 0) + 1;
  }

  const disclosedEmp = features.filter((f) => f.properties.employeeBand !== null).length;
  const disclosedRev = features.filter((f) => f.properties.revenueBand !== null).length;
  const disclosedYear = features.filter((f) => f.properties.foundedYear !== null).length;

  const lines = [
    '# Layer 6 Official Companies Dataset — Thành phố Huế (Code `"46"`)',
    '',
    `- **Build / Retrieval Date:** ${retrievedDate}`,
    '- **Province:** Thành phố Huế (`code: "46"`, 40 post-merger 2025 wards/communes per Nghị quyết 1675/NQ-UBTVQH15)',
    '- **Data Provenance:** `dataSource: "official"` (real active enterprises verified by 10-/13-digit MST)',
    '- **No-Fabrication Policy:** `employeeBand` and `revenueBand` are left `null` unless directly published by an authoritative source; `foundedYear` is `null` when unavailable or outside `1945–2026`.',
    '',
    '## Raw Shards Consumed',
    ...shardFiles.map((f) => `- \`raw/${f}\``),
    '',
    '## Source Registries & Geocoders',
    '- Vietnamese enterprise tax/business registries (`tracuumst.com`, plus cross-checks via `masothue.com`, `thuvienphapluat.vn`, `thongtincongty.vn`, `hue.gov.vn`)',
    '- Official corporate disclosures, HOSE/HNX/UPCoM filings, KKT/KCN Huế portals, and public news',
    '- Geocoding: Verified source coordinates → WeMap v2 (`apis.wemap.asia/v2/geocode-2/search?q=`) → OpenStreetMap Nominatim (<= 1 req/s) → Verified Huế KCN/KKT/CCN anchors → Nghị quyết 1675/1314 legacy-to-2025 ward interior placement',
    '',
    '## Pipeline Accounting',
    '| Stage | Count |',
    '| :--- | ---: |',
    `| Raw shard records | ${normStats.rawTotal} |`,
    `| Active status records | ${normStats.activeCount} |`,
    `| Valid 10/13-digit MST | ${normStats.validTaxCount} |`,
    `| Unique deduplicated companies (\`companies_hue_raw_merged.json\`) | ${normStats.dedupedCount} |`,
    `| Cross-shard duplicates merged | ${normStats.duplicatesRemoved} |`,
    `| Geocoded inside Huế (40 wards, pre-curation) | ${features.length + trimmedCount} |`,
    `| Trimmed to target cap (\`${TARGET_COUNT === Infinity ? 'all' : TARGET_COUNT}\`) | ${trimmedCount} |`,
    `| Final official companies (\`companies_hue_official.geojson\`) | ${features.length} |`,
    `| Total entries in \`rejected_records.json\` (incl. trimmed) | ${rejected.length} |`,
    '',
    '### Rejected / Trimmed Breakdown',
    ...(Object.keys(rejectByReason).length
      ? Object.entries(rejectByReason).sort((a, b) => b[1] - a[1]).map(([k, v]) => `- \`${k}\`: ${v}`)
      : ['- None']),
    '',
    '## Geocoding Precision Breakdown (Final Curated Set)',
    '| Precision Tier | Final Count | Final Share | Pre-Curation Pool |',
    '| :--- | ---: | ---: | ---: |',
    ...['exact', 'street', 'industrial_zone', 'ward'].map((tier) => {
      const n = precisionCounts[tier] || 0;
      const poolN = allGeocodedPrecisionCounts[tier] || 0;
      const pct = features.length ? ((n / features.length) * 100).toFixed(1) : '0.0';
      return `| \`${tier}\` | ${n} | ${pct}% | ${poolN} |`;
    }),
    '',
    `- **Ward Coverage:** ${wardCoverage}/${totalWards} wards/communes`,
    `- **Disclosed \`employeeBand\`:** ${disclosedEmp}/${features.length}`,
    `- **Disclosed \`revenueBand\`:** ${disclosedRev}/${features.length}`,
    `- **Disclosed \`foundedYear\`:** ${disclosedYear}/${features.length}`,
    '',
    '## Industry Breakdown',
    '| Industry | Count |',
    '| :--- | ---: |',
    ...Object.entries(industryCounts).sort((a, b) => b[1] - a[1]).map(([k, v]) => `| \`${k}\` | ${v} |`),
    '',
    '## Geocoder Cache / API Stats',
    `- Cache hits: ${geocodeStats.cacheHits}`,
    `- WeMap v2 hits / misses / errors: ${geocodeStats.wemapHits} / ${geocodeStats.wemapMisses} / ${geocodeStats.wemapErrors}`,
    `- Nominatim hits / misses / errors: ${geocodeStats.nominatimHits} / ${geocodeStats.nominatimMisses} / ${geocodeStats.nominatimErrors}`,
    '',
  ];
  return lines.join('\n');
}

// ── Concurrency Helper ──────────────────────────────────────────────────────
async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;
  async function runner() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  const runners = Array.from({ length: Math.min(limit, items.length) }, runner);
  await Promise.all(runners);
  return results;
}

// ── Main ────────────────────────────────────────────────────────────────────
async function main() {
  const { wards, wardByCode, wardBboxes, wardInteriorPoints, officialWardPatterns } = loadSpatialBoundaries();

  if (CHECK_ANCHORS) {
    const ok = runAnchorCheck(wards, wardBboxes, wardByCode, officialWardPatterns);
    process.exit(ok ? 0 : 1);
  }

  const token = loadWeMapToken();
  console.log(`WeMap token loaded: ${token ? 'yes' : 'no'} | dry-run: ${DRY_RUN} | offline: ${OFFLINE}`);

  const { shardFiles, rawRows } = readRawShards();
  console.log(`Found ${shardFiles.length} shard files (${rawRows.length} raw records): ${shardFiles.join(', ') || 'none'}`);
  if (rawRows.length === 0) {
    console.error('No raw shard records found in', RAW_DIR);
    process.exit(1);
  }

  const { merged, rejected, stats: normStats } = normalizeAndDedup(rawRows);
  console.log(
    `Normalized & deduplicated: ${normStats.dedupedCount} unique active valid companies (rejected pre-geocode: ${rejected.length})`,
  );

  const cache = loadCache();
  const geocoder = new GeocoderService(token, cache, wards, wardBboxes);

  // Counters for deterministic golden-angle offsets per anchor / ward
  const anchorSlotCounts = new Map();
  const wardSlotCounts = new Map();

  // Pass 1: Tier 1 exact raw coords + Tier 1/2 WeMap v2 (concurrent=3)
  const geocodeResults = await mapWithConcurrency(merged, WEMAP_CONCURRENCY, async (rec) => {
    const explicit = matchExplicit2025Ward(rec.address, officialWardPatterns);
    const explicitWardCode = explicit ? explicit.wardCode : null;

    // Tier 1A: raw verified coordinates strictly inside wards.geojson
    // If address explicitly names a post-2025 ward, ensure raw coords don't jump into a neighbor ward.
    if (rec.coordinates) {
      const [lng, lat] = rec.coordinates;
      const wf = findContainingWard(lng, lat, wards, wardBboxes, explicitWardCode);
      if (wf && (!explicitWardCode || wf.properties.code === explicitWardCode)) {
        return { rec, coords: [lng, lat], precision: 'exact', wardFeature: wf, via: 'raw_coords' };
      }
    }

    // Tier 1B: WeMap v2 exact address / venue query (always checks cache first)
    const exactQ = extractExactQuery(rec);
    if (exactQ) {
      const entry = await geocoder.queryWeMap(exactQ);
      const hit = geocoder.pickValidResult(entry, exactQ, rec.name, true, explicitWardCode);
      if (hit) {
        const cat = String(hit.cand.category || '').toLowerCase();
        const isHighway = cat === 'highway';
        const isVenueOrHouse =
          !isHighway &&
          (/\b(house|building|office|shop|hotel|restaurant|industrial|factory|warehouse|fuel|bank|school|hospital|mall|supermarket|apartment)\b/i.test(
            `${cat} ${hit.cand.type}`,
          ) ||
            (/\d/.test(exactQ.split(',')[0]) && hit.cand.type !== 'administrative'));
        return {
          rec,
          coords: [hit.cand.lng, hit.cand.lat],
          precision: isVenueOrHouse ? 'exact' : 'street',
          wardFeature: hit.wardFeature,
          via: 'wemap_exact',
        };
      }
    }

    // Tier 2A: WeMap v2 cleaned street query (always checks cache first)
    const streetQ = extractStreetQuery(rec.address);
    if (streetQ && streetQ !== exactQ) {
      const entry = await geocoder.queryWeMap(streetQ);
      const hit = geocoder.pickValidResult(entry, streetQ, rec.name, true, explicitWardCode);
      if (hit) {
        return {
          rec,
          coords: [hit.cand.lng, hit.cand.lat],
          precision: 'street',
          wardFeature: hit.wardFeature,
          via: 'wemap_street',
        };
      }
    }

    // Tier 2A-clean: stripped street-only query ("<street>, Huế") preferring explicit 2025 ward
    const cleanStreetQ = extractCleanStreetOnlyQuery(rec.address);
    if (cleanStreetQ && cleanStreetQ !== exactQ && cleanStreetQ !== streetQ) {
      const entry = await geocoder.queryWeMap(cleanStreetQ);
      const hit = geocoder.pickValidResult(entry, cleanStreetQ, rec.name, true, explicitWardCode);
      if (hit) {
        return {
          rec,
          coords: [hit.cand.lng, hit.cand.lat],
          precision: 'street',
          wardFeature: hit.wardFeature,
          via: 'wemap_clean_street',
        };
      }
    }

    return { rec, coords: null, precision: null, wardFeature: null, via: 'pending' };
  });

  // Pass 2: Tier 3 KCN/KĐT/Landmark + Tier 2B Nominatim + Tier 4 Ward
  const finalPlaced = [];
  for (const res of geocodeResults) {
    if (res.coords && res.wardFeature) {
      finalPlaced.push(res);
      continue;
    }

    const rec = res.rec;
    const explicit = matchExplicit2025Ward(rec.address, officialWardPatterns);
    const explicitWardCode = explicit ? explicit.wardCode : null;

    // Tier 3: Industrial zone / urban area / landmark anchor (address-first, ward-consistent)
    const anchor = matchIndustrialAnchor(rec, officialWardPatterns);
    if (anchor) {
      const wf = wardByCode.get(anchor.wardCode) || findContainingWard(anchor.coordinates[0], anchor.coordinates[1], wards, wardBboxes, explicitWardCode);
      if (wf) {
        const slot = anchorSlotCounts.get(anchor.id) || 0;
        anchorSlotCounts.set(anchor.id, slot + 1);
        const coords = placeInsideWard(
          anchor.coordinates[0],
          anchor.coordinates[1],
          wf,
          anchor.radiusMinM,
          anchor.radiusMaxM,
          slot,
          rec.taxCode,
          wards,
          wardBboxes,
        );
        finalPlaced.push({ rec, coords, precision: 'industrial_zone', wardFeature: wf, via: `anchor:${anchor.id}` });
        continue;
      }
    }

    // Tier 2B: Nominatim fallback on cleaned street query (always checks cache first)
    const streetQ = extractStreetQuery(rec.address);
    if (streetQ) {
      const entry = await geocoder.queryNominatim(streetQ);
      const hit = geocoder.pickValidResult(entry, streetQ, rec.name, true, explicitWardCode);
      if (hit) {
        finalPlaced.push({
          rec,
          coords: [hit.cand.lng, hit.cand.lat],
          precision: 'street',
          wardFeature: hit.wardFeature,
          via: 'nominatim_street',
        });
        continue;
      }
    }

    // Tier 4: Explicit post-2025 ward name FIRST, then legacy NQ 1675/1314 mapping
    const wardMatch = matchLegacyWard(rec.address, rec.geocodeHint, officialWardPatterns);
    if (wardMatch && wardByCode.has(wardMatch.wardCode)) {
      const wf = wardByCode.get(wardMatch.wardCode);
      const [baseLng, baseLat] = wardInteriorPoints.get(wardMatch.wardCode);
      const slot = wardSlotCounts.get(wardMatch.wardCode) || 0;
      wardSlotCounts.set(wardMatch.wardCode, slot + 1);
      // Scale spread gently with ward area while keeping markers close to interior point
      const areaKm2 = wf.properties.areaKm2 || 20;
      const maxSpread = Math.min(600, Math.max(120, Math.sqrt(areaKm2) * 55));
      const coords = placeInsideWard(baseLng, baseLat, wf, 60, maxSpread, slot, rec.taxCode, wards, wardBboxes);
      finalPlaced.push({
        rec,
        coords,
        precision: 'ward',
        wardFeature: wf,
        via: `ward:${wardMatch.matched}`,
      });
      continue;
    }

    // Unplaceable inside Huế -> quarantine
    rejected.push({
      shard: rec.sourceShards.join(','),
      taxCode: rec.taxCode,
      name: rec.name,
      address: rec.address,
      reason: 'outside_hue_or_unmapped_ward',
    });
  }

  // Persist cache after geocoding pass
  saveCache(cache);

  // Authoritative 5-decimal rounding, ward-preserving containment re-check, and collision nudge
  const usedCoords = new Set();
  const normalizedPlaced = finalPlaced.map((entry, idx) => {
    const wf = entry.wardFeature;
    const intendedCode = wf.properties.code;
    let lng = round5(entry.coords[0]);
    let lat = round5(entry.coords[1]);
    // Prefer intended ward when polygon borders overlap!
    let authoritativeWard = findContainingWard(lng, lat, wards, wardBboxes, intendedCode);

    if (!authoritativeWard) {
      const [baseLng, baseLat] = wardInteriorPoints.get(intendedCode);
      [lng, lat] = placeInsideWard(baseLng, baseLat, wf, 0, 80, idx, entry.rec.taxCode, wards, wardBboxes);
      authoritativeWard = findContainingWard(lng, lat, wards, wardBboxes, intendedCode) || wf;
    }

    // Ensure no two companies collapse onto the exact same 5-decimal pixel
    let key = `${lng},${lat}`;
    let nudge = 1;
    while (usedCoords.has(key) && nudge <= 24) {
      const [nLng, nLat] = offsetMeters(lng, lat, 28 + nudge * 12, nudge * GOLDEN_ANGLE);
      const rLng = round5(nLng);
      const rLat = round5(nLat);
      if (turf.booleanPointInPolygon(turf.point([rLng, rLat]), authoritativeWard)) {
        lng = rLng;
        lat = rLat;
        key = `${lng},${lat}`;
      }
      nudge++;
    }
    usedCoords.add(key);

    return {
      rec: entry.rec,
      coords: [lng, lat],
      precision: entry.precision,
      wardCode: authoritativeWard.properties.code,
      wardName: authoritativeWard.properties.name,
    };
  });

  // Pre-curation precision breakdown across the entire geocoded pool
  const allGeocodedPrecisionCounts = {};
  for (const item of normalizedPlaced) {
    allGeocodedPrecisionCounts[item.precision] = (allGeocodedPrecisionCounts[item.precision] || 0) + 1;
  }

  // Curate down to TARGET_COUNT (keeping 100% Tier-1, guaranteeing >=2/ward, balancing industries)
  const { selected, trimmed } = selectTargetCompanies(normalizedPlaced, TARGET_COUNT);
  for (const t of trimmed) {
    rejected.push({
      shard: t.rec.sourceShards.join(','),
      taxCode: t.rec.taxCode,
      name: t.rec.name,
      wardCode: t.wardCode,
      wardName: t.wardName,
      geocodePrecision: t.precision,
      reason: `trimmed_to_target_${TARGET_COUNT}`,
    });
  }

  // Sort deterministically: precision priority, then taxCode
  selected.sort((a, b) => {
    const pa = PRECISION_PRIORITY[a.precision] ?? 99;
    const pb = PRECISION_PRIORITY[b.precision] ?? 99;
    if (pa !== pb) return pa - pb;
    return a.rec.taxCode.localeCompare(b.rec.taxCode);
  });

  // Build RFC 7946 GeoJSON FeatureCollection
  const features = selected.map((item, i) => {
    const id = `comp-${PROVINCE_CODE}-${String(i + 1).padStart(4, '0')}`;
    const r = item.rec;
    const props = {
      id,
      name: r.name,
      taxCode: r.taxCode,
      industry: r.industry,
      employeeBand: r.employeeBand,
      revenueBand: r.revenueBand,
      foundedYear: r.foundedYear,
      address: r.address,
      wardCode: item.wardCode,
      wardName: item.wardName,
      provinceCode: PROVINCE_CODE,
      status: 'active',
      dataSource: 'official',
      geocodePrecision: item.precision,
    };
    if (r.legalType) props.legalType = r.legalType;
    if (r.mainIndustryCode) props.mainIndustryCode = r.mainIndustryCode;
    if (r.mainIndustryName) props.mainIndustryName = r.mainIndustryName;
    if (r.sourceUrl) props.sourceUrl = r.sourceUrl;

    return {
      type: 'Feature',
      id,
      geometry: {
        type: 'Point',
        coordinates: item.coords,
      },
      properties: props,
    };
  });

  const collection = { type: 'FeatureCollection', features };

  // Stats
  const precisionCounts = {};
  const industryCounts = {};
  const seenWards = new Set();
  for (const f of features) {
    const p = f.properties;
    precisionCounts[p.geocodePrecision] = (precisionCounts[p.geocodePrecision] || 0) + 1;
    industryCounts[p.industry] = (industryCounts[p.industry] || 0) + 1;
    seenWards.add(p.wardCode);
  }

  console.log('\n=== Layer 6 Build Summary ===');
  console.log(`Placed companies: ${features.length} | Rejected: ${rejected.length}`);
  console.log('Precision:', JSON.stringify(precisionCounts));
  console.log('Industries:', JSON.stringify(industryCounts));
  console.log(`Ward coverage: ${seenWards.size}/${wards.features.length}`);
  console.log('Geocoder stats:', JSON.stringify(geocoder.stats));

  if (DRY_RUN) {
    console.log('\n[--dry-run] No output files written.');
    return;
  }

  // Assert zero mojibake (\uFFFD) in serialized output GeoJSON
  const serializedGeoJson = JSON.stringify(collection, null, 2) + '\n';
  if (serializedGeoJson.includes('\uFFFD')) {
    throw new Error('Aborting: detected U+FFFD mojibake character in output GeoJSON!');
  }

  // Write outputs
  fs.mkdirSync(LAYER6_DIR, { recursive: true });
  fs.writeFileSync(MERGED_PATH, JSON.stringify(merged, null, 2) + '\n', 'utf8');
  fs.writeFileSync(OFFICIAL_GEOJSON_PATH, serializedGeoJson, 'utf8');
  fs.writeFileSync(REJECTED_PATH, JSON.stringify(rejected, null, 2) + '\n', 'utf8');
  fs.writeFileSync(COMPANIES_OUT_PATH, serializedGeoJson, 'utf8');

  const rebuiltSearch = rebuildSearchIndex(features);
  fs.writeFileSync(SEARCH_INDEX_PATH, JSON.stringify(rebuiltSearch, null, 2) + '\n', 'utf8');

  const md = buildDataSourcesMd({
    shardFiles,
    normStats,
    rejected,
    trimmedCount: trimmed.length,
    precisionCounts,
    allGeocodedPrecisionCounts,
    industryCounts,
    wardCoverage: seenWards.size,
    totalWards: wards.features.length,
    geocodeStats: geocoder.stats,
    features,
  });
  fs.writeFileSync(DATA_SOURCES_PATH, md, 'utf8');

  console.log(`\nWrote all outputs:`);
  console.log(`  - ${MERGED_PATH}`);
  console.log(`  - ${OFFICIAL_GEOJSON_PATH}`);
  console.log(`  - ${REJECTED_PATH}`);
  console.log(`  - ${DATA_SOURCES_PATH}`);
  console.log(`  - ${COMPANIES_OUT_PATH}`);
  console.log(`  - ${SEARCH_INDEX_PATH} (${rebuiltSearch.length} entries, ${features.length} companies)`);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
