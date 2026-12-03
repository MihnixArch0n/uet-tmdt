# API Contract: `POST /api/analyze`

**Feature Branch**: `002-ai-consultant`  
**Endpoint**: `POST /api/analyze`  
**Runtime**: Next.js 16 App Router Route Handler (`src/app/api/analyze/route.ts`), `export const maxDuration = 30;`  
**LLM Backend**: Google Gemini Free-Tier Fallback Chain (`gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`, optional `GEMINI_MODELS` override) via `@ai-sdk/google` & Vercel AI SDK `streamText` + pre-stream fail-fast probing (`src/lib/ai/models.ts`)

---

## 1. Request Contract

### Headers
- `Content-Type: application/json`

### Body Schema (Validated with `zod`)
Compatible with Vercel AI SDK `DefaultChatTransport` (which sends `messages: UIMessage[]` plus custom `body` fields):

```json
{
  "mode": "report",
  "language": "vi",
  "scenario": "o2o_showroom",
  "regionContext": {
    "code": "VN-HN",
    "name": "Hà Nội",
    "level": "province",
    "isNationalFallback": false,
    "demographics": {
      "population": 8435700,
      "density": 2511,
      "genderRatio": { "male": 49.6, "female": 50.4 },
      "ageGroups": {
        "under18": 22.5,
        "genZ": 18.2,
        "workingAge": 44.8,
        "above45": 14.5
      },
      "urbanizationRate": 49.2,
      "provenance": "official"
    },
    "ecommerce": {
      "ebiScore": 84.7,
      "avgMonthlyIncome": 7800000,
      "monthlyOnlineOrders": 4.2,
      "avgOrderValue": 385000,
      "topCategories": [
        { "category": "Fashion", "marketShare": 32, "growthRate": 18.5 }
      ],
      "provenance": "official"
    },
    "poiSummary": {
      "logisticsCount": 2,
      "retailCount": 0,
      "hasPoiCoverage": true,
      "provenance": "official"
    }
  },
  "siteEvaluation": {
    "center": [105.7826, 21.0368],
    "radiusKm": 3,
    "estimatedPopulation": 79168,
    "competitorCount": 1,
    "logisticsHubCount": 2,
    "suitabilityScore": 78,
    "isExclusionTriggered": false
  },
  "messages": [
    {
      "id": "msg-1",
      "role": "user",
      "parts": [{ "type": "text", "text": "Generate strategic report" }]
    }
  ]
}
```

### Validation Rules (FR-008, FR-013)
| Rule | Enforcement | Error Status |
| :--- | :--- | :--- |
| `mode` | Enum: `'report' \| 'followup'` (defaults to `'report'` if `messages.length <= 1`, `'followup'` if `> 1`) | `400 Bad Request` |
| `language` | Enum: `'vi' \| 'en'` | `400 Bad Request` |
| `scenario` | Enum: `'o2o_showroom' \| 'sme_retail' \| 'last_mile_logistics'` | `400 Bad Request` |
| `regionContext` | Required object; all numeric metric fields accept `number \| null` (never coerced to `0`) | `400 Bad Request` |
| `siteEvaluation` | Optional / `null`; if present, `center` must be `[lng, lat]` tuple, `suitabilityScore` in `[0, 100]` | `400 Bad Request` |
| `messages` | Non-empty array of `UIMessage`; index `0` is the initial report trigger (`mode === 'report'`), so `user` messages count MUST be `<= 11` (allowing **10** follow-up turns per FR-008) | `400 Bad Request` (`MAX_TURNS_EXCEEDED`) |
| Latest user message text | Trimmed length MUST be `1..500` characters for follow-up mode (FR-013) | `400 Bad Request` (`INVALID_MESSAGE_LENGTH`) |

---

## 2. Response Contracts

### 2.1 Success (Streaming — HTTP `200 OK`)
- Headers:
  - `X-AtlasIQ-Model`: Active model ID serving the response (e.g. `gemini-4-hydrogen` or `gemini-3.5-flash-lite`).
  - `X-AtlasIQ-Fallback`: `'true'` if a backup model in the chain handled the request, `'false'` if the primary model succeeded.
- Returned via `createUIMessageStreamResponse({ stream: toUIMessageStream<ToolSet, ConsultantUIMessage>({ stream: probeResult.stream, originalMessages: messages, sendReasoning: true, messageMetadata: ({ part }) => part.type === 'start' ? probeResult.metadata : undefined }) })` (Vercel AI SDK v7 UI Message Stream protocol, `Content-Type: text/event-stream`).
- Server-side `probeAndLockModelStream` probes candidate models in order (skipping models in 60s `429` cooldown) within a `28_500 ms` total budget (`firstChunkMs` `4_500` / `4_500` / `4_000` / `4_000`, `chunkMs: 10_000`), setting `thinkingConfig: { thinkingLevel: 'low', includeThoughts: true }` for `gemini-4-hydrogen`/`gemini-3.8-flash` and `{ thinkingLevel: 'minimal', includeThoughts: false }` for `gemini-3.5-flash-lite`/`gemini-3.1-flash-lite` (omitted for `gemma-*`).
- Failover stops immediately on `400`/`401`/`403` (non-retryable config/auth errors) or client abort (`499`), and fails over immediately before the first chunk on `429` (marking 60s cooldown), `404`, `5xx`, timeout, or empty stream.
- Attaches `ConsultantMessageMetadata` (`{ modelId, modelLabel, isFallback, fallbackFrom?, attemptIndex }`) on the `start` chunk so the client renders a subtle model/fallback badge.
- Emits reasoning parts (`part.type === 'reasoning'`) when supported by the active model, followed by incremental Markdown text deltas (`part.type === 'text'`).
- **Required Report Sections (when `mode === 'report'`, enforced via system prompt)**:
  1. **Executive Summary / Tóm tắt điều hành** (grounded in the active region & business scenario)
  2. **Market Evaluation — Needs, Wants, Demand & Behavior / Đánh giá thị trường (Nhu cầu – Mong muốn – Sức cầu – Hành vi)** (explicitly treating Layer 2/3 metrics as demand proxies; flagging `"Chưa có dữ liệu"` / `"No data"` for any `null` metric)
  3. **Priority Segments & Product Categories / Ngành hàng & Phân khúc ưu tiên**
  4. **Logistics Infrastructure, Competition & Site Score / Hạ tầng Logistics, Cạnh tranh & Điểm vị trí** (explicitly interpreting 3-ring score when attached, including `suitabilityScore = 0` exclusion explanation)
  5. **Actionable Recommendations & Field-Verification Checklist / Khuyến nghị hành động & Danh mục cần khảo sát thực địa**

### 2.2 Rate Limit Exceeded (HTTP `429 Too Many Requests`)
- Enforced at **5 requests per 60 seconds** per client IP (FR-015).
- Headers: `Retry-After: <seconds>`
- Body:
```json
{
  "code": "RATE_LIMITED",
  "message": "Rate limit exceeded. Please wait before retrying.",
  "retryAfterSeconds": 42,
  "fallbackReport": "## ..."
}
```
*(Note: `fallbackReport` is included when `mode === 'report'`, and omitted when `mode === 'followup'` so the client preserves the existing conversation and displays only the wait time.)*

### 2.3 AI Service Unavailable / Unconfigured (HTTP `503 Service Unavailable`)
- Returned when `GOOGLE_GENERATIVE_AI_API_KEY` / `GEMINI_API_KEY` is not configured, a non-retryable auth/request error (`401`/`403`/`400`) occurs, or all candidate models in the Gemini Free-Tier fallback chain fail before streaming begins.
- Body:
```json
{
  "code": "AI_UNAVAILABLE",
  "message": "AI service is temporarily unavailable. Serving deterministic fallback analysis.",
  "fallbackReport": "## ..."
}
```

### 2.4 Validation Error (HTTP `400 Bad Request`)
```json
{
  "code": "VALIDATION_ERROR",
  "message": "Follow-up message must be between 1 and 500 characters."
}
```

---

## 3. Client-Side Contract (`AiConsultantDialog`)

- **Transport**: Static `new DefaultChatTransport({ api: '/api/analyze' })` (no hook-level `body` to avoid stale closures per AI SDK v7 troubleshooting guide). Dynamic `regionContext`, `scenario`, `language`, `siteEvaluation` (when attached), and `mode` are passed per request via `sendMessage({ text }, { body: { ... } })`.
- **Dual-Timer Watchdog**:
  - Server-side `probeAndLockModelStream` (`28_500 ms` total budget across candidates, per-model `firstChunkMs` `4_000–4_500 ms`) + `streamText` `chunkMs: 10_000`.
  - Client-side fallback mirror: `INITIAL_RESPONSE_TIMEOUT_MS = 16_000` while `chatStatus === 'submitted'` (allowing multi-model failover headroom before first chunk), `INACTIVITY_TIMEOUT_MS = 10_000` while `chatStatus === 'streaming'` (reset on every reasoning/text part update), and `HARD_CAP_TIMEOUT_MS = 30_000` (from submit start) to handle offline/network stalls before headers arrive.
- **Abort Hygiene**: Calling `stop()` on button click or dialog close aborts the active `fetch` request, triggers `req.signal` on the server, and preserves already-rendered partial text without stale updates.
- **Fallback Mode Contract**:
  - Displays clear fallback banner explaining why fallback is active (`offline`, `unconfigured`, `timeout`, `rate_limited`, `service_error`).
  - Renders deterministic Markdown report via `Streamdown`.
  - Disables follow-up input and suggested questions.
  - Displays **"Retry live AI"** / **"Thử lại AI trực tiếp"** CTA button.
