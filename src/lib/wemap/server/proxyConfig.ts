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

const ALLOWED_GEOCODE_FORMATS = new Set(['jsonv2', 'json']);
const ALLOWED_BINARY_FLAGS = new Set(['0', '1']);
const COUNTRYCODES_REGEX = /^[a-zA-Z,]{2,32}$/;
const ACCEPT_LANGUAGE_REGEX = /^[a-zA-Z0-9,;_-]{2,40}$/;

const MAX_GEOCODE_QUERY_LENGTH = 200;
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

function parseNominatimViewbox(raw: string): string | null {
  const parts = raw.split(',');
  if (parts.length !== 4) return null;
  const lon1 = parseFiniteInRange(parts[0].trim(), -180, 180);
  const lat1 = parseFiniteInRange(parts[1].trim(), -90, 90);
  const lon2 = parseFiniteInRange(parts[2].trim(), -180, 180);
  const lat2 = parseFiniteInRange(parts[3].trim(), -90, 90);
  if (lon1 === null || lat1 === null || lon2 === null || lat2 === null) {
    return null;
  }
  return `${lon1},${lat1},${lon2},${lat2}`;
}

function validateGeocodeFormat(
  searchParams: URLSearchParams,
): { ok: true; format: string } | RejectedProxyTarget {
  const rawFormat = searchParams.get('format');
  if (rawFormat === null) {
    return { ok: true, format: 'jsonv2' };
  }
  const trimmed = rawFormat.trim();
  if (!ALLOWED_GEOCODE_FORMATS.has(trimmed)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'Geocode format must be "jsonv2" or "json".',
    };
  }
  return { ok: true, format: trimmed };
}

function validateGeocodeSearchParams(
  searchParams: URLSearchParams,
): { ok: true; query: URLSearchParams } | RejectedProxyTarget {
  const rawQ = searchParams.get('q')?.trim() ?? '';
  if (!rawQ || rawQ.length > MAX_GEOCODE_QUERY_LENGTH) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'Geocode search requires a non-empty q parameter (<= 200 chars).',
    };
  }

  const formatResult = validateGeocodeFormat(searchParams);
  if (!formatResult.ok) return formatResult;

  const query = new URLSearchParams();
  query.set('q', rawQ);
  query.set('format', formatResult.format);

  const rawLimit = searchParams.get('limit');
  if (rawLimit !== null) {
    const limit = parseIntInRange(rawLimit.trim(), 1, 20);
    if (limit === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Geocode search limit must be an integer between 1 and 20.',
      };
    }
    query.set('limit', String(limit));
  }

  const rawCountryCodes = searchParams.get('countrycodes');
  if (rawCountryCodes !== null) {
    const countrycodes = rawCountryCodes.trim();
    if (!COUNTRYCODES_REGEX.test(countrycodes)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Invalid countrycodes parameter.',
      };
    }
    query.set('countrycodes', countrycodes);
  }

  const rawAcceptLang = searchParams.get('accept-language');
  if (rawAcceptLang !== null) {
    const acceptLang = rawAcceptLang.trim();
    if (!ACCEPT_LANGUAGE_REGEX.test(acceptLang)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Invalid accept-language parameter.',
      };
    }
    query.set('accept-language', acceptLang);
  }

  for (const flagKey of ['addressdetails', 'bounded'] as const) {
    const rawFlag = searchParams.get(flagKey);
    if (rawFlag === null) continue;
    const flag = rawFlag.trim();
    if (!ALLOWED_BINARY_FLAGS.has(flag)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: `${flagKey} must be "0" or "1".`,
      };
    }
    query.set(flagKey, flag);
  }

  const rawViewbox = searchParams.get('viewbox');
  if (rawViewbox !== null) {
    const viewbox = parseNominatimViewbox(rawViewbox.trim());
    if (!viewbox) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'viewbox must contain 4 comma-separated valid lng/lat numbers.',
      };
    }
    query.set('viewbox', viewbox);
  }

  return { ok: true, query };
}

function validateGeocodeReverseParams(
  searchParams: URLSearchParams,
): { ok: true; query: URLSearchParams } | RejectedProxyTarget {
  const rawLat = searchParams.get('lat');
  const rawLon = searchParams.get('lon');
  if (rawLat === null || rawLon === null) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'Geocode reverse requires lat and lon parameters.',
    };
  }

  const lat = parseFiniteInRange(rawLat.trim(), -90, 90);
  const lon = parseFiniteInRange(rawLon.trim(), -180, 180);
  if (lat === null || lon === null) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_PARAMS',
      message: 'lat must be in [-90, 90] and lon in [-180, 180].',
    };
  }

  const formatResult = validateGeocodeFormat(searchParams);
  if (!formatResult.ok) return formatResult;

  const query = new URLSearchParams();
  query.set('lat', String(lat));
  query.set('lon', String(lon));
  query.set('format', formatResult.format);

  const rawZoom = searchParams.get('zoom');
  if (rawZoom !== null) {
    const zoom = parseIntInRange(rawZoom.trim(), 0, 18);
    if (zoom === null) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Geocode reverse zoom must be an integer between 0 and 18.',
      };
    }
    query.set('zoom', String(zoom));
  }

  const rawAddressDetails = searchParams.get('addressdetails');
  if (rawAddressDetails !== null) {
    const flag = rawAddressDetails.trim();
    if (!ALLOWED_BINARY_FLAGS.has(flag)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'addressdetails must be "0" or "1".',
      };
    }
    query.set('addressdetails', flag);
  }

  const rawAcceptLang = searchParams.get('accept-language');
  if (rawAcceptLang !== null) {
    const acceptLang = rawAcceptLang.trim();
    if (!ACCEPT_LANGUAGE_REGEX.test(acceptLang)) {
      return {
        ok: false,
        status: 400,
        code: 'INVALID_PARAMS',
        message: 'Invalid accept-language parameter.',
      };
    }
    query.set('accept-language', acceptLang);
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
      const maxCoord = z !== null ? 2 ** z : 0;
      if (
        z !== null &&
        Number.isSafeInteger(x) &&
        x >= 0 &&
        x < maxCoord &&
        Number.isSafeInteger(y) &&
        y >= 0 &&
        y < maxCoord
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
