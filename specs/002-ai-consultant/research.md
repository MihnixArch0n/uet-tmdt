# Phase 0 Research: AI Strategic E-Commerce Consultant

**Feature Branch**: `002-ai-consultant`  
**Date**: 2026-12-01  
**Spec**: [spec.md](./spec.md)

---

## 1. LLM Model Selection: Google Gemini 4 Hydrogen

- **Decision**: Use `gemini-4-hydrogen` via `@ai-sdk/google` (`^4.0.129`) as the primary LLM for strategic report generation and contextual follow-up Q&A.
- **Rationale**:
  - Mandated by AtlasIQ Constitution v2.0.1 (Principle V) and user specification.
  - `gemini-4-hydrogen` (GA Nov 12, 2026) offers a 1,048,576-token unified context window, 65,536-token max output, fast streaming latency suitable for SC-001 (< 3s first streamed lines), and native Thinking support (`low`, `medium`, `high`, `xhigh`).
  - Specifically engineered to reduce fabricated claims by >5x by explicitly flagging missing context rather than hallucinating numbers — directly reinforcing FR-006 (null-safety and data transparency).
  - Configure `providerOptions.google.thinkingConfig = { thinkingLevel: 'low', includeThoughts: true }` so reasoning is fast while emitting live reasoning stream chunks that keep the 10-second inactivity watchdog alive without interrupting active reasoning (FR-010).
- **Alternatives Considered**:
  - `gemini-2.5-flash`: Superseded in Constitution v2.0.1; higher fabrication risk on sparse datasets.
  - `gemini-4-neon` / `gemini-4-carbon`: Higher latency and cost than necessary for interactive 3-second TTFB market screening on a public unauthenticated demo.
  - Direct `@google/genai` SDK without Vercel AI SDK: Would require hand-rolling SSE streaming protocols, client abort/stop state, and multi-turn chat synchronization that Vercel AI SDK provides out of the box.

---

## 2. Vercel AI SDK Integration Pattern (Next.js 16 App Router)

- **Decision**: Install `ai` (`^7.0.186`), `@ai-sdk/google` (`^4.0.129`), `@ai-sdk/react` (`^4.0.191`), and `zod` (`^4.6.7`). In `src/app/api/analyze/route.ts`, use `streamText` (with `instructions`, `messages: await convertToModelMessages(messages)`, `abortSignal: req.signal`, and native `timeout: { firstChunkMs: 10_000, chunkMs: 10_000, totalMs: 30_000 }`) and return `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream, sendReasoning: true }) })`. On the client, use `useChat` from `@ai-sdk/react` with static `new DefaultChatTransport({ api: '/api/analyze' })` and pass dynamic context (`regionContext`, `scenario`, `language`, `siteEvaluation`, `mode`) per request via `sendMessage({ text }, { body: { ... } })`.
- **Rationale**:
  - Verified directly against local Vercel AI SDK v7 docs (`ai/content/docs/` & `ai/content/providers/01-ai-sdk-providers/15-google.mdx`):
    - `@ai-sdk/google` v4 exports `createGoogle` (not `createGoogleGenerativeAI`) and `type GoogleLanguageModelOptions` for typed `providerOptions.google`. Using `createGoogle({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY })` supports both env var conventions.
    - `streamText` in AI SDK v7 uses `instructions` for system instructions and returns `result.stream`, which is converted via `toUIMessageStream({ stream: result.stream, sendReasoning: true })` and wrapped by `createUIMessageStreamResponse(...)`.
    - `streamText` natively supports `timeout: { firstChunkMs: 10_000, chunkMs: 10_000, totalMs: 30_000 }` alongside `abortSignal: req.signal`, directly enforcing FR-010 on the server while keeping active reasoning alive.
    - Per `09-troubleshooting/17-use-chat-stale-body-data.mdx`, hook-level `DefaultChatTransport({ body })` captures stale React state; passing dynamic context via `sendMessage({ text }, { body })` guarantees fresh `regionContext`, `scenario`, `language`, and `siteEvaluation` on every request.
  - Server Route Handler exports `export const maxDuration = 30;` to align with Vercel Serverless execution limits and FR-010's 30-second hard cap.
  - Passing `abortSignal: req.signal` ensures client-side `stop()` or modal close immediately aborts upstream Gemini generation and avoids wasted tokens (FR-007, Edge Cases).
- **Alternatives Considered**:
  - `useCompletion`: Only supports single-turn text completion; cannot cleanly manage multi-turn follow-up Q&A (FR-008) with message history.
  - `generateObject` / Structured JSON streaming: Harder to stream incrementally as readable prose with section headings and bullet points, and less natural for free-form follow-up Q&A. Markdown sections with `Streamdown` deliver better streaming UX and readability.
  - Hook-level `DefaultChatTransport({ body })`: Rejected because it causes stale context payloads when the user switches regions, scenarios, or languages without remounting the dialog.

---

## 3. Streaming Markdown Rendering: Streamdown

- **Decision**: Install `streamdown` (`^2.8.1`) (core package only, no heavy code/mermaid/math plugins needed) and add `@source "../node_modules/streamdown/dist/*.js";` to `src/app/globals.css`.
- **Rationale**:
  - Built specifically for AI SDK streaming markdown: gracefully handles unterminated bold/list/heading tokens during incremental streaming without layout jumps or raw markdown syntax flashes.
  - Lightweight when installed without optional syntax-highlighter/diagram plugins; works natively with Tailwind CSS v4 and AtlasIQ's Light/Dark theme tokens (FR-014).
- **Alternatives Considered**:
  - `react-markdown`: Requires extra buffering/plugins to avoid broken formatting mid-stream.
  - Plain `whitespace-pre-line` text (current stub): Cannot render scannable Markdown section headings, bullet hierarchies, or emphasis required by FR-005.

---

## 4. Dual-Timer Timeout & Graceful Deterministic Fallback (FR-010, SC-004)

- **Decision**: Implement a shared pure fallback generator `src/lib/ai/fallback.ts` usable on both server and client, combined with a client-side dual-timer watchdog:
  - **Inactivity Timer (10 seconds)**: Starts on request submission; resets on every incoming stream activity signal (reasoning delta or text delta). If 10s elapse with zero activity, aborts the stream and immediately renders the deterministic fallback report.
  - **Hard Cap Timer (30 seconds)**: Starts on request submission; never resets. If generation has not produced a usable completion within 30s (or server terminates at `maxDuration = 30`), falls back cleanly.
  - **Offline / Unconfigured Fast-Path**: If `navigator.onLine === false` or the server responds with `503` (`AI_UNAVAILABLE`) or `429` (`RATE_LIMITED`), the client renders the structured fallback report in < 200ms (well within SC-004's 2-second ceiling).
- **Rationale**:
  - Placing the deterministic fallback engine in a pure TypeScript module (`src/lib/ai/fallback.ts`) guarantees 100% availability even when completely offline or when Vercel serverless functions are unreachable.
  - Every fallback report uses the exact active region's 4-layer metrics, preserves `null` as `"No data"` / `"Chưa có dữ liệu"`, applies the *Needs – Wants – Demand – Behavior* structure, tailors recommendations to the selected business scenario, and explicitly interprets `suitabilityScore = 0` (< 5,000 reachable population exclusion threshold).
- **Alternatives Considered**:
  - Server-only fallback: Fails when the user's browser is offline or experiences a network drop before reaching `/api/analyze`.
  - Simple static error message: Violates FR-010 and SC-004, which require a structured strategic assessment computed from real regional metrics.

---

## 5. Rate Limiting Strategy in Serverless Architecture (FR-015)

- **Decision**: Implement a lightweight in-memory sliding-window rate limiter (`src/lib/ai/rateLimit.ts`) in `src/app/api/analyze/route.ts` enforcing **5 requests per 60 seconds** per client IP key (`x-forwarded-for` first hop → `x-real-ip` → `'anonymous'`), with periodic stale-entry pruning.
- **Rationale**:
  - Aligns strictly with Constitution Principle I (Zero-Backend / no external Redis or database infrastructure required).
  - Returns HTTP `429 Too Many Requests` with `Retry-After` header and JSON payload `{ code: 'RATE_LIMITED', retryAfterSeconds }` so the client can display the exact wait time and automatically serve the structured fallback report for primary requests (or preserve conversation + show wait time for follow-ups).
  - Note: In multi-instance Vercel Serverless deployments, in-memory limits are per warm instance; this is an accepted trade-off for a zero-backend static-first platform and still protects against rapid client bursts. A lightweight client-side rate-limit tracker can also mirror the 429 cooldown timer for smooth UX countdown.
- **Alternatives Considered**:
  - Upstash Redis / Vercel KV: Adds external stateful backend dependency, violating Constitution Principle I.
  - Client-only rate limit: Easily bypassed by direct API calls.

---

## 6. Session Memory & Context Tuple Keying (FR-011)

- **Decision**: Store temporary consultation sessions in a module-scoped or React ref/context `Map<string, ConsultationSession>` inside the AI Consultant client module (never in `localStorage` and never storing large text blobs in Zustand).
- **Key Format**:
  ```ts
  `${regionCode ?? 'VN-NATIONAL'}::${scenario}::${language}::${siteEvalFingerprint}`
  ```
  where `siteEvalFingerprint` is `'none'` when detached/absent, or `${center[0].toFixed(4)},${center[1].toFixed(4)}:${radiusKm}:${suitabilityScore}` when attached.
- **Rationale**:
  - Automatically clears on page reload (FR-011, Assumptions).
  - Switching regions, scenarios, languages, or toggling site evaluation attachment immediately updates the context summary card and either restores a previously analyzed session or presents a clean ready-to-generate state.
  - Keeps Zustand (`src/store/useMapStore.ts`) lean and avoids unnecessary re-renders of MapLibre GL layers (Constitution Principle IV).

---

## 7. Spatial Containment Check for 3-Ring Site Evaluation Attachment (FR-002)

- **Decision**: Create `src/lib/ai/siteAttachment.ts` to determine whether `lastSiteAnalysis.center` lies within the currently selected region:
  1. If `selectedRegion === null` (National view): default **attached** (`isInside = true`).
  2. If `lastSiteAnalysis` carries `regionCode` (optional enrichment) and matches `selectedRegion.code`: **attached**.
  3. Otherwise, evaluate spatial containment client-side using `@turf/turf` (`booleanPointInPolygon`) against the cached boundary feature for `selectedRegion.code` (fetched from `public/data/boundaries/`), falling back to a conservative distance check (`turf.distance(siteCenter, selectedRegion.center) <= 50km` for provinces, `<= 10km` for wards) if the boundary polygon is unavailable.
  4. Users always see an in-dialog toggle to manually attach or detach the site evaluation; when defaulted to detached (outside selected region), display a brief bilingual explanatory note.
- **Rationale**:
  - Purely client-side via `@turf/turf` (Constitution Principle I).
  - Prevents accidental contamination of Region B's strategic report with Region A's site score while preserving user flexibility.

---

## 8. Layer 4 POI Aggregation & Coverage Transparency (FR-002, FR-006)

- **Decision**: Create a client-side helper in `src/lib/ai/context.ts` that caches `public/data/pois.geojson` (fetched once per session) and computes `{ logisticsCount, retailCount, hasPoiCoverage }` for the active region:
  - Covered regions (regions with `regionCode` present in `pois.geojson`, currently Hanoi `VN-HN`, HCMC `VN-SG`, Da Nang `VN-DN`, or National view): return exact counts (`logisticsCount` = `warehouse` + `post_office` + `logistics_hub`; `retailCount` = `mall` + `supermarket`).
  - Uncovered regions: return `logisticsCount: null, retailCount: null, hasPoiCoverage: false` so UI and AI prompts render `"No data"` / `"Chưa có dữ liệu"` rather than asserting `0` facilities (FR-006, Assumptions).
- **Rationale**:
  - Eliminates misleading zero-imputation for provinces/wards outside demo POI coverage.
  - Avoids storing `pois.geojson` in Zustand (Constitution Principle IV).

---

## 9. Atomic Zustand Selectors & Entry Points (Constitution Principle IV, FR-001)

- **Decision**:
  - Refactor `AiConsultantDialog.tsx`, `DetailDrawer.tsx`, `Navbar.tsx`, and `SiteSelectionTool.tsx` to use atomic Zustand selectors (`useMapStore((s) => s.selectedRegion)`, etc.) instead of destructuring `useMapStore()`.
  - Add an **"Analyze with AI Consultant"** button inside `SiteSelectionTool.tsx`'s evaluation results panel so all 3 entry points required by FR-001 (Navbar, DetailDrawer, SiteSelectionTool) are connected.
- **Rationale**:
  - Fixes existing Constitution Principle IV violations in the AI Consultant touchpoints and ensures 60fps map rendering during dialog open/close and streaming updates.

---

## 10. Multi-Model Google Gemini Free-Tier Fallback Chain (`src/lib/ai/models.ts`)

- **Decision**: Add an ordered 4-model Google Gemini Free-Tier fallback chain using the single `GOOGLE_GENERATIVE_AI_API_KEY` (or `GEMINI_API_KEY`), optionally overridable via `GEMINI_MODELS`:
  1. `gemini-4-hydrogen` (`thinkingLevel: 'low'`, `includeThoughts: true`, `firstChunkMs: 4_500`)
  2. `gemini-3.8-flash` (`thinkingLevel: 'low'`, `includeThoughts: true`, `firstChunkMs: 4_500`)
  3. `gemini-3.5-flash-lite` (`thinkingLevel: 'minimal'`, `includeThoughts: false`, `firstChunkMs: 4_000`)
  4. `gemini-3.1-flash-lite` (`thinkingLevel: 'minimal'`, `includeThoughts: false`, `firstChunkMs: 4_000`)
- **Thinking Compatibility Matrix (Verified against Gemini API Docs)**:
  - `gemini-4-hydrogen` and `gemini-3.8-flash` support `low`/`medium`/`high` (and `xhigh` on Hydrogen) — they **do not** support `minimal`.
  - `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, and `gemini-3.6-flash` support `minimal` for ultra-low latency and minimal token spend.
  - `gemma-*` open models (if specified in `GEMINI_MODELS`) do not support Gemini `thinkingConfig`, so `buildGoogleProviderOptions` omits `providerOptions.google.thinkingConfig` for `gemma-*`.
- **Pre-Stream Probe & 60s 429 Cooldown Rationale**:
  - In Vercel AI SDK v7, `streamText()` executes the upstream HTTP call lazily when `result.stream` is read and emits `start` → `start-step` → `error` parts on failure. Returning `createUIMessageStreamResponse` immediately would lock HTTP status to `200 OK` and prevent server-side model failover or HTTP `503 + fallbackReport` responses.
  - `probeAndLockModelStream` reads initial stream parts (`start`, `start-step`, `ping`) into a buffer until the first real content/reasoning signal arrives, then replays the buffered parts + live reader into `toUIMessageStream`.
  - Pre-first-chunk `429` errors mark a **60s in-memory cooldown** (clamped `[15s, 120s]` when `Retry-After` is present); `400`/`401`/`403` errors and client aborts stop failover immediately.
  - Client `AiConsultantDialog` uses `INITIAL_RESPONSE_TIMEOUT_MS = 16_000` while `chatStatus === 'submitted'` (preserving `10_000 ms` mid-stream inactivity and `30_000 ms` hard cap) and renders a subtle `ConsultantMessageMetadata` pill (`Gemini 4 Hydrogen` vs `Gemini 3.5 Flash-Lite · Dự phòng` / `Fallback`).
