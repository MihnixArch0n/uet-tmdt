import {
  createGeocoderProvider,
  type GeocoderFeature,
  type GeocoderProvider,
} from '@/lib/wemap/config';
import type { LanguageCode } from '@/store/useMapStore';

export type ReverseGeocodeResult =
  | { status: 'resolved'; address: string }
  | { status: 'fallback'; address: null };

export const REVERSE_GEOCODE_CACHE_MAX_SIZE = 100;
export const DEFAULT_REVERSE_GEOCODE_TIMEOUT_MS = 4000;

const reverseGeocodeCache = new Map<string, string>();

const COUNTRY_SEGMENT_RE = /^(việt nam|vietnam|vn)$/i;
const POSTAL_CODE_SEGMENT_RE = /^\d{5,6}$/;

function isValidCoordinates(coords: [number, number]): boolean {
  return (
    Array.isArray(coords) &&
    coords.length >= 2 &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    coords[0] >= -180 &&
    coords[0] <= 180 &&
    coords[1] >= -90 &&
    coords[1] <= 90
  );
}

function cleanAddressParts(parts: Array<string | undefined | null>): string | null {
  const seen = new Set<string>();
  const cleaned: string[] = [];

  for (const raw of parts) {
    if (typeof raw !== 'string') continue;
    const part = raw.trim();
    if (!part) continue;
    if (COUNTRY_SEGMENT_RE.test(part)) continue;
    if (POSTAL_CODE_SEGMENT_RE.test(part)) continue;
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(part);
  }

  return cleaned.length > 0 ? cleaned.join(', ') : null;
}

function buildStructuredAddress(
  rawAddressObj: unknown,
): string | null {
  if (!rawAddressObj || typeof rawAddressObj !== 'object' || Array.isArray(rawAddressObj)) {
    return null;
  }
  const addr = rawAddressObj as Record<string, unknown>;
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = addr[key];
      if (typeof value === 'string' && value.trim()) {
        return value.trim();
      }
    }
    return undefined;
  };

  const houseNumber = pick('house_number');
  const road = pick('road');
  const streetLine =
    houseNumber && road ? `${houseNumber} ${road}` : road ?? houseNumber;

  const locality = pick(
    'suburb',
    'quarter',
    'neighbourhood',
    'hamlet',
    'village',
  );
  const district = pick('city_district', 'town', 'county');
  const cityOrState = pick('city', 'state');

  return cleanAddressParts([streetLine, locality, district, cityOrState]);
}

function normalizeDisplayString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return cleanAddressParts(trimmed.split(','));
}

/**
 * Normalizes a WeMap v2 or Nominatim `GeocoderFeature` into a human-readable address.
 * Always prefers `feature.address` (since WeMap v2 & Nominatim put `item.name` in
 * `place_name`), falling back to structured `properties.address` and finally
 * `feature.place_name` when `address` is absent or empty.
 */
export function formatGeocoderFeatureAddress(
  feature: GeocoderFeature | null | undefined,
): string | null {
  if (!feature) return null;

  const fromAddress = normalizeDisplayString(feature.address);
  if (fromAddress) return fromAddress;

  const fromStructured = buildStructuredAddress(feature.properties?.address);
  if (fromStructured) return fromStructured;

  return normalizeDisplayString(feature.place_name);
}

function buildCacheKey(coords: [number, number], language: LanguageCode): string {
  return `${language}:${coords[0].toFixed(4)},${coords[1].toFixed(4)}`;
}

function getCachedAddress(key: string): string | null {
  const existing = reverseGeocodeCache.get(key);
  if (!existing) return null;
  // Refresh insertion order for simple LRU eviction.
  reverseGeocodeCache.delete(key);
  reverseGeocodeCache.set(key, existing);
  return existing;
}

function setCachedAddress(key: string, address: string): void {
  if (reverseGeocodeCache.has(key)) {
    reverseGeocodeCache.delete(key);
  } else if (reverseGeocodeCache.size >= REVERSE_GEOCODE_CACHE_MAX_SIZE) {
    const oldestKey = reverseGeocodeCache.keys().next().value;
    if (oldestKey !== undefined) {
      reverseGeocodeCache.delete(oldestKey);
    }
  }
  reverseGeocodeCache.set(key, address);
}

/**
 * Clears the in-memory reverse geocoding cache (intended for tests).
 */
export function clearReverseGeocodeCache(): void {
  reverseGeocodeCache.clear();
}

/**
 * Reverse geocodes `[lng, lat]` coordinates with LRU caching, timeout, and
 * AbortSignal cancellation. Never throws — returns `{ status: 'fallback', address: null }`
 * on invalid coords, abort, timeout, HTTP error, or empty results without caching failures.
 */
export async function reverseGeocodeCoordinates(
  coords: [number, number],
  options: {
    language: LanguageCode;
    signal?: AbortSignal;
    timeoutMs?: number;
    provider?: GeocoderProvider;
  },
): Promise<ReverseGeocodeResult> {
  if (!isValidCoordinates(coords)) {
    return { status: 'fallback', address: null };
  }

  const cacheKey = buildCacheKey(coords, options.language);
  const cached = getCachedAddress(cacheKey);
  if (cached) {
    return { status: 'resolved', address: cached };
  }

  if (options.signal?.aborted) {
    return { status: 'fallback', address: null };
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_REVERSE_GEOCODE_TIMEOUT_MS;
  const controller = new AbortController();
  const provider = options.provider ?? createGeocoderProvider(options.language);

  const onCallerAbort = () => {
    controller.abort();
  };
  if (options.signal) {
    options.signal.addEventListener('abort', onCallerAbort, { once: true });
  }

  let abortReject: (() => void) | null = null;
  const abortPromise = new Promise<null>((_, reject) => {
    abortReject = () => reject(new DOMException('Aborted', 'AbortError'));
  });
  controller.signal.addEventListener(
    'abort',
    () => {
      abortReject?.();
    },
    { once: true },
  );

  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const feature = await Promise.race([
      provider.reverse(coords, { language: options.language }, controller.signal),
      abortPromise,
    ]);
    if (controller.signal.aborted) {
      return { status: 'fallback', address: null };
    }
    const formatted = formatGeocoderFeatureAddress(feature);
    if (!formatted) {
      return { status: 'fallback', address: null };
    }
    setCachedAddress(cacheKey, formatted);
    return { status: 'resolved', address: formatted };
  } catch {
    return { status: 'fallback', address: null };
  } finally {
    clearTimeout(timeoutId);
    if (options.signal) {
      options.signal.removeEventListener('abort', onCallerAbort);
    }
  }
}
