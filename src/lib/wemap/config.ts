import wemapgl from 'wemap-gl-js';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  isPointInProvincePolygon,
  searchMarketEntities,
} from '@/lib/boundaries';
import type { LanguageCode, ThemeMode } from '@/store/useMapStore';
import type { MarketSearchEntry } from '@/types/boundaries';

export type GeocoderProvider = ReturnType<typeof wemapgl.weGeoCoderProvider>;
export type GeocoderFeature = NonNullable<
  Awaited<ReturnType<GeocoderProvider['reverse']>>
>;

export interface ExternalPlaceResult {
  id: string;
  title: string;
  subtitle: string;
  center: [number, number];
  bbox?: [number, number, number, number];
  placeType?: string;
}

export const PUBLIC_NOMINATIM_BASE_URL = 'https://nominatim.openstreetmap.org';

interface NominatimRawItem {
  place_id?: string | number;
  name?: string;
  display_name?: string;
  lat?: string | number;
  lon?: string | number;
  boundingbox?: [string | number, string | number, string | number, string | number];
  type?: string;
  error?: string;
  address?: Record<string, string | undefined>;
  [key: string]: unknown;
}

function parseNominatimBbox(
  boundingbox?: NominatimRawItem['boundingbox'],
): [number, number, number, number] | undefined {
  if (!Array.isArray(boundingbox) || boundingbox.length < 4) return undefined;
  const latMin = Number(boundingbox[0]);
  const latMax = Number(boundingbox[1]);
  const lonMin = Number(boundingbox[2]);
  const lonMax = Number(boundingbox[3]);
  if (
    !Number.isFinite(latMin) ||
    !Number.isFinite(latMax) ||
    !Number.isFinite(lonMin) ||
    !Number.isFinite(lonMax)
  ) {
    return undefined;
  }
  return [lonMin, latMin, lonMax, latMax];
}

function mapNominatimItemToFeature(
  item: NominatimRawItem,
  preferNameForPlaceName: boolean,
): GeocoderFeature | null {
  if (!item || item.error) return null;
  const lon = Number(item.lon);
  const lat = Number(item.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;

  const displayName = typeof item.display_name === 'string' ? item.display_name : '';
  const name = typeof item.name === 'string' ? item.name : '';
  const placeName = preferNameForPlaceName
    ? name || displayName
    : displayName || name;

  return {
    id: String(item.place_id ?? `${lon.toFixed(5)},${lat.toFixed(5)}`),
    place_name: placeName,
    address: displayName || undefined,
    center: [lon, lat],
    bbox: parseNominatimBbox(item.boundingbox),
    place_type: item.type ? [String(item.type)] : [],
    engine: 'nominatim',
    properties: item,
  };
}

/**
 * Custom public OpenStreetMap Nominatim GeocoderProvider for tokenless mode.
 * Avoids `wemapgl.nominatim()`'s default authenticated `apis.wemap.asia` URL
 * and properly forwards `AbortSignal` to `fetch`.
 */
export function createPublicNominatimProvider(
  language: LanguageCode,
  options?: {
    apiUrl?: string;
    fetchImpl?: typeof fetch;
  },
): GeocoderProvider {
  const baseUrl = (options?.apiUrl ?? PUBLIC_NOMINATIM_BASE_URL).replace(/\/+$/, '');
  const fetchFn = options?.fetchImpl ?? fetch;

  return {
    async search(query, searchOpts, signal) {
      const limit = searchOpts?.limit ?? 6;
      const acceptLanguage = searchOpts?.language || language;
      const countries = searchOpts?.countries || 'vn';
      const url = new URL(`${baseUrl}/search`);
      url.searchParams.set('q', query);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('limit', String(limit));
      url.searchParams.set('countrycodes', countries);
      url.searchParams.set('accept-language', acceptLanguage);
      url.searchParams.set('addressdetails', '1');
      if (searchOpts?.viewbox) {
        url.searchParams.set('viewbox', searchOpts.viewbox);
      }
      if (searchOpts?.bounded !== undefined) {
        url.searchParams.set('bounded', String(searchOpts.bounded));
      }
      if (searchOpts?.params) {
        for (const [key, val] of Object.entries(searchOpts.params)) {
          url.searchParams.set(key, String(val));
        }
      }

      const res = await fetchFn(url.toString(), {
        headers: { Accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw new Error(`Nominatim search failed with HTTP ${res.status}`);
      }

      const data = (await res.json()) as unknown;
      if (!Array.isArray(data)) return [];
      const features: GeocoderFeature[] = [];
      for (const raw of data) {
        const mapped = mapNominatimItemToFeature(raw as NominatimRawItem, false);
        if (mapped) features.push(mapped);
      }
      return features;
    },

    async reverse(coords, searchOpts, signal) {
      const acceptLanguage = searchOpts?.language || language;
      const url = new URL(`${baseUrl}/reverse`);
      url.searchParams.set('format', 'jsonv2');
      url.searchParams.set('lat', String(coords[1]));
      url.searchParams.set('lon', String(coords[0]));
      url.searchParams.set('zoom', '18');
      url.searchParams.set('addressdetails', '1');
      url.searchParams.set('accept-language', acceptLanguage);
      if (searchOpts?.params) {
        for (const [key, val] of Object.entries(searchOpts.params)) {
          url.searchParams.set(key, String(val));
        }
      }

      const res = await fetchFn(url.toString(), {
        headers: { Accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw new Error(`Nominatim reverse geocode failed with HTTP ${res.status}`);
      }

      const item = (await res.json()) as NominatimRawItem | null;
      if (!item || item.error) return null;
      return mapNominatimItemToFeature(item, true);
    },
  };
}

export interface WeMapStyleItem {
  id: string;
  name: string;
  thumb: string;
  url: string;
  isDark?: boolean;
}

export const WEMAP_PROXY_STATUS_URL = '/api/wemap/status';
export const WEMAP_PROXY_GEOCODE_BASE_URL = '/api/wemap/geocode-2';
export const CARTO_LIGHT_STYLE_URL =
  'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';
export const CARTO_DARK_STYLE_URL =
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

let weMapProxyEnabled = false;

export function isWeMapProxyEnabled(): boolean {
  return weMapProxyEnabled;
}

export function setWeMapProxyEnabled(enabled: boolean): void {
  weMapProxyEnabled = Boolean(enabled);
}

export function hasWeMapToken(): boolean {
  return weMapProxyEnabled;
}

export async function fetchWeMapProxyStatus(options?: {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
}): Promise<boolean> {
  const fetchFn = options?.fetchImpl ?? fetch;
  try {
    const res = await fetchFn(WEMAP_PROXY_STATUS_URL, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      ...(options?.signal ? { signal: options.signal } : {}),
    });
    if (!res.ok) {
      if (!options?.signal?.aborted) {
        weMapProxyEnabled = false;
      }
      return false;
    }
    const data = (await res.json()) as { enabled?: unknown } | null;
    const enabled = data?.enabled === true;
    if (!options?.signal?.aborted) {
      weMapProxyEnabled = enabled;
    }
    return enabled;
  } catch {
    if (!options?.signal?.aborted) {
      weMapProxyEnabled = false;
    }
    return false;
  }
}

export function getWeMapStyleUrl(styleId: string, origin?: string): string {
  const resolvedOrigin =
    origin !== undefined
      ? origin.replace(/\/+$/, '')
      : typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin.replace(/\/+$/, '')
        : '';
  return `${resolvedOrigin}/api/wemap/styles/${encodeURIComponent(styleId)}/style.json`;
}

function makeSvgThumb(
  bg: string,
  water: string,
  park: string,
  roadPrimary: string,
  roadSecondary: string,
  label: string,
  labelColor: string,
): string {
  const pillWidth = Math.min(72, Math.max(40, label.length * 6.5 + 14));
  const pillX = (80 - pillWidth) / 2;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80">
    <rect width="80" height="80" fill="${bg}"/>
    <path d="M0 52 Q20 44 40 54 T80 48 L80 80 L0 80 Z" fill="${water}"/>
    <rect x="6" y="8" width="20" height="18" rx="4" fill="${park}"/>
    <rect x="52" y="10" width="22" height="16" rx="4" fill="${park}"/>
    <path d="M0 28 L80 20" stroke="${roadSecondary}" stroke-width="2.5" fill="none"/>
    <path d="M18 0 L34 80" stroke="${roadSecondary}" stroke-width="2" fill="none"/>
    <path d="M0 42 L44 30 L80 38" stroke="${roadPrimary}" stroke-width="3.2" fill="none"/>
    <path d="M52 0 L42 80" stroke="${roadPrimary}" stroke-width="2.4" fill="none"/>
    <rect x="${pillX}" y="58" width="${pillWidth}" height="15" rx="4" fill="${bg}" fill-opacity="0.92"/>
    <text x="40" y="69" text-anchor="middle" font-family="system-ui, sans-serif" font-size="9.5" font-weight="700" fill="${labelColor}">${label}</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * 6 official WeMap GL JS styles routed through the same-origin `/api/wemap/styles/*` proxy.
 * Uses inline SVG data-URI thumbnails so selector icons never 401/break offline.
 */
export const WEMAP_STYLE_OPTIONS: WeMapStyleItem[] = [
  {
    id: 'osm-bright',
    name: 'OSM Bright',
    url: getWeMapStyleUrl('osm-bright'),
    thumb: makeSvgThumb('#f6f4ef', '#aad3df', '#cfe8c5', '#f59e0b', '#ffffff', 'Bright', '#1e293b'),
  },
  {
    id: 'carto',
    name: 'Carto',
    url: getWeMapStyleUrl('carto'),
    thumb: makeSvgThumb('#f8fafc', '#cfe2f3', '#e2ece9', '#cbd5e1', '#e2e8f0', 'Carto', '#334155'),
  },
  {
    id: 'mapbox-bright',
    name: 'MBox Street',
    url: getWeMapStyleUrl('mapbox-bright'),
    thumb: makeSvgThumb('#eef2f6', '#9dc6e8', '#cde5b7', '#fb923c', '#ffffff', 'Street', '#0f172a'),
  },
  {
    id: 'tomtom',
    name: 'TomTom',
    url: getWeMapStyleUrl('tomtom'),
    thumb: makeSvgThumb('#f3f5f2', '#95c9e3', '#c8e4b6', '#ef4444', '#fde68a', 'TomTom', '#1e293b'),
  },
  {
    id: 'tomtom-night',
    name: 'TomTom Dark',
    url: getWeMapStyleUrl('tomtom-night'),
    thumb: makeSvgThumb('#1e2430', '#16324f', '#1d3a35', '#f59e0b', '#334155', 'Dark', '#f8fafc'),
    isDark: true,
  },
  {
    id: 'osm-liberty',
    name: 'Liberty',
    url: getWeMapStyleUrl('osm-liberty'),
    thumb: makeSvgThumb('#f5f3ec', '#a2cde0', '#d5e6c3', '#e0a96d', '#ffffff', 'Liberty', '#1e293b'),
  },
];

/**
 * Tokenless fallback styles powered by public CartoDB GL styles.
 * Guarantees zero WeMap HTTP 401/503 requests.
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

interface PeliasRawFeature {
  type?: string;
  geometry?: {
    type?: string;
    coordinates?: number[];
  };
  bbox?: number[];
  properties?: Record<string, unknown>;
}

interface PeliasResponse {
  features?: PeliasRawFeature[];
}

function mapPeliasFeatureToGeocoderFeature(
  feature: PeliasRawFeature | null | undefined,
): GeocoderFeature | null {
  const coords = feature?.geometry?.coordinates;
  if (
    !feature ||
    !Array.isArray(coords) ||
    coords.length < 2 ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return null;
  }

  const props = (feature.properties ?? {}) as Record<string, unknown>;
  const label =
    (typeof props.label === 'string' && props.label.trim()) ||
    (typeof props.name === 'string' && props.name.trim()) ||
    '';
  const id = String(
    props.id ?? props.gid ?? `${coords[0].toFixed(5)},${coords[1].toFixed(5)}`,
  );
  const bbox =
    Array.isArray(feature.bbox) &&
    feature.bbox.length >= 4 &&
    feature.bbox.slice(0, 4).every((n) => Number.isFinite(n))
      ? ([
          feature.bbox[0],
          feature.bbox[1],
          feature.bbox[2],
          feature.bbox[3],
        ] as [number, number, number, number])
      : undefined;
  const placeType =
    typeof props.layer === 'string' && props.layer.trim()
      ? [props.layer.trim()]
      : [];

  return {
    id,
    place_name: label,
    address: label || undefined,
    center: [coords[0], coords[1]],
    bbox,
    place_type: placeType,
    engine: 'pelias',
    properties: props,
    raw: feature,
  };
}

/**
 * Same-origin proxied WeMap Pelias geocoder provider (`/api/wemap/geocode-2`).
 * Never appends `key=` or any client-side token.
 */
export function createProxiedWeMapGeocoderProvider(
  language: LanguageCode,
  options?: {
    baseUrl?: string;
    fetchImpl?: typeof fetch;
  },
): GeocoderProvider {
  const baseUrl = (options?.baseUrl ?? WEMAP_PROXY_GEOCODE_BASE_URL).replace(
    /\/+$/,
    '',
  );
  const fetchFn = options?.fetchImpl ?? fetch;

  return {
    async search(query, searchOpts, signal) {
      const params = new URLSearchParams();
      params.set('text', query);
      params.set('size', String(searchOpts?.limit ?? 6));
      params.set('lang', searchOpts?.language || language);
      params.set('boundary.country', searchOpts?.countries || 'vn');

      if (
        Array.isArray(searchOpts?.proximity) &&
        searchOpts.proximity.length >= 2 &&
        Number.isFinite(searchOpts.proximity[0]) &&
        Number.isFinite(searchOpts.proximity[1])
      ) {
        params.set('location.lon', String(searchOpts.proximity[0]));
        params.set('location.lat', String(searchOpts.proximity[1]));
      }

      if (searchOpts?.viewbox) {
        const parts = searchOpts.viewbox.split(',').map(Number);
        if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
          const [lon1, lat1, lon2, lat2] = parts;
          params.set('bbox.min_lon', String(Math.min(lon1, lon2)));
          params.set('bbox.max_lon', String(Math.max(lon1, lon2)));
          params.set('bbox.min_lat', String(Math.min(lat1, lat2)));
          params.set('bbox.max_lat', String(Math.max(lat1, lat2)));
        }
      }

      if (searchOpts?.params) {
        for (const [paramKey, val] of Object.entries(searchOpts.params)) {
          if (val == null || paramKey === 'key' || paramKey === 'access_token') {
            continue;
          }
          params.set(paramKey, String(val));
        }
      }

      const res = await fetchFn(`${baseUrl}/search?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw new Error(`WeMap proxy search failed with HTTP ${res.status}`);
      }

      const data = (await res.json()) as PeliasResponse | null;
      const features = Array.isArray(data?.features) ? data.features : [];
      const mapped: GeocoderFeature[] = [];
      for (const raw of features) {
        const feature = mapPeliasFeatureToGeocoderFeature(raw);
        if (feature) mapped.push(feature);
      }
      return mapped;
    },

    async reverse(coords, searchOpts, signal) {
      const params = new URLSearchParams();
      params.set('point.lon', String(coords[0]));
      params.set('point.lat', String(coords[1]));
      params.set('lang', searchOpts?.language || language);

      if (searchOpts?.params) {
        for (const [paramKey, val] of Object.entries(searchOpts.params)) {
          if (val == null || paramKey === 'key' || paramKey === 'access_token') {
            continue;
          }
          params.set(paramKey, String(val));
        }
      }

      const res = await fetchFn(`${baseUrl}/reverse?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        ...(signal ? { signal } : {}),
      });
      if (!res.ok) {
        throw new Error(
          `WeMap proxy reverse geocode failed with HTTP ${res.status}`,
        );
      }

      const data = (await res.json()) as PeliasResponse | null;
      const first = Array.isArray(data?.features) ? data.features[0] : null;
      return mapPeliasFeatureToGeocoderFeature(first);
    },
  };
}

export function getAvailableStyles(
  useWeMap: boolean = isWeMapProxyEnabled(),
  origin?: string,
): WeMapStyleItem[] {
  if (!useWeMap) return FALLBACK_STYLE_OPTIONS;
  return WEMAP_STYLE_OPTIONS.map((style) => ({
    ...style,
    url: getWeMapStyleUrl(style.id, origin),
  }));
}

export function resolveMapStyle(
  theme: ThemeMode,
  useWeMap: boolean = isWeMapProxyEnabled(),
  origin?: string,
): WeMapStyleItem {
  if (useWeMap) {
    const styles = getAvailableStyles(true, origin);
    const id = theme === 'dark' ? 'tomtom-night' : 'osm-bright';
    return styles.find((s) => s.id === id) ?? styles[0];
  }
  const id = theme === 'dark' ? 'carto-dark' : 'carto-light';
  return FALLBACK_STYLE_OPTIONS.find((s) => s.id === id) ?? FALLBACK_STYLE_OPTIONS[0];
}

export function createGeocoderProvider(language: LanguageCode): GeocoderProvider {
  if (isWeMapProxyEnabled()) {
    return createProxiedWeMapGeocoderProvider(language);
  }
  return createPublicNominatimProvider(language);
}

function normalizeTextForCompare(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function isPointInProvinceBbox(
  coords: [number, number],
  bbox: [number, number, number, number] = ACTIVE_PROVINCE.bbox,
  marginDeg = 0.005,
): boolean {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  const [lng, lat] = coords;
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return false;
  const [minLng, minLat, maxLng, maxLat] = bbox;
  if (
    !Number.isFinite(minLng) ||
    !Number.isFinite(minLat) ||
    !Number.isFinite(maxLng) ||
    !Number.isFinite(maxLat)
  ) {
    return false;
  }
  return (
    lng >= minLng - marginDeg &&
    lng <= maxLng + marginDeg &&
    lat >= minLat - marginDeg &&
    lat <= maxLat + marginDeg
  );
}

export function formatGeocoderLabel(
  feature: GeocoderFeature,
): { title: string; subtitle: string } {
  const props = feature.properties as Record<string, unknown> | undefined;
  const rawName = typeof props?.name === 'string' ? props.name.trim() : '';
  const propDisplayName =
    typeof props?.display_name === 'string' ? props.display_name.trim() : '';
  const rawAddress =
    typeof feature.address === 'string' ? feature.address.trim() : '';
  const rawPlaceName =
    typeof feature.place_name === 'string' ? feature.place_name.trim() : '';

  const displayName = rawAddress || propDisplayName || rawPlaceName;
  const cleanPlaceName = rawPlaceName.split(' — ')[0]?.trim() ?? '';

  let title = rawName;
  if (!title) {
    const source = rawAddress || propDisplayName || cleanPlaceName;
    title = source.split(',')[0]?.trim() || cleanPlaceName || displayName;
  }

  const subtitle = displayName && displayName !== title ? displayName : '';
  return { title, subtitle };
}

function buildShortAddress(subtitle: string, title: string): string {
  let result = subtitle.trim();
  if (!result) return '';

  const trimmedTitle = title.trim();
  if (
    trimmedTitle &&
    result.toLowerCase().startsWith(`${trimmedTitle.toLowerCase()},`)
  ) {
    result = result.slice(trimmedTitle.length + 1).trim();
  }

  // Strip trailing country label and postal code if present
  result = result.replace(/,\s*(Việt Nam|Vietnam)\s*$/i, '').trim();
  result = result.replace(/,\s*\d{5,6}\s*$/, '').trim();
  result = result.replace(/,\s*(Việt Nam|Vietnam)\s*$/i, '').trim();
  result = result.replace(/^,\s*|,\s*$/g, '').trim();

  return result || subtitle.trim();
}

export interface BoundedHueGeocoderOptions {
  fallbackProvider?: GeocoderProvider | null;
  isInProvince?: (coords: [number, number]) => Promise<boolean> | boolean;
}

function isAbortError(err: unknown): boolean {
  return err instanceof Error && err.name === 'AbortError';
}

function queryMentionsHue(query: string): boolean {
  const normalized = normalizeTextForCompare(query);
  return /(^|[\s,.-])hue($|[\s,.-])/.test(normalized);
}

async function defaultIsPointInHueProvince(
  coords: [number, number],
): Promise<boolean> {
  if (!isPointInProvinceBbox(coords)) return false;
  const inPolygon = await isPointInProvincePolygon(coords);
  return inPolygon ?? true;
}

async function filterAndEnrichHueFeatures(
  features: GeocoderFeature[],
  checkInProvince: (coords: [number, number]) => Promise<boolean> | boolean,
): Promise<GeocoderFeature[]> {
  if (!Array.isArray(features) || features.length === 0) return [];

  const filtered: GeocoderFeature[] = [];
  for (const feature of features) {
    if (!feature || !Array.isArray(feature.center) || feature.center.length < 2) {
      continue;
    }
    const inside = await checkInProvince(feature.center);
    if (!inside) continue;

    const { title, subtitle } = formatGeocoderLabel(feature);
    const shortAddress = subtitle ? buildShortAddress(subtitle, title) : '';
    const shouldEnrich =
      title.length > 0 &&
      shortAddress.length > 0 &&
      !normalizeTextForCompare(title).includes(
        normalizeTextForCompare(shortAddress),
      );

    const enrichedPlaceName = shouldEnrich
      ? `${title} — ${shortAddress}`
      : feature.place_name;

    const normalizedTitle = normalizeTextForCompare(title || enrichedPlaceName);
    const [lng, lat] = feature.center;
    const isDuplicate = filtered.some((existing) => {
      const existingTitle = normalizeTextForCompare(
        formatGeocoderLabel(existing).title || existing.place_name,
      );
      return (
        existingTitle === normalizedTitle &&
        Math.abs(existing.center[0] - lng) <= 0.0002 &&
        Math.abs(existing.center[1] - lat) <= 0.0002
      );
    });
    if (isDuplicate) continue;

    filtered.push({
      ...feature,
      place_name: enrichedPlaceName,
    });
  }
  return filtered;
}

async function queryProviderForHue(
  provider: GeocoderProvider,
  query: string,
  viewbox: string,
  language: LanguageCode,
  checkInProvince: (coords: [number, number]) => Promise<boolean> | boolean,
  searchOpts?: Parameters<GeocoderProvider['search']>[1],
  signal?: AbortSignal | null,
): Promise<{ features: GeocoderFeature[]; aborted: boolean }> {
  if (signal?.aborted) {
    return { features: [], aborted: true };
  }

  let primaryRaw: GeocoderFeature[] = [];
  let primaryFailed = false;
  try {
    primaryRaw = await provider.search(
      query,
      {
        ...searchOpts,
        viewbox,
        bounded: 1,
        countries: 'vn',
        language: searchOpts?.language || language,
      },
      signal,
    );
  } catch (err) {
    if (isAbortError(err) || signal?.aborted) {
      return { features: [], aborted: true };
    }
    primaryFailed = true;
  }

  if (signal?.aborted) {
    return { features: [], aborted: true };
  }

  const primaryFiltered = await filterAndEnrichHueFeatures(
    primaryRaw,
    checkInProvince,
  );
  if (primaryFiltered.length > 0) {
    return { features: primaryFiltered, aborted: false };
  }

  // If the bounded search returned nothing (and the provider itself didn't fail),
  // retry once with ", Huế" (unbounded on the API side) and strictly filter to Huế.
  const trimmed = query.trim();
  if (!primaryFailed && trimmed.length >= 2 && !queryMentionsHue(trimmed)) {
    try {
      const retryRaw = await provider.search(
        `${trimmed}, Huế`,
        {
          ...searchOpts,
          viewbox,
          bounded: 0,
          countries: 'vn',
          language: searchOpts?.language || language,
        },
        signal,
      );
      if (signal?.aborted) {
        return { features: [], aborted: true };
      }
      const retryFiltered = await filterAndEnrichHueFeatures(
        retryRaw,
        checkInProvince,
      );
      return { features: retryFiltered, aborted: false };
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) {
        return { features: [], aborted: true };
      }
    }
  }

  return { features: [], aborted: false };
}

export function createBoundedHueGeocoderProvider(
  language: LanguageCode,
  innerProvider?: GeocoderProvider,
  options?: BoundedHueGeocoderOptions,
): GeocoderProvider {
  const provider = innerProvider ?? createGeocoderProvider(language);
  const fallbackProvider =
    options?.fallbackProvider !== undefined
      ? options.fallbackProvider
      : !innerProvider && isWeMapProxyEnabled()
        ? createPublicNominatimProvider(language)
        : null;
  const checkInProvince = options?.isInProvince ?? defaultIsPointInHueProvince;
  const viewbox = ACTIVE_PROVINCE.bbox.join(',');

  return {
    async search(query, searchOpts, signal) {
      const trimmed = query.trim();
      if (!trimmed) return [];

      const primaryResult = await queryProviderForHue(
        provider,
        trimmed,
        viewbox,
        language,
        checkInProvince,
        searchOpts,
        signal,
      );
      if (primaryResult.aborted || primaryResult.features.length > 0) {
        return primaryResult.features;
      }

      if (fallbackProvider && !signal?.aborted) {
        const fallbackResult = await queryProviderForHue(
          fallbackProvider,
          trimmed,
          viewbox,
          language,
          checkInProvince,
          searchOpts,
          signal,
        );
        return fallbackResult.features;
      }

      return [];
    },

    async reverse(coords, searchOpts, signal) {
      try {
        const result = await provider.reverse(coords, searchOpts, signal);
        if (result) return result;
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return null;
      }

      if (fallbackProvider && !signal?.aborted) {
        try {
          return await fallbackProvider.reverse(coords, searchOpts, signal);
        } catch {
          return null;
        }
      }

      return null;
    },
  };
}

function mapLocalEntryToGeocoderFeature(
  entry: MarketSearchEntry,
  language: LanguageCode,
): GeocoderFeature {
  const title =
    language === 'en' && entry.nameEn ? entry.nameEn : entry.name;
  const subtitle = entry.subtitle?.trim() ?? '';
  const placeName = subtitle ? `${title} — ${subtitle}` : title;

  return {
    id: `local-${entry.entityType}-${entry.code}`,
    place_name: placeName,
    address: subtitle || title,
    center: entry.center,
    bbox: entry.bbox,
    place_type: [entry.entityType],
    engine: 'local-hue',
    properties: {
      name: title,
      display_name: subtitle ? `${title}, ${subtitle}` : title,
      entityType: entry.entityType,
      code: entry.code,
      source: 'local',
    },
  };
}

function isDuplicateRoutingFeature(
  candidate: GeocoderFeature,
  existingList: GeocoderFeature[],
): boolean {
  const candidateTitle = normalizeTextForCompare(
    formatGeocoderLabel(candidate).title || candidate.place_name,
  );
  if (!candidateTitle) return false;
  const [cLng, cLat] = candidate.center;

  return existingList.some((existing) => {
    const [eLng, eLat] = existing.center;
    if (Math.abs(cLng - eLng) > 0.0004 || Math.abs(cLat - eLat) > 0.0004) {
      return false;
    }
    const existingTitle = normalizeTextForCompare(
      formatGeocoderLabel(existing).title || existing.place_name,
    );
    return (
      existingTitle === candidateTitle ||
      existingTitle.includes(candidateTitle) ||
      candidateTitle.includes(existingTitle)
    );
  });
}

export interface HueRoutingGeocoderOptions extends BoundedHueGeocoderOptions {
  externalProvider?: GeocoderProvider;
  localSearch?: (
    query: string,
    limit: number,
  ) => Promise<MarketSearchEntry[]>;
}

/**
 * Combined Thành phố Huế geocoder for `WeRouting`:
 * searches local 6-layer entities first (wards, POIs, companies, roads),
 * then appends deduplicated external Hue places from the upgraded geocoder.
 */
export function createHueRoutingGeocoderProvider(
  language: LanguageCode,
  options?: HueRoutingGeocoderOptions,
): GeocoderProvider {
  const boundedExternal = createBoundedHueGeocoderProvider(
    language,
    options?.externalProvider,
    {
      fallbackProvider: options?.fallbackProvider,
      isInProvince: options?.isInProvince,
    },
  );
  const runLocalSearch =
    options?.localSearch ??
    ((q: string, limit: number) =>
      searchMarketEntities(q, {
        limit,
        entityTypes: ['ward', 'poi', 'company', 'road'],
      }));

  return {
    async search(query, searchOpts, signal) {
      const trimmed = query.trim();
      if (!trimmed || signal?.aborted) return [];

      const maxTotal = Math.max(searchOpts?.limit ?? 8, 6);
      const localLimit = Math.min(5, maxTotal);

      const localPromise = runLocalSearch(trimmed, localLimit).catch(
        () => [] as MarketSearchEntry[],
      );
      const externalPromise =
        trimmed.length >= 2
          ? boundedExternal
              .search(trimmed, { ...searchOpts, limit: 6 }, signal)
              .catch(() => [] as GeocoderFeature[])
          : Promise.resolve([] as GeocoderFeature[]);

      const [localEntries, externalFeatures] = await Promise.all([
        localPromise,
        externalPromise,
      ]);

      if (signal?.aborted) return [];

      const combined: GeocoderFeature[] = localEntries.map((entry) =>
        mapLocalEntryToGeocoderFeature(entry, language),
      );

      for (const ext of externalFeatures) {
        if (combined.length >= maxTotal) break;
        if (isDuplicateRoutingFeature(ext, combined)) continue;
        combined.push(ext);
      }

      return combined.slice(0, maxTotal);
    },

    async reverse(coords, searchOpts, signal) {
      return boundedExternal.reverse(coords, searchOpts, signal);
    },
  };
}

export async function searchHueExternalPlaces(
  query: string,
  language: LanguageCode,
  signal?: AbortSignal,
  options?: { limit?: number; provider?: GeocoderProvider },
): Promise<ExternalPlaceResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) return [];

  const boundedProvider = createBoundedHueGeocoderProvider(
    language,
    options?.provider,
  );
  const features = await boundedProvider.search(
    trimmed,
    { limit: options?.limit ?? 5, language },
    signal,
  );

  const results: ExternalPlaceResult[] = [];
  for (const feature of features) {
    if (!feature || !Array.isArray(feature.center) || feature.center.length < 2) {
      continue;
    }
    const { title, subtitle } = formatGeocoderLabel(feature);
    if (!title) continue;

    const normalizedTitle = normalizeTextForCompare(title);
    const [lng, lat] = feature.center;
    const isDuplicate = results.some(
      (existing) =>
        normalizeTextForCompare(existing.title) === normalizedTitle &&
        Math.abs(existing.center[0] - lng) <= 0.0002 &&
        Math.abs(existing.center[1] - lat) <= 0.0002,
    );
    if (isDuplicate) continue;

    results.push({
      id: String(feature.id ?? `${lng.toFixed(5)},${lat.toFixed(5)}`),
      title,
      subtitle,
      center: [lng, lat],
      bbox: feature.bbox,
      placeType: feature.place_type?.[0],
    });
  }

  return results;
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
