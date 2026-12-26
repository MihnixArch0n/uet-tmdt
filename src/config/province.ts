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
  code: '46',
  name: 'Thành phố Huế',
  nameEn: 'Hue City',
  center: [107.61251, 16.37004],
  bbox: [107.03286, 15.99615, 108.19216, 16.74393],
  areaKm2: 4947.11,
  wardCount: 40,
  defaultZoom: 9.4,
};
