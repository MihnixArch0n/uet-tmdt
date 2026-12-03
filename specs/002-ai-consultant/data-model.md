# Data Model: AI Strategic E-Commerce Consultant

**Feature Branch**: `002-ai-consultant`  
**Date**: 2026-12-01  
**Spec**: [spec.md](./spec.md)

All new AI Consultant types will be defined in `src/types/ai-consultant.ts` and reference existing domain types in `src/types/market.ts` without breaking any shared Layer 1–4 contracts.

---

## 1. BusinessScenario

Represents the strategic lens selected by the user (FR-003).

```ts
export type BusinessScenario =
  | 'o2o_showroom'       // Default: E-Commerce Brands & Sellers (O2O Showroom / Satellite Hub)
  | 'sme_retail'         // SME Retail Chains (Cosmetics, Fashion, FMCG)
  | 'last_mile_logistics'; // Last-Mile Logistics Operators (Post Office / Transfer Hub)
```

**Validation & Behavior**:
- Default value: `'o2o_showroom'` (enables 1-click generation per FR-003).
- Determines prompt framing, fallback report section emphasis, and the 3+ scenario-tailored suggested follow-up prompts (FR-008).

---

## 2. DataProvenance & Null-Safe Metric Containers

Enforces FR-006 (no coercion of missing values to `0`, transparent official vs. estimated vs. missing distinction).

```ts
export type DataProvenance = 'official' | 'estimated' | 'missing';

export interface ConsultationDemographics {
  population: number | null;
  density: number | null;
  genderRatio: { male: number | null; female: number | null } | null;
  ageGroups: {
    under18: number | null;
    genZ: number | null;
    workingAge: number | null;
    above45: number | null;
  } | null;
  urbanizationRate: number | null;
  provenance: DataProvenance;
}

export interface ConsultationEcommerce {
  ebiScore: number | null;
  avgMonthlyIncome: number | null;
  monthlyOnlineOrders: number | null;
  avgOrderValue: number | null;
  topCategories: Array<{
    category: string;
    marketShare: number;
    growthRate: number;
  }> | null;
  provenance: DataProvenance;
}

export interface ConsultationPoiSummary {
  logisticsCount: number | null; // warehouse + post_office + logistics_hub
  retailCount: number | null;    // mall + supermarket
  hasPoiCoverage: boolean;       // false outside demo POI cities -> display "No data"
  provenance: DataProvenance;
}
```

---

## 3. ConsultationRegionContext

Assembled client-side from Layers 1–4 (`src/lib/ai/context.ts`) and sent as the sole quantitative grounding payload to `/api/analyze` (FR-004).

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `code` | `string` | Administrative code (e.g., `"VN-HN"`, `"VN-SG"`) or `"VN-NATIONAL"` when no region is selected. |
| `name` | `string` | Display name (e.g., `"Hà Nội"` or `"Toàn quốc"` / `"Vietnam (National)"`). |
| `level` | `'country' \| 'province' \| 'ward' \| 'district'` | Supports 3-tier `country -> province -> ward` (and tolerates legacy `'district'` from sample fixtures until full 3-tier migration completes). |
| `isNationalFallback` | `boolean` | `true` when `selectedRegion === null` in Zustand. |
| `demographics` | `ConsultationDemographics` | Layer 2 indicators; `null` fields preserved explicitly. |
| `ecommerce` | `ConsultationEcommerce` | Layer 3 indicators; `null` fields preserved explicitly. |
| `poiSummary` | `ConsultationPoiSummary` | Layer 4 aggregated logistics & retail counts with coverage flag. |

---

## 4. SiteEvaluationContext

Optional spatial scoring context derived from `lastSiteAnalysis: SiteAnalysisResult | null` in Zustand (FR-002, US2).

| Field | Type | Constraints / Notes |
| :--- | :--- | :--- |
| `center` | `[number, number]` | Strictly `[longitude, latitude]` (Constitution Principle II). |
| `radiusKm` | `number` | Buffer radius in km (e.g., `3` for 3-Concentric-Ring standard). |
| `estimatedPopulation` | `number` | Estimated reachable population within buffer. |
| `competitorCount` | `number` | Retail competitors (malls, supermarkets) within buffer. |
| `logisticsHubCount` | `number` | Logistics hubs / post offices / warehouses within buffer. |
| `suitabilityScore` | `number` | Clamped `[0, 100]`. |
| `isExclusionTriggered` | `boolean` | `true` when `estimatedPopulation < 5000` or `suitabilityScore === 0`. |
| `isWithinSelectedRegion` | `boolean` | Computed client-side via `src/lib/ai/siteAttachment.ts`; governs default attach/detach state. |
| `attached` | `boolean` | User-controllable toggle; only sent to `/api/analyze` when `true`. |

---

## 5. ConsultationSession & Session Key

Temporary browser-session state kept in an in-memory `Map<SessionKey, ConsultationSession>` (cleared on page reload per FR-011).

### Session Key Formula
```ts
export type SessionKey = string;
// Format: `${regionCode}::${scenario}::${language}::${siteFingerprint}`
// siteFingerprint = siteEval?.attached
//   ? `${center[0].toFixed(4)},${center[1].toFixed(4)}:${radiusKm}:${suitabilityScore}`
//   : 'none'
```

### ConsultationSession Entity
| Field | Type | Description |
| :--- | :--- | :--- |
| `key` | `SessionKey` | Deterministic tuple key `(region, scenario, language, siteEvaluation)`. |
| `status` | `'idle' \| 'streaming' \| 'completed' \| 'stopped' \| 'fallback' \| 'error'` | Lifecycle state of this consultation session. |
| `messages` | `UIMessage[]` | Vercel AI SDK UI messages (index 0: hidden/synthetic primary report prompt or assistant report; subsequent pairs: user follow-ups & assistant replies). |
| `fallbackReport` | `string \| null` | Markdown report generated by `buildFallbackReport()` when `status === 'fallback'`. |
| `fallbackReason` | `'offline' \| 'unconfigured' \| 'timeout' \| 'rate_limited' \| 'service_error' \| null` | Reason displayed in the fallback status banner (FR-010, FR-015). |
| `retryAfterSeconds` | `number \| null` | Cooldown seconds returned by HTTP `429` rate limit (FR-015). |
| `followUpCount` | `number` | Number of user follow-up turns sent (`0..10`, enforced per FR-008). |
| `lastFailedFollowUp` | `{ question: string; errorMessage: string; retryAfterSeconds?: number } \| null` | Preserves failed follow-up question for inline retry without losing prior turns (FR-008). |
| `updatedAt` | `number` | Epoch ms timestamp for debugging/ordering. |

### State Transitions

```text
idle
  ├──[Generate clicked (online & live AI)]──► streaming
  │     ├──[Stream finishes normally]───────► completed (follow-up Q&A enabled, max 10 turns)
  │     ├──[User clicks Stop / closes]──────► stopped (partial content preserved, can regenerate)
  │     ├──[10s inactivity / 30s hard cap]──► fallback (fallbackReport rendered < 2s, follow-up disabled, "Retry live AI" shown)
  │     └──[HTTP 429 / 503 / network err]───► fallback (with fallbackReason + optional retryAfterSeconds)
  └──[Generate clicked (offline)]───────────► fallback (< 200ms local deterministic report)

completed
  ├──[Follow-up submitted (turn <= 10)]─────► streaming (follow-up)
  │     ├──[Stream finishes]────────────────► completed (followUpCount++)
  │     ├──[User clicks Stop]───────────────► completed (partial reply preserved)
  │     └──[Error / 429 / timeout]──────────► completed (prior turns preserved, lastFailedFollowUp set with inline retry)
  └──[Context tuple changed]────────────────► save current session to Map, load target tuple session (or idle)

fallback
  └──[Click "Retry live AI"]────────────────► streaming (primary report)
```

---

## 6. RateLimitBucket (Server In-Memory)

Used by `src/lib/ai/rateLimit.ts` in `/api/analyze` (FR-015).

| Field | Type | Description |
| :--- | :--- | :--- |
| `ipKey` | `string` | Normalized client IP from `x-forwarded-for` / `x-real-ip` or `'anonymous'`. |
| `timestamps` | `number[]` | Sliding window timestamps (ms) within the last `60_000` ms. |
| `limit` | `5` | Maximum requests per 60-second window. |
| `windowMs` | `60_000` | Sliding window duration in milliseconds. |
