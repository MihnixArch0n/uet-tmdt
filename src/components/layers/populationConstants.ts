import type { ExpressionSpecification } from 'maplibre-gl';
import type { RegionProperties } from '@/types/market';

export type PopulationRenderMode = '2d' | '3d';
export type PopulationMetricMode = 'density' | 'population';

export interface PopulationColorStop {
  value: number;
  color: string;
  label: string;
}

export const POPULATION_SOURCE_ID = 'population-source';
export const POPULATION_LAYER_2D_ID = 'population-choropleth';
export const POPULATION_LAYER_3D_ID = 'population-extrusion';
export const POPULATION_LAYER_OUTLINE_ID = 'population-outline';
export const POPULATION_MISSING_DATA_COLOR = '#cbd5e1';

/**
 * Single source of truth for Layer 2 Choropleth & MapLegend color ramps.
 * Both MapLibre paint expressions and MapLegend CSS gradients derive from these stops.
 */
export const POPULATION_DENSITY_STOPS: readonly PopulationColorStop[] = [
  { value: 0, color: '#f8fafc', label: '0' },
  { value: 250, color: '#ffedd5', label: '250' },
  { value: 500, color: '#fed7aa', label: '500' },
  { value: 1200, color: '#fb923c', label: '1.2k' },
  { value: 2500, color: '#f97316', label: '2.5k' },
  { value: 5000, color: '#ea580c', label: '5k' },
  { value: 10000, color: '#c2410c', label: '10k+' },
] as const;

export const POPULATION_TOTAL_STOPS: readonly PopulationColorStop[] = [
  { value: 0, color: '#f0fdf4', label: '0' },
  { value: 600000, color: '#bbf7d0', label: '600k' },
  { value: 1500000, color: '#4ade80', label: '1.5M' },
  { value: 3000000, color: '#16a34a', label: '3M' },
  { value: 6000000, color: '#15803d', label: '6M' },
  { value: 9500000, color: '#14532d', label: '9.5M+' },
] as const;

export const POPULATION_DENSITY_LEGEND_TICKS = ['0', '500', '2.5k', '10k+'] as const;
export const POPULATION_TOTAL_LEGEND_TICKS = ['0', '1.5M', '6M', '9.5M+'] as const;

export function buildLinearGradientCss(stops: readonly PopulationColorStop[]): string {
  return `linear-gradient(to right, ${stops.map((s) => s.color).join(', ')})`;
}

export const POPULATION_DENSITY_GRADIENT = buildLinearGradientCss(POPULATION_DENSITY_STOPS);
export const POPULATION_TOTAL_GRADIENT = buildLinearGradientCss(POPULATION_TOTAL_STOPS);

export const DENSITY_COLOR_EXPR: ExpressionSpecification = [
  'case',
  ['==', ['get', 'hasDensity'], true],
  [
    'interpolate',
    ['linear'],
    ['get', 'density'],
    ...POPULATION_DENSITY_STOPS.flatMap((stop) => [stop.value, stop.color]),
  ],
  POPULATION_MISSING_DATA_COLOR,
];

export const POPULATION_COLOR_EXPR: ExpressionSpecification = [
  'case',
  ['==', ['get', 'hasPopulation'], true],
  [
    'interpolate',
    ['linear'],
    ['get', 'population'],
    ...POPULATION_TOTAL_STOPS.flatMap((stop) => [stop.value, stop.color]),
  ],
  POPULATION_MISSING_DATA_COLOR,
];

export const DENSITY_HEIGHT_EXPR: ExpressionSpecification = [
  'case',
  ['all', ['==', ['get', 'hasDensity'], true], ['==', ['get', 'meetsFilter'], true]],
  [
    'interpolate',
    ['linear'],
    ['get', 'density'],
    0,
    2000,
    500,
    18000,
    1500,
    40000,
    3000,
    72000,
    5000,
    105000,
    15000,
    150000,
  ],
  1200,
];

export const POPULATION_HEIGHT_EXPR: ExpressionSpecification = [
  'case',
  ['all', ['==', ['get', 'hasPopulation'], true], ['==', ['get', 'meetsFilter'], true]],
  [
    'interpolate',
    ['linear'],
    ['get', 'population'],
    0,
    2000,
    1000000,
    22000,
    3000000,
    55000,
    6000000,
    92000,
    9500000,
    135000,
  ],
  1200,
];

export function parseCenter(
  rawCenter: unknown,
  fallback: [number, number]
): [number, number] {
  if (Array.isArray(rawCenter) && rawCenter.length >= 2) {
    const lng = Number(rawCenter[0]);
    const lat = Number(rawCenter[1]);
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  if (typeof rawCenter === 'string') {
    try {
      const parsed = JSON.parse(rawCenter);
      if (Array.isArray(parsed) && parsed.length >= 2) {
        const lng = Number(parsed[0]);
        const lat = Number(parsed[1]);
        if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
      }
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function parseAdminLevel(raw: unknown): RegionProperties['level'] {
  if (raw === 'country' || raw === 'province' || raw === 'district' || raw === 'ward') {
    return raw;
  }
  return 'province';
}
