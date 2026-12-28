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
 * Calibrated for official 2025 Thành phố Huế 40 wards (NQ 1675/NQ-UBTVQH15):
 * density ~8.1..13,067.8 ppl/km², population ~3,760..130,247 people.
 */
export const POPULATION_DENSITY_STOPS: readonly PopulationColorStop[] = [
  { value: 0, color: '#f8fafc', label: '0' },
  { value: 100, color: '#ffedd5', label: '100' },
  { value: 400, color: '#fed7aa', label: '400' },
  { value: 1200, color: '#fb923c', label: '1.2k' },
  { value: 3500, color: '#f97316', label: '3.5k' },
  { value: 8000, color: '#ea580c', label: '8k' },
  { value: 13000, color: '#c2410c', label: '13k+' },
] as const;

export const POPULATION_TOTAL_STOPS: readonly PopulationColorStop[] = [
  { value: 0, color: '#f0fdf4', label: '0' },
  { value: 15000, color: '#bbf7d0', label: '15k' },
  { value: 30000, color: '#4ade80', label: '30k' },
  { value: 50000, color: '#22c55e', label: '50k' },
  { value: 85000, color: '#15803d', label: '85k' },
  { value: 130000, color: '#14532d', label: '130k+' },
] as const;

export const POPULATION_DENSITY_LEGEND_TICKS = ['0', '400', '3.5k', '13k+'] as const;
export const POPULATION_TOTAL_LEGEND_TICKS = ['0', '30k', '75k', '130k+'] as const;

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

export function getPopulationExtrusionColorExpr(
  metricMode: PopulationMetricMode,
  theme: 'light' | 'dark',
): ExpressionSpecification {
  const activeColorExpr =
    metricMode === 'density' ? DENSITY_COLOR_EXPR : POPULATION_COLOR_EXPR;
  return [
    'case',
    ['==', ['get', 'meetsFilter'], true],
    activeColorExpr,
    theme === 'dark' ? '#334155' : '#cbd5e1',
  ];
}

export const DENSITY_HEIGHT_EXPR: ExpressionSpecification = [
  'case',
  ['all', ['==', ['get', 'hasDensity'], true], ['==', ['get', 'meetsFilter'], true]],
  [
    'interpolate',
    ['linear'],
    ['get', 'density'],
    0,
    180,
    400,
    1200,
    1200,
    2800,
    3500,
    5200,
    8000,
    8500,
    13000,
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
    3200,
    50000,
    5400,
    85000,
    8400,
    130000,
    12000,
  ],
  120,
];
