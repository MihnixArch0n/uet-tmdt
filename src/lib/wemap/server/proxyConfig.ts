export const WEMAP_UPSTREAM_BASE = 'https://apis.wemap.asia/v2';

export const ALLOWED_STYLE_IDS = new Set([
  'osm-bright',
  'carto',
  'mapbox-bright',
  'tomtom',
  'tomtom-night',
  'osm-liberty',
]);

export const ALLOWED_TILESETS = new Set(['vietnam', 'natural-earth']);

export type WeMapProxyKind =
  | 'style'
  | 'sprite'
  | 'tilejson'
  | 'tile'
  | 'font'
  | 'geocode'
  | 'route';

export type WeMapRateLimitTier = 'tile' | 'api';

export interface ValidatedProxyTarget {
  ok: true;
  kind: WeMapProxyKind;
  tier: WeMapRateLimitTier;
  segments: string[];
  query: URLSearchParams;
  cacheControl: string;
  contentType: string;
}

export interface RejectedProxyTarget {
  ok: false;
  status: 400 | 404;
  code: 'INVALID_PATH' | 'DISALLOWED_PATH' | 'INVALID_PARAMS';
  message: string;
}

export type ProxyPathValidationResult =
  | ValidatedProxyTarget
  | RejectedProxyTarget;

const SPRITE_FILE_REGEX = /^sprite(@2x)?\.(json|png)$/;
const TILEJSON_FILE_REGEX = /^(vietnam|natural-earth)\.json$/;
const NON_NEG_INT_REGEX = /^\d+$/;
const PBF_TILE_FILE_REGEX = /^(\d+)\.pbf$/;
const FONTSTACK_REGEX = /^[A-Za-z0-9 ,._+-]+$/;
const FONT_RANGE_REGEX = /^(\d+)-(\d+)\.pbf$/;
const FORBIDDEN_SEGMENT_TOKEN_REGEX = /(?:%2f|%5c|%2e)/i;

const CACHE_STYLE_OR_TILEJSON =
  'public, max-age=300, s-maxage=3600, stale-while-revalidate=86400';
const CACHE_STATIC_ASSET =
  'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';
const CACHE_GEOCODE = 'private, max-age=60';
const CACHE_ROUTE = 'no-store';

const ALLOWED_ROUTE_PROFILES = new Set(['car', 'motorcycle', 'bike', 'foot']);
const ALLOWED_LOCALES = new Set(['vi', 'en']);
const ALLOWED_BOOLEANS = new Set(['true', 'false']);

const GEOCODE_SIMPLE_OPTIONAL_PARAMS = [
  'boundary.country',
  'lang',
  'layers',
  'sources',
] as const;

const MAX_GEOCODE_TEXT_LENGTH = 200;
const MAX_GEOCODE_SIMPLE_PARAM_LENGTH = 100;
const MAX_ROUTE_POINTS = 10;
const MIN_ROUTE_POINTS = 2;
const MAX_FONTSTACK_LENGTH = 200;

/**
 * Reads the server-only WeMap access token from environment variables.
 * Intentionally never reads any client-exposed public token env var.
 */
export function getServerWeMapToken(): string {
  return process.env.WEMAP_ACCESS_TOKEN?.trim() ?? '';
}

export function isServerWeMapEnabled(): boolean {
  return getServerWeMapToken().length > 0;
}

function hasUnsafeSegment(segment: string): boolean {
  if (!segment) return true;
  if (segment.includes('..')) return true;
  if (segment.includes('\0')) return true;
  if (segment.includes('/')) return true;
  if (segment.includes('\\')) return true;
  if (FORBIDDEN_SEGMENT_TOKEN_REGEX.test(segment)) return true;
  return false;
}

function parseFiniteInRange(
  raw: string,
  min: number,
  max: number,
): number | null {
  if (!raw || raw.trim() !== raw) return null;
  const num = Number(raw);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function parseIntInRange(raw: string, min: number, max: number): number | null {
  if (!NON_NEG_INT_REGEX.test(raw)) return null;
  const num = Number(raw);
  if (!Number.isSafeInteger(num) || num < min || num > max) return null;
  return num;
}

function parseRoutePoint(raw: string): string | null {
  const parts = raw.split(',');
  if (parts.length !== 2) return null;
  const lat = parseFiniteInRange(parts[0].trim(), -90, 90);
  const lng = parseFiniteInRange(parts[1].trim(), -180, 180);
  if (lat === null || lng === null) return null;
  return `${lat},${lng}`;
}

function validateGeocodeSearchParams(
  searchParams: URLSearchParams,
): { ok: true; query: URLSearchParams } | RejectedProxyTarget {
  const rawText = searchParams.get('text')?.trim() ?? '';
  if (!rawText || rawText.length > MAX_GEOCODE_TEXT_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'Geocode search requires a non-empty text parameter (<= 200 chars).',
    };
  }

  const query = new URLSearchParams();
  query.set('text', rawText);

  const rawSize = searchParams.get('size');
  if (rawSize !== null) {
    const size = parseIntInRange(rawSize.trim(), 1, 20);
    if (size === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Geocode search size must be an integer between 1 and 20.',
      };
    }
    query.set('size', String(size));
  }

  const lonParams = ['location.lon', 'bbox.min_lon', 'bbox.max_lon'] as const;
  for (const key of lonParams) {
    const raw = searchParams.get(key);
    if (raw === null) continue;
    const val = parseFiniteInRange(raw.trim(), -180, 180);
    if (val === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: `Invalid longitude parameter: ${key}.`,
      };
    }
    query.set(key, String(val));
  }

  const latParams = ['location.lat', 'bbox.min_lat', 'bbox.max_lat'] as const;
  for (const key of latParams) {
    const raw = searchParams.get(key);
    if (raw === null) continue;
    const val = parseFiniteInRange(raw.trim(), -90, 90);
    if (val === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: `Invalid latitude parameter: ${key}.`,
      };
    }
    query.set(key, String(val));
  }

  for (const key of GEOCODE_SIMPLE_OPTIONAL_PARAMS) {
    const raw = searchParams.get(key)?.trim();
    if (!raw) continue;
    if (raw.length > MAX_GEOCODE_SIMPLE_PARAM_LENGTH) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: `Parameter ${key} exceeds maximum allowed length.`,
      };
    }
    query.set(key, raw);
  }

  return { ok: true, query };
}

function validateGeocodeReverseParams(
  searchParams: URLSearchParams,
): { ok: true; query: URLSearchParams } | RejectedProxyTarget {
  const rawLon = searchParams.get('point.lon');
  const rawLat = searchParams.get('point.lat');
  if (rawLon === null || rawLat === null) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'Geocode reverse requires point.lon and point.lat parameters.',
    };
  }

  const lon = parseFiniteInRange(rawLon.trim(), -180, 180);
  const lat = parseFiniteInRange(rawLat.trim(), -90, 90);
  if (lon === null || lat === null) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'point.lon must be in [-180, 180] and point.lat in [-90, 90].',
    };
  }

  const query = new URLSearchParams();
  query.set('point.lon', String(lon));
  query.set('point.lat', String(lat));

  const rawSize = searchParams.get('size');
  if (rawSize !== null) {
    const size = parseIntInRange(rawSize.trim(), 1, 10);
    if (size === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Geocode reverse size must be an integer between 1 and 10.',
      };
    }
    query.set('size', String(size));
  }

  for (const key of GEOCODE_SIMPLE_OPTIONAL_PARAMS) {
    const raw = searchParams.get(key)?.trim();
    if (!raw) continue;
    if (raw.length > MAX_GEOCODE_SIMPLE_PARAM_LENGTH) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: `Parameter ${key} exceeds maximum allowed length.`,
      };
    }
    query.set(key, raw);
  }

  return { ok: true, query };
}

function validateRouteParams(
  searchParams: URLSearchParams,
): { ok: true; query: URLSearchParams } | RejectedProxyTarget {
  const rawPoints = searchParams.getAll('point');
  if (rawPoints.length < MIN_ROUTE_POINTS || rawPoints.length > MAX_ROUTE_POINTS) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: `Routing requires between ${MIN_ROUTE_POINTS} and ${MAX_ROUTE_POINTS} point parameters.`,
    };
  }

  const normalizedPoints: string[] = [];
  for (const rawPoint of rawPoints) {
    const parsed = parseRoutePoint(rawPoint.trim());
    if (!parsed) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Each point parameter must be a valid "lat,lng" coordinate.',
      };
    }
    normalizedPoints.push(parsed);
  }

  const query = new URLSearchParams();
  for (const point of normalizedPoints) {
    query.append('point', point);
  }

  const rawProfile = searchParams.get('profile')?.trim() ?? 'car';
  if (!ALLOWED_ROUTE_PROFILES.has(rawProfile)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'Unsupported routing profile.',
    };
  }
  query.set('profile', rawProfile);

  const rawLocale = searchParams.get('locale')?.trim();
  if (rawLocale !== undefined) {
    if (!ALLOWED_LOCALES.has(rawLocale)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'locale must be either "vi" or "en".',
      };
    }
    query.set('locale', rawLocale);
  }

  for (const boolKey of ['elevation', 'instructions', 'points_encoded'] as const) {
    const raw = searchParams.get(boolKey)?.trim();
    if (raw === undefined) continue;
    if (!ALLOWED_BOOLEANS.has(raw)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: `${boolKey} must be "true" or "false".`,
      };
    }
    query.set(boolKey, raw);
  }

  const rawAlgorithm = searchParams.get('algorithm')?.trim();
  if (rawAlgorithm !== undefined) {
    if (rawAlgorithm !== 'alternative_route') {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Only algorithm=alternative_route is supported.',
      };
    }
    query.set('algorithm', rawAlgorithm);
  }

  const rawMaxPaths = searchParams.get('alternative_route.max_paths')?.trim();
  if (rawMaxPaths !== undefined) {
    const maxPaths = parseIntInRange(rawMaxPaths, 1, 5);
    if (maxPaths === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'alternative_route.max_paths must be an integer between 1 and 5.',
      };
    }
    query.set('alternative_route.max_paths', String(maxPaths));
  }

  return { ok: true, query };
}

/**
 * Strictly classifies and validates proxy path segments and query parameters
 * against an explicit allowlist of WeMap v2 routes.
 */
export function classifyAndValidateProxyPath(
  rawSegments: string[],
  searchParams: URLSearchParams,
): ProxyPathValidationResult {
  if (!Array.isArray(rawSegments) || rawSegments.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PATH',
      message: 'Proxy path must not be empty.',
    };
  }

  for (const segment of rawSegments) {
    if (typeof segment !== 'string' || hasUnsafeSegment(segment)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PATH',
        message: 'Proxy path contains invalid or forbidden characters.',
      };
    }
  }

  // 1 & 2. Styles & Sprites: /styles/{styleId}/style.json | /styles/{styleId}/sprite(@2x)?.(json|png)
  if (rawSegments.length === 3 && rawSegments[0] === 'styles') {
    const [, styleId, file] = rawSegments;
    if (ALLOWED_STYLE_IDS.has(styleId)) {
      if (file === 'style.json') {
        return {
          ok: true,
          kind: 'style',
          tier: 'tile',
          segments: rawSegments,
          query: new URLSearchParams(),
          cacheControl: CACHE_STYLE_OR_TILEJSON,
          contentType: 'application/json; charset=utf-8',
        };
      }
      if (SPRITE_FILE_REGEX.test(file)) {
        return {
          ok: true,
          kind: 'sprite',
          tier: 'tile',
          segments: rawSegments,
          query: new URLSearchParams(),
          cacheControl: CACHE_STATIC_ASSET,
          contentType: file.endsWith('.png')
            ? 'image/png'
            : 'application/json; charset=utf-8',
        };
      }
    }
  }

  // 3. TileJSON: /data/(vietnam|natural-earth).json
  if (
    rawSegments.length === 2 &&
    rawSegments[0] === 'data' &&
    TILEJSON_FILE_REGEX.test(rawSegments[1])
  ) {
    return {
      ok: true,
      kind: 'tilejson',
      tier: 'tile',
      segments: rawSegments,
      query: new URLSearchParams(),
      cacheControl: CACHE_STYLE_OR_TILEJSON,
      contentType: 'application/json; charset=utf-8',
    };
  }

  // 4. Vector tiles: /data/{tileset}/{z}/{x}/{y}.pbf
  if (rawSegments.length === 5 && rawSegments[0] === 'data') {
    const [, tileset, zStr, xStr, yFile] = rawSegments;
    if (
      ALLOWED_TILESETS.has(tileset) &&
      NON_NEG_INT_REGEX.test(zStr) &&
      NON_NEG_INT_REGEX.test(xStr) &&
      PBF_TILE_FILE_REGEX.test(yFile)
    ) {
      const z = parseIntInRange(zStr, 0, 22);
      const x = Number(xStr);
      const yMatch = yFile.match(PBF_TILE_FILE_REGEX);
      const y = yMatch ? Number(yMatch[1]) : NaN;
      if (
        z !== null &&
        Number.isSafeInteger(x) &&
        x >= 0 &&
        Number.isSafeInteger(y) &&
        y >= 0
      ) {
        return {
          ok: true,
          kind: 'tile',
          tier: 'tile',
          segments: rawSegments,
          query: new URLSearchParams(),
          cacheControl: CACHE_STATIC_ASSET,
          contentType: 'application/x-protobuf',
        };
      }
    }
  }

  // 5. Font glyph PBFs: /fonts/{fontstack}/{range}.pbf
  if (rawSegments.length === 3 && rawSegments[0] === 'fonts') {
    const [, fontstack, rangeFile] = rawSegments;
    const rangeMatch = rangeFile.match(FONT_RANGE_REGEX);
    if (
      fontstack.length >= 1 &&
      fontstack.length <= MAX_FONTSTACK_LENGTH &&
      FONTSTACK_REGEX.test(fontstack) &&
      rangeMatch
    ) {
      return {
        ok: true,
        kind: 'font',
        tier: 'tile',
        segments: rawSegments,
        query: new URLSearchParams(),
        cacheControl: CACHE_STATIC_ASSET,
        contentType: 'application/x-protobuf',
      };
    }
  }

  // 6. Geocoding: /geocode-2/search | /geocode-2/reverse
  if (rawSegments.length === 2 && rawSegments[0] === 'geocode-2') {
    const op = rawSegments[1];
    if (op === 'search') {
      const validated = validateGeocodeSearchParams(searchParams);
      if (!validated.ok) return validated;
      return {
        ok: true,
        kind: 'geocode',
        tier: 'api',
        segments: rawSegments,
        query: validated.query,
        cacheControl: CACHE_GEOCODE,
        contentType: 'application/json; charset=utf-8',
      };
    }
    if (op === 'reverse') {
      const validated = validateGeocodeReverseParams(searchParams);
      if (!validated.ok) return validated;
      return {
        ok: true,
        kind: 'geocode',
        tier: 'api',
        segments: rawSegments,
        query: validated.query,
        cacheControl: CACHE_GEOCODE,
        contentType: 'application/json; charset=utf-8',
      };
    }
  }

  // 7. Routing: /route-api/route
  if (
    rawSegments.length === 2 &&
    rawSegments[0] === 'route-api' &&
    rawSegments[1] === 'route'
  ) {
    const validated = validateRouteParams(searchParams);
    if (!validated.ok) return validated;
    return {
      ok: true,
      kind: 'route',
      tier: 'api',
      segments: rawSegments,
      query: validated.query,
      cacheControl: CACHE_ROUTE,
      contentType: 'application/json; charset=utf-8',
    };
  }

  return {
    ok: false,
    status: 404,
    code: 'DISALLOWED_PATH',
    message: 'Requested WeMap proxy path is not permitted.',
  };
}

/**
 * Constructs the upstream WeMap v2 URL from validated segments and allowlisted query params,
 * injecting the server-only API key strictly on the server immediately before fetch.
 */
export function buildUpstreamUrl(
  target: ValidatedProxyTarget,
  token: string,
): string {
  const encodedPath = target.segments
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const params = new URLSearchParams(target.query);
  params.set('key', token);
  return `${WEMAP_UPSTREAM_BASE}/${encodedPath}?${params.toString()}`;
}
