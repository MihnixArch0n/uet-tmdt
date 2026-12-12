# Data Model & Mapping Contracts: Administrative Boundaries & Search

**Feature**: `003-admin-boundaries-search`  
**Date**: 2026-12-12

## 1. Static Boundary Files (`public/data/boundaries/`)

All GeoJSON files MUST be valid RFC 7946 `FeatureCollection` objects, strictly `< 2 MB` (`< 2,097,152` bytes) each, with coordinates in `[longitude, latitude]` rounded to 5 decimal places.

| File | Feature Count | AdminLevel | Exact `code` Coverage | Source |
| :--- | :---: | :--- | :--- | :--- |
| `country.geojson` | 1 | `'country'` | `VN` (includes mainland + Hoàng Sa + Trường Sa) | `Free-GIS-Data` Pre-2025 combined |
| `provinces.geojson` | 63 | `'province'` | All 63 `VN-*` codes (`VN-01`..`VN-73`, `VN-CT`, `VN-DN`, `VN-HN`, `VN-HP`, `VN-SG`); Hoàng Sa merged into `VN-DN`, Trường Sa merged into `VN-34` | `Free-GIS-Data` Pre-2025 |
| `districts.geojson` | 29 | `'district'` | `001`..`009`, `019`, `021`, `268` (`parentCode: "VN-HN"`); `490`..`495` (`parentCode: "VN-DN"`); `760`, `764`..`771`, `774`, `778` (`parentCode: "VN-SG"`) | `gadm41_VNM_2` + `ThuDucCity_boundary.json` (`769`) |
| `wards.geojson` | 20 | `'ward'` | `00157`..`00175` (`parentCode: "005"`); `00196`..`00229` (`parentCode: "006"`); `26734`..`26743` (`parentCode: "760"`); `27466`, `27475`, `27478` (`parentCode: "778"`) | `gadm41_VNM_3` |
| `mapping_63_to_34.json` | 63 entries | N/A | Maps every `VN-*` code to its 63-province name, GSO code, post-01/07/2025 34-province name/code, and search aliases | `Free-GIS-Data` Post-2025 + `v2.0.0` CSV |

**Total Administrative Codes**: `1 + 63 + 29 + 20 = 113` — **100% parity** with `public/data/demographics.json` and `public/data/ecommerce.json`.

---

## 2. Canonical GeoJSON `RegionProperties` Schema

Conforms strictly to `RegionProperties` in `src/types/market.ts` (read-only):

| Field | Type | Constraints |
| :--- | :--- | :--- |
| `RegionProperties.code` | `string` | Required, unique across all 113 units; exact match to `demographics.json` & `ecommerce.json` |
| `RegionProperties.name` | `string` | Required, official Vietnamese name (e.g., `"Thành phố Hà Nội"`, `"Quận Cầu Giấy"`, `"Phường Dịch Vọng Hậu"`) |
| `RegionProperties.level` | `AdminLevel` | Required enum: `'country' \| 'province' \| 'district' \| 'ward'` |
| `RegionProperties.parentCode` | `string \| undefined` | Required for `'province'` (`"VN"`), `'district'` (`"VN-HN"` \| `"VN-DN"` \| `"VN-SG"`), `'ward'` (`"005"` \| `"006"` \| `"760"` \| `"778"`); omitted for `'country'` |
| `RegionProperties.center` | `[number, number]` | Required `[longitude, latitude]` centroid inside/near polygon, rounded to 5 decimals |

Optional convenience properties allowed alongside `RegionProperties` (non-breaking):
- `hasChildren?: boolean` (`true` for `VN`, `VN-HN`, `VN-DN`, `VN-SG`, `005`, `006`, `760`, `778`; `false` otherwise).
- `bbox?: [number, number, number, number]` (`[minLng, minLat, maxLng, maxLat]` for `map.fitBounds`).

---

## 3. Authoritative 63-Province ISO Code Lookup Table

Every feature in `Free-GIS-Data/Vietnam Administrative Divisions (Pre-2025) - Đơn vị hành chính Việt Nam (Trước 2025)/Provinces_included_Paracel_SpratlyIslands.geojson` maps 1:1 to `demographics.json` / `ecommerce.json`:

| `code` | Raw `Name` (Free-GIS Pre-2025) | Official Vietnamese `name` | Post-01/07/2025 (34-Province) Target |
| :--- | :--- | :--- | :--- |
| `VN-01` | `Lai Chau` | `Tỉnh Lai Châu` | `Tỉnh Lai Châu` |
| `VN-02` | `Lao Cai` | `Tỉnh Lào Cai` | `Tỉnh Lào Cai` (merged w/ Yên Bái) |
| `VN-03` | `Ha Giang` | `Tỉnh Hà Giang` | `Tỉnh Tuyên Quang` |
| `VN-04` | `Cao Bang` | `Tỉnh Cao Bằng` | `Tỉnh Cao Bằng` |
| `VN-05` | `Son La` | `Tỉnh Sơn La` | `Tỉnh Sơn La` |
| `VN-06` | `Yen Bai` | `Tỉnh Yên Bái` | `Tỉnh Lào Cai` |
| `VN-07` | `Tuyen Quang` | `Tỉnh Tuyên Quang` | `Tỉnh Tuyên Quang` (merged w/ Hà Giang) |
| `VN-09` | `Lang Son` | `Tỉnh Lạng Sơn` | `Tỉnh Lạng Sơn` |
| `VN-13` | `Quang Ninh` | `Tỉnh Quảng Ninh` | `Tỉnh Quảng Ninh` |
| `VN-14` | `Hoa Binh` | `Tỉnh Hòa Bình` | `Tỉnh Phú Thọ` |
| `VN-18` | `Ninh Binh` | `Tỉnh Ninh Bình` | `Tỉnh Ninh Bình` (merged w/ Hà Nam, Nam Định) |
| `VN-20` | `Thai Binh` | `Tỉnh Thái Bình` | `Tỉnh Hưng Yên` |
| `VN-21` | `Thanh Hoa` | `Tỉnh Thanh Hóa` | `Tỉnh Thanh Hóa` |
| `VN-22` | `Nghe An` | `Tỉnh Nghệ An` | `Tỉnh Nghệ An` |
| `VN-23` | `Ha Tinh` | `Tỉnh Hà Tĩnh` | `Tỉnh Hà Tĩnh` |
| `VN-24` | `Quang Binh` | `Tỉnh Quảng Bình` | `Tỉnh Quảng Trị` |
| `VN-25` | `Quang Tri` | `Tỉnh Quảng Trị` | `Tỉnh Quảng Trị` (merged w/ Quảng Bình) |
| `VN-26` | `Thua Thien - Hue` | `Tỉnh Thừa Thiên Huế` | `Thành phố Huế` |
| `VN-27` | `Quang Nam` | `Tỉnh Quảng Nam` | `Thành phố Đà Nẵng` |
| `VN-28` | `Kon Tum` | `Tỉnh Kon Tum` | `Tỉnh Quảng Ngãi` |
| `VN-29` | `Quang Ngai` | `Tỉnh Quảng Ngai` | `Tỉnh Quảng Ngãi` (merged w/ Kon Tum) |
| `VN-30` | `Gia Lai` | `Tỉnh Gia Lai` | `Tỉnh Gia Lai` (merged w/ Bình Định) |
| `VN-31` | `Binh Dinh` | `Tỉnh Bình Định` | `Tỉnh Gia Lai` |
| `VN-32` | `Phu Yen` | `Tỉnh Phú Yên` | `Tỉnh Đắk Lắk` |
| `VN-33` | `Dak Lak` | `Tỉnh Đắk Lắk` | `Tỉnh Đắk Lắk` (merged w/ Phú Yên) |
| `VN-34` | `Khanh Hoa` (+ `Truong Sa (Khanh Hoa)`) | `Tỉnh Khánh Hòa` | `Tỉnh Khánh Hòa` (merged w/ Ninh Thuận) |
| `VN-35` | `Lam Dong` | `Tỉnh Lâm Đồng` | `Tỉnh Lâm Đồng` (merged w/ Đắk Nông, Bình Thuận) |
| `VN-36` | `Ninh Thuan` | `Tỉnh Ninh Thuận` | `Tỉnh Khánh Hòa` |
| `VN-37` | `Tay Ninh` | `Tỉnh Tây Ninh` | `Tỉnh Tây Ninh` (merged w/ Long An) |
| `VN-39` | `Dong Nai` | `Tỉnh Đồng Nai` | `Tỉnh Đồng Nai` (merged w/ Bình Phước) |
| `VN-40` | `Binh Thuan` | `Tỉnh Bình Thuận` | `Tỉnh Lâm Đồng` |
| `VN-41` | `Long An` | `Tỉnh Long An` | `Tỉnh Tây Ninh` |
| `VN-43` | `Ba Ria - Vung Tau` | `Tỉnh Bà Rịa - Vũng Tàu` | `Thành phố Hồ Chí Minh` |
| `VN-44` | `An Giang` | `Tỉnh An Giang` | `Tỉnh An Giang` (merged w/ Kiên Giang) |
| `VN-45` | `Dong Thap` | `Tỉnh Đồng Tháp` | `Tỉnh Đồng Tháp` (merged w/ Tiền Giang) |
| `VN-46` | `Tien Giang` | `Tỉnh Tiền Giang` | `Tỉnh Đồng Tháp` |
| `VN-47` | `Kien Giang` | `Tỉnh Kiên Giang` | `Tỉnh An Giang` |
| `VN-49` | `Vinh Long` | `Tỉnh Vĩnh Long` | `Tỉnh Vĩnh Long` (merged w/ Bến Tre, Trà Vinh) |
| `VN-50` | `Ben Tre` | `Tỉnh Bến Tre` | `Tỉnh Vĩnh Long` |
| `VN-51` | `Tra Vinh` | `Tỉnh Trà Vinh` | `Tỉnh Vĩnh Long` |
| `VN-52` | `Soc Trang` | `Tỉnh Sóc Trăng` | `Thành phố Cần Thơ` |
| `VN-53` | `Bac Kan` | `Tỉnh Bắc Kạn` | `Tỉnh Thái Nguyên` |
| `VN-54` | `Bac Giang` | `Tỉnh Bắc Giang` | `Tỉnh Bắc Ninh` |
| `VN-55` | `Bac Lieu` | `Tỉnh Bạc Liêu` | `Tỉnh Cà Mau` |
| `VN-56` | `Bac Ninh` | `Tỉnh Bắc Ninh` | `Tỉnh Bắc Ninh` (merged w/ Bắc Giang) |
| `VN-57` | `Binh Duong` | `Tỉnh Bình Dương` | `Thành phố Hồ Chí Minh` |
| `VN-58` | `Binh Phuoc` | `Tỉnh Bình Phước` | `Tỉnh Đồng Nai` |
| `VN-59` | `Ca Mau` | `Tỉnh Cà Mau` | `Tỉnh Cà Mau` (merged w/ Bạc Liêu) |
| `VN-61` | `Hai Duong` | `Tỉnh Hải Dương` | `Thành phố Hải Phòng` |
| `VN-63` | `Ha Nam` | `Tỉnh Hà Nam` | `Tỉnh Ninh Bình` |
| `VN-66` | `Hung Yen` | `Tỉnh Hưng Yên` | `Tỉnh Hưng Yên` (merged w/ Thái Bình) |
| `VN-67` | `Nam Dinh` | `Tỉnh Nam Định` | `Tỉnh Ninh Bình` |
| `VN-68` | `Phu Tho` | `Tỉnh Phú Thọ` | `Tỉnh Phú Thọ` (merged w/ Vĩnh Phúc, Hòa Bình) |
| `VN-69` | `Thai Nguyen` | `Tỉnh Thái Nguyên` | `Tỉnh Thái Nguyên` (merged w/ Bắc Kạn) |
| `VN-70` | `Vinh Phuc` | `Tỉnh Vĩnh Phúc` | `Tỉnh Phú Thọ` |
| `VN-71` | `Dien Bien` | `Tỉnh Điện Biên` | `Tỉnh Điện Biên` |
| `VN-72` | `Dak Nong` | `Tỉnh Đắk Nông` | `Tỉnh Lâm Đồng` |
| `VN-73` | `Hau Giang` | `Tỉnh Hậu Giang` | `Thành phố Cần Thơ` |
| `VN-CT` | `Can Tho city` | `Thành phố Cần Thơ` | `Thành phố Cần Thơ` (merged w/ Sóc Trăng, Hậu Giang) |
| `VN-DN` | `Da Nang city` (+ `Hoang Sa (Da Nang city)`) | `Thành phố Đà Nẵng` | `Thành phố Đà Nẵng` (merged w/ Quảng Nam) |
| `VN-HN` | `Ha Noi city` | `Thành phố Hà Nội` | `Thành phố Hà Nội` |
| `VN-HP` | `Hai Phong city` | `Thành phố Hải Phòng` | `Thành phố Hải Phòng` (merged w/ Hải Dương) |
| `VN-SG` | `Ho Chi Minh city` | `Thành phố Hồ Chí Minh` | `Thành phố Hồ Chí Minh` (merged w/ Bình Dương, BR-VT) |

---

## 4. Authoritative 29 Districts & 20 Wards Lookup

### 29 Districts (`districts.geojson`, GADM Level 2 + `ThuDucCity_boundary.json` for `769`)
- **Hà Nội (`VN-HN`, 12)**: `001` Ba Đình, `002` Hoàn Kiếm, `003` Tây Hồ, `004` Long Biên, `005` Cầu Giấy, `006` Đống Đa, `007` Hai Bà Trưng, `008` Hoàng Mai, `009` Thanh Xuân, `019` Nam Từ Liêm, `021` Bắc Từ Liêm, `268` Hà Đông.
- **Đà Nẵng (`VN-DN`, 6)**: `490` Liên Chiểu, `491` Thanh Khê, `492` Hải Châu, `493` Sơn Trà, `494` Ngũ Hành Sơn, `495` Cẩm Lệ.
- **TP. Hồ Chí Minh (`VN-SG`, 11)**: `760` Quận 1, `764` Gò Vấp, `765` Bình Thạnh, `766` Tân Bình, `767` Tân Phú, `768` Phú Nhuận, `769` Thành phố Thủ Đức, `770` Quận 3, `771` Quận 10, `774` Quận 5, `778` Quận 7.

### 20 Wards (`wards.geojson`, GADM Level 3)
- **Quận Cầu Giấy (`005`, 8)**: `00157` Nghĩa Đô, `00160` Nghĩa Tân, `00163` Mai Dịch, `00166` Dịch Vọng, `00167` Dịch Vọng Hậu, `00169` Quan Hoa, `00172` Yên Hoà, `00175` Trung Hoà.
- **Quận Đống Đa (`006`, 5)**: `00196` Hàng Bột, `00199` Láng Hạ, `00211` Trung Phụng, `00226` Trung Tự, `00229` Kim Liên.
- **Quận 1 (`760`, 4)**: `26734` Tân Định, `26737` Đa Kao, `26740` Bến Nghé, `26743` Bến Thành.
- **Quận 7 (`778`, 3)**: `27466` Tân Thuận Đông, `27475` Tân Hưng, `27478` Bình Thuận.

---

## 5. TypeScript State & Search Contracts (`src/types/boundaries.ts` + `src/store/useMapStore.ts`)

```ts
// src/types/boundaries.ts (Owned by 003)
export interface BreadcrumbItem {
  code: string;
  name: string;
  level: AdminLevel;
  center: [number, number];
  zoom: number;
}

export interface Province63To34Entry {
  code: string;          // e.g. "VN-26"
  nameVi: string;        // e.g. "Tỉnh Thừa Thiên Huế"
  gsoCode: string;       // e.g. "46"
  new34Code: string;     // e.g. "46"
  new34NameVi: string;   // e.g. "Thành phố Huế"
  aliases: string[];     // e.g. ["Huế", "Hue", "Thua Thien Hue", "TT Hue"]
}

export interface RegionSearchEntry {
  code: string;
  name: string;
  normalizedName: string; // Accent-folded ASCII lowercase
  level: AdminLevel;
  parentCode?: string;
  parentName?: string;
  aliases: string[];
  normalizedAliases: string[];
  center: [number, number];
  zoom: number;
}
```

Store additions in `src/store/useMapStore.ts` (owned exclusively by `003`):
- `activeAdminLevel: AdminLevel` (default `'province'`)
- `drillParentCode: string | null` (default `null`)
- `breadcrumbTrail: BreadcrumbItem[]` (default `[{ code: 'VN', name: 'Việt Nam', level: 'country', center: [106.0, 16.0], zoom: 5.5 }]`)
- `drillDownTo(region: RegionProperties, nextLevel: AdminLevel, zoom?: number): void`
- `navigateToBreadcrumb(index: number): void`
- `resetDrillDown(): void`
