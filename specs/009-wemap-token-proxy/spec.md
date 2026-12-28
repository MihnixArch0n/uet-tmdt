# Feature Specification: Server-Side WeMap Token Proxy & Zero-Leak Basemap Integration

**Feature Branch**: `009-wemap-token-proxy`

**Created**: 2026-12-28

**Status**: Draft

**Input**: User request: "Keep commercial WeMap API credentials strictly on the server via a hardened same-origin proxy supporting styles, sprites, TileJSON, vector tiles, font glyphs, geocoding, and routing, with runtime availability discovery, automatic fallback to public tokenless providers when unconfigured, and zero credential exposure in browser code, network responses, or client bundles."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Protected Commercial Map Rendering Without Exposed Credentials (Priority: P1)

Market analysts and platform visitors need full commercial map fidelity—all six configured basemap styles, sprites, vector tiles, glyph labels, address search, reverse geocoding, and turn-by-turn routing—without the application ever shipping the commercial mapping credential to the user's browser or leaking it in network requests, style definitions, or error messages.

**Why this priority**: Embedding a commercial API key in client-side code exposes it to extraction, quota theft, and unauthorized third-party reuse. Moving credential injection exclusively to the server eliminates exposure while preserving the complete interactive mapping experience.

**Independent Test**: Configure the server-only credential environment variable, load the application in a browser, inspect all outbound network requests and returned style/metadata payloads, switch across all six basemap styles, pan/zoom tiles, search an address, reverse-geocode a site pin, and calculate a route. Confirm zero requests leave the browser directly to the upstream mapping host and zero occurrences of the credential appear in browser assets or HTTP responses.

**Acceptance Scenarios**:

1. **Given** the server credential is configured, **When** a user opens the map canvas, **Then** the application discovers server availability at runtime and loads all basemap styles, sprites, TileJSON manifests, vector tiles, and font glyphs exclusively through the application's own origin.
2. **Given** a style or TileJSON manifest returned by the upstream provider contains absolute upstream URLs or embedded query keys, **When** the proxy serves that manifest to the browser, **Then** every upstream URL is rewritten to an absolute same-origin proxy URL preserving placeholder tokens verbatim (e.g., tile coordinates and font stack/range placeholders), and all key query parameters are stripped.
3. **Given** a user performs address search, reverse geocoding, or route calculation while server mode is enabled, **When** the browser requests the service through the proxy, **Then** the server validates allowlisted query parameters, discards any client-supplied key or unknown parameter, injects the server credential upstream, and redacts any credential echoes from the returned JSON body.
4. **Given** the upstream provider returns binary assets (vector tiles, font glyphs, or sprite PNG images), **When** the proxy relays them, **Then** it streams valid bytes with explicit safe content-type and caching headers while stripping unsafe or misleading upstream headers (such as compression encoding, length, cookies, or auth challenges).
5. **Given** the application runs in an environment where only a deprecated client-visible credential variable was left set and the server credential is empty, **When** the application checks status or proxies a request, **Then** the server treats commercial mode as disabled and never reads the client-visible variable.

---

### User Story 2 - Hardened Abuse Prevention & Error Sanitization (Priority: P1)

Platform operators need assurance that the server-side proxy cannot be abused as an open relay, SSRF vector, path-traversal exploit, cross-origin credential piggyback, or denial-of-service amplifier against the commercial quota.

**Why this priority**: A server-side credential proxy concentrates quota risk onto a single server secret. Strict request hardening is mandatory before any deployment carrying a commercial token.

**Independent Test**: Issue forged requests covering cross-origin headers, path traversal sequences, encoded slash/dot variants, disallowed upstream routes, unknown query parameters, oversized or malformed geocoding/routing inputs, bursts exceeding tile and API rate limits, upstream 401/403/500 responses, and upstream timeouts. Confirm every malicious or failing request is rejected cleanly with sanitized error payloads containing zero credential or upstream host leakage.

**Acceptance Scenarios**:

1. **Given** a request originates from a disallowed cross-origin source (via fetch metadata or origin/referer headers), **When** it hits the proxy endpoint, **Then** the server rejects it with HTTP 403 and a non-cacheable error response.
2. **Given** a request contains empty segments, directory traversal sequences, null bytes, raw or encoded slashes/backslashes/dots, or targets any route outside the explicit allowlist, **When** the proxy validates the path, **Then** it rejects the request with HTTP 400 (invalid path/params) or HTTP 404 (disallowed path) without contacting the upstream service.
3. **Given** a client exceeds the per-IP sliding-window quota for either the tile/static tier or the geocoding/routing API tier, **When** the next request arrives within the window, **Then** the server responds with HTTP 429 and a `Retry-After` header without isolating one tier's exhaustion into the other tier.
4. **Given** the upstream provider returns authentication errors (401/403), server errors (5xx), malformed JSON, or exceeds the request timeout, **When** the proxy responds to the client, **Then** it maps errors to safe status codes (502/504), enforces `no-store`, and never echoes the raw upstream body, upstream URL, or credential.

---

### User Story 3 - Seamless Tokenless Fallback Mode (Priority: P2)

Developers, CI environments, and reviewers running the application without a commercial mapping credential must experience a fully functional map using public tokenless basemap, geocoding, and routing providers with zero authentication failures and an unobtrusive user-facing notice.

**Why this priority**: Local development, automated browser verification, and preview deployments frequently run without commercial credentials. Graceful fallback preserves developer velocity and prevents broken UX.

**Independent Test**: Unset the server credential, start the application, query the runtime status endpoint, load the map canvas, search a place, reverse-geocode a site pin, and compute a route. Confirm runtime status reports disabled, public fallback styles/providers activate automatically, an unobtrusive notice appears, and zero HTTP 401 errors occur.

**Acceptance Scenarios**:

1. **Given** the server credential is absent or blank, **When** the client queries the runtime status endpoint, **Then** the server returns `{ enabled: false }` with non-cacheable headers and zero disclosure of environment variable names or secrets.
2. **Given** runtime status indicates commercial mode is disabled, **When** the map renders, **Then** the application switches to public fallback vector styles, public geocoding, and public routing without attempting authenticated proxy calls or emitting HTTP 401 errors.
3. **Given** the server credential is absent and a client directly requests a proxied asset path, **When** the request passes origin, allowlist, and rate-limit checks, **Then** the proxy returns HTTP 503 with a structured unconfigured code and non-cacheable headers.

---

### Edge Cases

- **Blob-origin worker resolution**: Mapping libraries execute tile and glyph fetches inside web workers launched from `blob:` URLs, which cannot resolve root-relative URLs reliably. Rewritten manifest URLs must use the resolved absolute public origin (`scheme://host[:port]`).
- **Reverse-proxy deployments**: Forwarded protocol and host headers may contain invalid characters or multiple comma-separated hops; origin resolution must validate the first hop strictly and fall back to the request URL origin if malformed.
- **Unicode font stacks**: Font glyph requests frequently include spaces and commas (e.g., bold + fallback stacks). Segments must pass safe character validation and be URL-encoded individually before constructing the upstream request URL.
- **Template placeholder corruption**: Parsing manifest path strings through standard URL objects percent-encodes curly braces in tile and font templates. URL rewriting must preserve template path tokens verbatim.
- **Secret with URL-special characters**: Credentials containing `/`, `+`, `=`, or `%` may appear either raw or percent-encoded in upstream responses; redaction must scrub both forms plus any generic `key=` query parameter value.
- **Double-encoding & traversal smuggling**: Percent-encoded slashes, backslashes, dots, and null bytes must be rejected before routing logic executes.
- **Client abort vs upstream timeout**: Aborting an in-flight tile or route request on pan/cancel must abort the upstream fetch cleanly without returning a false 504 timeout.
- **Header sanitization on binary assets**: Relaying upstream compression encoding or length headers over already-decoded buffers causes browser decoding failures; binary responses must emit only explicit safe headers.
- **Status cache freshness**: Runtime availability must never be frozen at build time when component caching is enabled; status responses must evaluate on each request with `no-store`.
- **Legacy env var isolation**: Leaving an old public-prefixed credential defined must never enable the server proxy or leak into the client bundle.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST read the commercial mapping credential exclusively from a server-only runtime environment variable and MUST NOT read or fall back to any client-exposed public credential variable.
- **FR-002**: System MUST expose a lightweight runtime status endpoint returning only a boolean availability indicator with `Cache-Control: no-store`, never exposing credential values or environment variable names.
- **FR-003**: System MUST restrict proxied requests to an explicit allowlist of upstream resource families: the six configured styles, sprite manifests/images (`sprite` and `@2x` `.json`/`.png`), TileJSON manifests for allowed tilesets, vector tiles (`.pbf`) within valid zoom/coordinate ranges, font glyph ranges (`.pbf`), geocoding (`search` and `reverse`), and routing (`route`).
- **FR-004**: System MUST reject any path containing empty segments, `..`, null bytes, raw `/` or `\`, or case-insensitive percent-encoded `%2f`, `%5c`, or `%2e` tokens with HTTP 400.
- **FR-005**: System MUST reject any path outside the explicit allowlist with HTTP 404 without contacting the upstream service.
- **FR-006**: System MUST validate and allowlist query parameters for geocoding and routing requests (including required fields, finite coordinate bounds, integer ranges, supported profiles, and repeated waypoint limits), stripping client-supplied `key` and all unknown parameters.
- **FR-007**: System MUST inject the server credential strictly on the server immediately before dispatching the upstream request and URL-encode each validated path segment individually.
- **FR-008**: System MUST enforce same-origin access control using fetch metadata (`Sec-Fetch-Site`) with `Origin`/`Referer` fallback and optional explicit extra allowed origins configuration, rejecting disallowed requests with HTTP 403.
- **FR-009**: System MUST resolve the public origin from strictly validated forwarded headers (`http`/`https` protocol and safe host format), falling back to the request URL origin, so rewritten manifest URLs remain absolute and valid inside `blob:` web workers.
- **FR-010**: System MUST enforce independent sliding-window rate limits per client IP for the tile/static tier (styles, sprites, TileJSON, tiles, fonts) and the API tier (geocoding, routing), returning HTTP 429 with `Retry-After`.
- **FR-011**: System MUST rewrite upstream base URLs in style and TileJSON JSON responses to `<publicOrigin>/api/wemap/...` without percent-encoding MapLibre placeholder tokens (`{z}`, `{x}`, `{y}`, `{fontstack}`, `{range}`), strip `key` query parameters, include `Vary: Origin`, and verify the serialized output does not contain the secret.
- **FR-012**: System MUST read and recursively redact secrets (raw, URL-encoded, and `key=` query values) in geocoding and routing JSON responses before sending them to the client.
- **FR-013**: System MUST relay binary responses (tiles, fonts, sprites) with explicit safe `Content-Type`, tier-appropriate `Cache-Control`, and `X-Content-Type-Options: nosniff`, never forwarding upstream `Content-Encoding`, `Content-Length`, `Set-Cookie`, or `WWW-Authenticate`.
- **FR-014**: System MUST enforce an upstream timeout (10 seconds default) linked to the incoming request abort signal, returning HTTP 504 on timeout and HTTP 499 on client cancellation.
- **FR-015**: System MUST map upstream error statuses to sanitized responses (404→404, 400→400, 429→429, 401/403→502 auth error, other 5xx→502) with `Cache-Control: no-store`, never echoing raw upstream bodies, upstream URLs, or credentials.
- **FR-016**: System MUST return HTTP 503 (`WEMAP_UNCONFIGURED`) with `Cache-Control: no-store` when a valid, rate-limit-permitted proxy request arrives while the server credential is unset.

### Key Entities

- **ValidatedProxyTarget**: Represents an allowlisted upstream request after path and parameter sanitization, carrying resource `kind`, rate-limit `tier`, validated path `segments`, allowlisted `query`, explicit `cacheControl`, and safe `contentType`.
- **RejectedProxyTarget**: Structured rejection describing HTTP status (`400 | 404`), machine-readable error `code`, and safe user-facing `message`.
- **SameOriginCheckResult**: Outcome of origin verification (`ok` boolean and optional internal denial reason).
- **ProxyStatusPayload**: Minimal runtime availability response `{ enabled: boolean }`.
- **RateLimitTier**: Independent quota bucket classification (`tile` for high-frequency map rendering assets vs `api` for geocoding and routing calls).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: **0** occurrences of the commercial mapping credential or any deprecated client-exposed credential variable appear in browser-served bundles, client source modules, proxy code, or HTTP responses.
- **SC-002**: **100%** of upstream style, sprite, TileJSON, tile, font, geocoding, and routing traffic in server-enabled mode routes through same-origin `/api/wemap/*` endpoints with **0** direct browser calls to the upstream mapping host.
- **SC-003**: **100%** of tested path-traversal, encoded-smuggling, disallowed-route, and cross-origin probes are blocked before any upstream fetch executes.
- **SC-004**: **100%** of style and TileJSON template placeholders (`{z}`, `{x}`, `{y}`, `{fontstack}`, `{range}`) survive URL rewriting verbatim.
- **SC-005**: Split-tier rate limiting blocks excess requests per tier with HTTP 429 and valid `Retry-After` without starving the opposite tier.
- **SC-006**: **100%** of simulated upstream failures (400, 401, 403, 404, 429, 500, timeout, malformed JSON) return sanitized responses leaking **0** credential strings, upstream bodies, or upstream URLs.
- **SC-007**: In tokenless mode, runtime status reports `{ enabled: false }`, the map renders cleanly via public fallback providers, and **0** HTTP 401 errors occur.
- **SC-008**: All proxy security and route handler unit tests pass deterministically alongside repository typecheck, lint, build, and browser verification suites.

## Assumptions

- Deployment targets serverless or Node.js-compatible Next.js hosting where per-instance in-memory sliding-window rate limiting provides practical baseline abuse protection (matching the existing AI consultant rate limiter pattern).
- The upstream provider exposes the six configured style IDs (`osm-bright`, `carto`, `mapbox-bright`, `tomtom`, `tomtom-night`, `osm-liberty`) and two tilesets (`vietnam`, `natural-earth`) under `/v2/`.
- Client-side map config, routing, and UI integration consume `/api/wemap/status` and `/api/wemap/*` in a companion slice without altering server proxy contracts.
- Reverse proxies in front of the application pass standard `x-forwarded-proto` and `x-forwarded-host` headers when terminating TLS; extra legitimate preview/staging origins can be configured via `WEMAP_ALLOWED_ORIGINS`.
