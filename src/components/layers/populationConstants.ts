import type { ExpressionSpecification } from 'wemap-gl-js';
import type { PopulationMetricMode, PopulationRenderMode } from '@/types/market';

export type { PopulationMetricMode, PopulationRenderMode };

export interface PopulationColorStop {
  value: number;
  color: string;
  label: string;
}

export const WARD_POPULATION_SOURCE_ID = 'ward-population-source';
export const WARD_POPULATION_FILL_ID = 'ward-population-fill';
export const WARD_POPULATION_EXTRUSION_ID = 'ward-population-extrusion';
export const WARD_POPULATION_OUTLINE_ID = 'ward-population-outline';
export const POPULATION_MISSING_DATA_COLOR = '#cbd5e1';

/**
 * Single source of truth for Layer 5 (Ward Population) choropleth & MapLegend ramps.
 * Calibrated for single-province ward scale (Thành phố Huế 40 wards: density ~25..7,304 ppl/km²,
 * population ~6,136..68,570 people).
 */
export const POPULATION_DENSITY_STOPS: readonly PopulationColorStop[] = [
  { value: 0, color: '#f8fafc', label: '0' },
  { value: 100, color: '#ffedd5', label: '100' },
  { value: 300, color: '#fed7aa', label: '300' },
  { value: 800, color: '#fb923c', label: '800' },
  { value: 2000, color: '#f97316', label: '2k' },
  { value: 4500, color: '#ea580c', label: '4.5k' },
  { value: 8000, color: '#c2410c', label: '8k+' },
] as const;

export const POPULATION_TOTAL_STOPS: readonly PopulationColorStop[] = [
  { value: 0, color: '#f0fdf4', label: '0' },
  { value: 12000, color: '#bbf7d0', label: '12k' },
  { value: 22000, color: '#4ade80', label: '22k' },
  { value: 32000, color: '#22c55e', label: '32k' },
  { value: 45000, color: '#15803d', label: '45k' },
  { value: 60000, color: '#14532d', label: '60k+' },
] as const;

export const POPULATION_DENSITY_LEGEND_TICKS = ['0', '300', '2k', '8k+'] as const;
export const POPULATION_TOTAL_LEGEND_TICKS = ['0', '15k', '35k', '60k+'] as const;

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
    180,
    300,
    1200,
    1000,
    2800,
    2500,
    5200,
    5000,
    8000,
    9000,
    12000,
  ],
  120,
];

export const POPULATION_HEIGHT_EXPR: ExpressionSpecification = [
  'case',
  ['all', ['==', ['get', 'hasPopulation'], true], ['==', ['get', 'meetsFilter'], true]],
  [
    'interpolate',
    ['linear'],
    ['get', 'population'],
    0,
    180,
    15000,
    1500,
    30000,
    3500,
    45000,
    6500,
    60000,
    10000,
  ],
  120,
];
