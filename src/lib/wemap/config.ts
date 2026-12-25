import wemapgl from 'wemap-gl-js';
import type { LanguageCode, ThemeMode } from '@/store/useMapStore';

export interface WeMapStyleItem {
  id: string;
  name: string;
  thumb: string;
  url: string;
  isDark?: boolean;
}

export const CARTO_LIGHT_STYLE_URL =
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
export const CARTO_DARK_STYLE_URL =
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

function makeSvgThumb(
  bg: string,
  water: string,
  park: string,
  roadPrimary: string,
  roadSecondary: string,
  label: string,
  labelColor: string,
): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="64" viewBox="0 0 96 64">
    <rect width="96" height="64" fill="${bg}"/>
    <path d="M0 44 Q24 38 44 48 T96 42 L96 64 L0 64 Z" fill="${water}"/>
    <rect x="6" y="8" width="22" height="18" rx="4" fill="${park}"/>
    <rect x="64" y="10" width="24" height="16" rx="4" fill="${park}"/>
    <path d="M0 24 L96 18" stroke="${roadSecondary}" stroke-width="2.5" fill="none"/>
    <path d="M20 0 L38 64" stroke="${roadSecondary}" stroke-width="2" fill="none"/>
    <path d="M0 36 L52 26 L96 32" stroke="${roadPrimary}" stroke-width="3.2" fill="none"/>
    <path d="M58 0 L50 64" stroke="${roadPrimary}" stroke-width="2.4" fill="none"/>
    <rect x="6" y="44" width="${Math.max(40, label.length * 6.5 + 10)}" height="14" rx="3" fill="${bg}" fill-opacity="0.88"/>
    <text x="11" y="54" font-family="system-ui, sans-serif" font-size="9" font-weight="700" fill="${labelColor}">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * 6 official WeMap GL JS styles using `wemap://` scheme.
 * Uses inline SVG data-URI thumbnails so selector icons never 401/break offline.
 */
export const WEMAP_STYLE_OPTIONS: WeMapStyleItem[] = [
  {
    id: 'osm-bright',
    name: 'OSM Bright',
    url: 'wemap://osm-bright/style.json',
    thumb: makeSvgThumb('#f6f4ef', '#aad3df', '#cfe8c5', '#f59e0b', '#ffffff', 'Bright', '#1e293b'),
  },
  {
    id: 'carto',
    name: 'Carto',
    url: 'wemap://carto/style.json',
    thumb: makeSvgThumb('#f8fafc', '#cfe2f3', '#e2ece9', '#cbd5e1', '#e2e8f0', 'Carto', '#334155'),
  },
  {
    id: 'mapbox-bright',
    name: 'MBox Street',
    url: 'wemap://mapbox-bright/style.json',
    thumb: makeSvgThumb('#eef2f6', '#9dc6e8', '#cde5b7', '#fb923c', '#ffffff', 'Street', '#0f172a'),
  },
  {
    id: 'tomtom',
    name: 'TomTom',
    url: 'wemap://tomtom/style.json',
    thumb: makeSvgThumb('#f3f5f2', '#95c9e3', '#c8e4b6', '#ef4444', '#fde68a', 'TomTom', '#1e293b'),
  },
  {
    id: 'tomtom-night',
    name: 'TomTom Dark',
    url: 'wemap://tomtom-night/style.json',
    thumb: makeSvgThumb('#1e2430', '#16324f', '#1d3a35', '#f59e0b', '#334155', 'Dark', '#f8fafc'),
    isDark: true,
  },
  {
    id: 'osm-liberty',
    name: 'Liberty',
    url: 'wemap://osm-liberty/style.json',
    thumb: makeSvgThumb('#f5f3ec', '#a2cde0', '#d5e6c3', '#e0a96d', '#ffffff', 'Liberty', '#1e293b'),
  },
];

/**
 * Tokenless fallback styles powered by public CartoDB GL styles.
 * Guarantees zero `wemap://` or `apis.wemap.asia` HTTP 401 requests.
 */
export const FALLBACK_STYLE_OPTIONS: WeMapStyleItem[] = [
  {
    id: 'carto-light',
    name: 'Positron Light',
    url: CARTO_LIGHT_STYLE_URL,
    thumb: makeSvgThumb('#f8fafc', '#d5e3ed', '#e5eee8', '#cbd5e1', '#e2e8f0', 'Light', '#1e293b'),
  },
  {
    id: 'carto-dark',
    name: 'Dark Matter',
    url: CARTO_DARK_STYLE_URL,
    thumb: makeSvgThumb('#111827', '#1e293b', '#172826', '#475569', '#334155', 'Dark', '#f1f5f9'),
    isDark: true,
  },
];

export function getWeMapAccessToken(): string {
  return process.env.NEXT_PUBLIC_WEMAP_ACCESS_TOKEN?.trim() ?? '';
}

export function hasWeMapToken(): boolean {
  return getWeMapAccessToken().length > 0;
}

export function getAvailableStyles(useWeMap: boolean = hasWeMapToken()): WeMapStyleItem[] {
  return useWeMap ? WEMAP_STYLE_OPTIONS : FALLBACK_STYLE_OPTIONS;
}

export function resolveMapStyle(
  theme: ThemeMode,
  useWeMap: boolean = hasWeMapToken(),
): WeMapStyleItem {
  if (useWeMap) {
    const id = theme === 'dark' ? 'tomtom-night' : 'osm-bright';
    return WEMAP_STYLE_OPTIONS.find((s) => s.id === id) ?? WEMAP_STYLE_OPTIONS[0];
  }
  const id = theme === 'dark' ? 'carto-dark' : 'carto-light';
  return FALLBACK_STYLE_OPTIONS.find((s) => s.id === id) ?? FALLBACK_STYLE_OPTIONS[0];
}

export function createGeocoderProvider(language: LanguageCode) {
  const token = getWeMapAccessToken();
  if (token) {
    return wemapgl.weGeoCoderProvider({
      version: 2,
      apiKey: token,
    });
  }
  return wemapgl.nominatim({
    params: {
      countrycodes: 'vn',
      'accept-language': language,
    },
  });
}

export function escapeHtml(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
