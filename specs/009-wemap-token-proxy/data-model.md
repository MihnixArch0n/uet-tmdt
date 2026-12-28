# Data Model: Server-Side WeMap Token Proxy

**Feature**: `009-wemap-token-proxy` | **Date**: 2026-12-28 | **Spec**: [spec.md](./spec.md)

This feature introduces no persistent database schema and does not alter any of the 6 AtlasIQ static GeoJSON/JSON layers under `public/data/`. It defines lightweight server-side request/response contracts inside `src/lib/wemap/server/` and `src/app/api/wemap/`.

## 1. Environment Variables

| Variable | Scope | Required | Purpose |
| :--- | :--- | :--- | :--- |
| `WEMAP_ACCESS_TOKEN` | Server-only | No (enables WeMap mode when non-empty) | Commercial WeMap v2 API key injected server-side right before upstream `fetch` |
| `WEMAP_ALLOWED_ORIGINS` | Server-only | No | Optional comma-separated list of additional allowed origins (e.g., staging/preview URLs) for `verifySameOriginRequest` |

`NEXT_PUBLIC_WEMAP_ACCESS_TOKEN` is **never** read by server proxy code.

## 2. Classification & Allowlist Types (`src/lib/wemap/server/proxyConfig.ts`)

### `WeMapProxyKind`
```ts
type WeMapProxyKind =
  | 'style'
  | 'sprite'
  | 'tilejson'
  | 'tile'
  | 'font'
  | 'geocode'
  | 'route';
```

### `WeMapRateLimitTier`
```ts
type WeMapRateLimitTier = 'tile' | 'api';
```

| `kind` | Route Pattern | `tier` | `Content-Type` | `Cache-Control` |
| :--- | :--- | :--- | :--- | :--- |
| `style` | `styles/{styleId}/style.json` | `tile` | `application/json; charset=utf-8` | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| `sprite` | `styles/{styleId}/sprite(@2x)?.(json\|png)` | `tile` | `application/json; charset=utf-8` or `image/png` | `public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400` |
| `tilejson` | `data/(vietnam\|natural-earth).json` | `tile` | `application/json; charset=utf-8` | `public, max-age=300, s-maxage=3600, stale-while-revalidate=86400` |
| `tile` | `data/(vietnam\|natural-earth)/{z}/{x}/{y}.pbf` | `tile` | `application/x-protobuf` | `public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400` |
| `font` | `fonts/{fontstack}/{range}.pbf` | `tile` | `application/x-protobuf` | `public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400` |
| `geocode` | `geocode-2/(search\|reverse)` | `api` | `application/json; charset=utf-8` | `private, max-age=60` |
| `route` | `route-api/route` | `api` | `application/json; charset=utf-8` | `no-store` |

### `ValidatedProxyTarget` / `RejectedProxyTarget`
```ts
interface ValidatedProxyTarget {
  ok: true;
  kind: WeMapProxyKind;
  tier: WeMapRateLimitTier;
  segments: string[];
  query: URLSearchParams;
  cacheControl: string;
  contentType: string;
}

interface RejectedProxyTarget {
  ok: false;
  status: 400 | 404;
  code: 'INVALID_PATH' | 'DISALLOWED_PATH' | 'INVALID_PARAMS';
  message: string;
}
```

## 3. Query Parameter Allowlists

### `geocode-2/search`
| Parameter | Required | Constraint |
| :--- | :--- | :--- |
| `text` | Yes | Non-empty trimmed string, `length <= 200` |
| `size` | No | Integer `1..20` |
| `location.lon`, `bbox.min_lon`, `bbox.max_lon` | No | Finite number `-180..180` |
| `location.lat`, `bbox.min_lat`, `bbox.max_lat` | No | Finite number `-90..90` |
| `boundary.country`, `lang`, `layers`, `sources` | No | Trimmed non-empty string, `length <= 100` |

### `geocode-2/reverse`
| Parameter | Required | Constraint |
| :--- | :--- | :--- |
| `point.lon` | Yes | Finite number `-180..180` |
| `point.lat` | Yes | Finite number `-90..90` |
| `size` | No | Integer `1..10` |
| `boundary.country`, `lang`, `layers`, `sources` | No | Trimmed non-empty string, `length <= 100` |

### `route-api/route`
| Parameter | Required | Constraint |
| :--- | :--- | :--- |
| `point` (repeated) | Yes | 2 to 10 entries, each `"lat,lng"` with finite `lat ∈ [-90, 90]`, `lng ∈ [-180, 180]` |
| `profile` | No | `'car' \| 'motorcycle' \| 'bike' \| 'foot'` (default `'car'`) |
| `locale` | No | `'vi' \| 'en'` |
| `elevation`, `instructions`, `points_encoded` | No | `'true' \| 'false'` |
| `algorithm` | No | `'alternative_route'` |
| `alternative_route.max_paths` | No | Integer `1..5` |

All other query parameters (including client-supplied `key`) are silently discarded.

## 4. Security & Runtime Response Types

### `SameOriginCheckResult` (`src/lib/wemap/server/proxySecurity.ts`)
```ts
interface SameOriginCheckResult {
  ok: boolean;
  reason?: string;
}
```

### `ProxyStatusResponse` (`GET /api/wemap/status`)
```ts
interface ProxyStatusResponse {
  enabled: boolean;
}
```

### `ProxyErrorResponse` (`GET /api/wemap/[...path]`)
```ts
interface ProxyErrorResponse {
  code:
    | 'FORBIDDEN_ORIGIN'
    | 'INVALID_PATH'
    | 'DISALLOWED_PATH'
    | 'INVALID_PARAMS'
    | 'RATE_LIMITED'
    | 'WEMAP_UNCONFIGURED'
    | 'WEMAP_NOT_FOUND'
    | 'WEMAP_BAD_REQUEST'
    | 'WEMAP_UPSTREAM_RATE_LIMITED'
    | 'WEMAP_UPSTREAM_AUTH'
    | 'WEMAP_UPSTREAM_ERROR'
    | 'WEMAP_UPSTREAM_TIMEOUT'
    | 'WEMAP_INVALID_UPSTREAM_JSON'
    | 'WEMAP_REDACTION_FAILED';
  message: string;
  retryAfterSeconds?: number;
}
```
