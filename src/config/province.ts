export interface ProvinceConfig {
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
  code: '22',
  name: 'Thành phố Quảng Ninh',
  nameEn: 'Quang Ninh City',
  center: [107.22302, 21.26405],
  bbox: [106.43726, 20.71739, 108.08584, 21.66466],
  areaKm2: 6231.27,
  wardCount: 54,
  defaultZoom: 9.2,
};
