---

description: "Actionable, dependency-ordered task list for AI Strategic E-Commerce Consultant (Gemini 4 Hydrogen + Vercel AI SDK v7)"
---

# Tasks: AI Strategic E-Commerce Consultant

**Input**: Design documents from `/specs/002-ai-consultant/`  
**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md), [data-model.md](./data-model.md), [contracts/analyze-api.md](./contracts/analyze-api.md), [quickstart.md](./quickstart.md)

**Organization**: Tasks are grouped by user story (P1 → P2 → P3) to enable independent implementation, testing, and incremental MVP delivery.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies on incomplete tasks)
- **[Story]**: User story label (`[US1]`, `[US2]`, `[US3]`) — omitted in Setup, Foundational, and Polish phases
- Exact repository-relative file paths are included in every task

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Install Vercel AI SDK v7, Google provider v4, Streamdown, Zod, and configure styling and environment documentation.

- [X] T001 Install `ai`, `@ai-sdk/google`, `@ai-sdk/react`, `zod`, and `streamdown` via `pnpm add`, install `tsx` as devDependency (`pnpm add -D tsx`), and add `"test": "tsx --test tests/unit/**/*.test.ts"` in `package.json`
- [X] T002 [P] Register Streamdown Tailwind v4 scan directive `@source "../node_modules/streamdown/dist/*.js";` in `src/app/globals.css`
- [X] T003 [P] Document `GOOGLE_GENERATIVE_AI_API_KEY` (and fallback `GEMINI_API_KEY`) environment variable setup in `.env.example`

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Shared TypeScript contracts, Zod validation schemas, rate limiter, bilingual dictionary keys, and atomic Zustand selector hygiene that block all user stories.

**⚠️ CRITICAL**: Complete all tasks in this phase before beginning User Story phases.

- [X] T004 Define AI Consultant TypeScript types (`BusinessScenario`, `DataProvenance`, `ConsultationDemographics`, `ConsultationEcommerce`, `ConsultationPoiSummary`, `ConsultationRegionContext`, `SiteEvaluationContext`, `ConsultationSession`, `SessionKey`, `RateLimitBucket`) in `src/types/ai-consultant.ts`, enforcing all canonical field types and nullable constraints in `data-model.md` (`BusinessScenario`, `DataProvenance`, `ConsultationDemographics.population`, `ConsultationDemographics.density`, `ConsultationDemographics.genderRatio`, `ConsultationDemographics.ageGroups`, `ConsultationDemographics.urbanizationRate`, `ConsultationDemographics.provenance`, `ConsultationEcommerce.ebiScore`, `ConsultationEcommerce.avgMonthlyIncome`, `ConsultationEcommerce.monthlyOnlineOrders`, `ConsultationEcommerce.avgOrderValue`, `ConsultationEcommerce.topCategories`, `ConsultationEcommerce.provenance`, `ConsultationPoiSummary.logisticsCount`, `ConsultationPoiSummary.retailCount`, `ConsultationPoiSummary.hasPoiCoverage`, `ConsultationPoiSummary.provenance`, `ConsultationRegionContext.code`, `ConsultationRegionContext.name`, `ConsultationRegionContext.level`, `ConsultationRegionContext.isNationalFallback`, `ConsultationRegionContext.demographics`, `ConsultationRegionContext.ecommerce`, `ConsultationRegionContext.poiSummary`, `SiteEvaluationContext.center`, `SiteEvaluationContext.radiusKm`, `SiteEvaluationContext.estimatedPopulation`, `SiteEvaluationContext.competitorCount`, `SiteEvaluationContext.logisticsHubCount`, `SiteEvaluationContext.suitabilityScore`, `SiteEvaluationContext.isExclusionTriggered`, `SiteEvaluationContext.isWithinSelectedRegion`, `SiteEvaluationContext.attached`, `ConsultationSession.key`, `ConsultationSession.status`, `ConsultationSession.messages`, `ConsultationSession.fallbackReport`, `ConsultationSession.fallbackReason`, `ConsultationSession.retryAfterSeconds`, `ConsultationSession.followUpCount`, `ConsultationSession.lastFailedFollowUp`, `ConsultationSession.updatedAt`, `RateLimitBucket.ipKey`, `RateLimitBucket.timestamps`, `RateLimitBucket.limit`, `RateLimitBucket.windowMs`)
- [X] T005 [P] Implement Zod request/payload validation schemas (`analyzeRequestSchema`, `regionContextSchema`, `siteEvaluationSchema`) in `src/lib/ai/schema.ts` per `contracts/analyze-api.md` and `data-model.md` (`BusinessScenario`, `ConsultationRegionContext.level`, `ConsultationDemographics.population`, `ConsultationEcommerce.ebiScore`, `SiteEvaluationContext.center`, `SiteEvaluationContext.suitabilityScore`, `ConsultationSession.followUpCount`) — preserving `null` metrics without zero-coercion, enforcing 1–500 char follow-up length, and allowing up to 11 `user` messages in `messages[]` (index `0` initial report trigger + max 10 follow-up turns)
- [X] T006 [P] Implement in-memory sliding-window IP rate limiter (5 requests per 60s window with stale-entry pruning and `retryAfterSeconds` calculation) in `src/lib/ai/rateLimit.ts` implementing `data-model.md` (`RateLimitBucket.ipKey`, `RateLimitBucket.timestamps`, `RateLimitBucket.limit`, `RateLimitBucket.windowMs`)
- [X] T007 [P] Expand VI/EN translation dictionary (`aiDialog` section: scenario titles/descriptions, context badges, "No data" / "Chưa có dữ liệu" labels, site attachment toggle/notes, fallback banners, retry live AI, stop/copy actions, suggested follow-up prompts, validation & rate-limit notices) in `src/lib/i18n/translations.ts`
- [X] T008 [P] Refactor `src/components/layout/Navbar.tsx` and `src/components/analytics/DetailDrawer.tsx` to use atomic Zustand selectors (eliminating full-store destructuring per Constitution Principle IV)

**Checkpoint**: Foundation ready — User Story implementation can begin.

---

## Phase 3: User Story 1 - Generate a Strategic Consultation Report Grounded in 4-Layer Regional Data (Priority: P1) 🎯 MVP

**Goal**: Users can select any administrative region (or National overview), open the AI Consultant dialog, inspect a transparent 4-layer data summary (with explicit `"No data"` / `"Chưa có dữ liệu"` for missing fields), stream a real-time Gemini 4 Hydrogen strategic report framed around *Needs – Wants – Demand – Behavior* in VI or EN, and receive a deterministic structured fallback report within 2 seconds if the AI service is offline, unconfigured, rate-limited, or times out.

**Independent Test**: Select Hà Nội (or a region with partial/missing data, or National view), open AI Consultant from Navbar or DetailDrawer, click Generate, verify context summary transparency, incremental streaming within 3s, exact figure grounding, VI/EN language sync, and fallback report rendering within 2s when offline or API key is unset.

### Implementation for User Story 1

- [X] T009 [P] [US1] Implement 4-layer regional context assembler, cached Layer 4 POI coverage aggregator (`public/data/pois.geojson`), National-view fallback builder, and deterministic session key generator (`buildSessionKey`) in `src/lib/ai/context.ts` per `data-model.md` (`ConsultationRegionContext.code`, `ConsultationRegionContext.name`, `ConsultationRegionContext.level`, `ConsultationRegionContext.isNationalFallback`, `ConsultationPoiSummary.logisticsCount`, `ConsultationPoiSummary.retailCount`, `ConsultationPoiSummary.hasPoiCoverage`, `ConsultationPoiSummary.provenance`, `ConsultationSession.key`)
- [X] T010 [P] [US1] Implement grounded system instructions builder (`buildConsultantInstructions`) in `src/lib/ai/prompts.ts` applying the *Needs – Wants – Demand – Behavior* framework, demand-proxy framing, strict null-safety ("never fabricate or coerce `null` to `0`"), official vs. estimated provenance notes, required 5-section Markdown structure, and bilingual VI/EN output
- [X] T011 [P] [US1] Implement deterministic structured fallback report generator (`buildFallbackReport`) in `src/lib/ai/fallback.ts` shared by server and client, computing real-metric strategic sections from `ConsultationRegionContext` while preserving `null` as `"No data"` / `"Chưa có dữ liệu"`
- [X] T012 [US1] Upgrade `POST /api/analyze` route handler in `src/app/api/analyze/route.ts` using `createGoogle` (`@ai-sdk/google` v4, `gemini-4-hydrogen`, `GOOGLE_GENERATIVE_AI_API_KEY || GEMINI_API_KEY`), `streamText` with `instructions`, `convertToModelMessages`, `abortSignal: req.signal`, `timeout: { firstChunkMs: 10_000, chunkMs: 10_000, totalMs: 30_000 }`, `providerOptions.google.thinkingConfig = { thinkingLevel: 'low', includeThoughts: true } satisfies GoogleLanguageModelOptions['thinkingConfig']`, `createUIMessageStreamResponse({ stream: toUIMessageStream({ stream: result.stream, sendReasoning: true }) })`, Zod validation (`400`), IP rate limit (`429` + `Retry-After` + `fallbackReport`), and `503` graceful fallback per `contracts/analyze-api.md`
- [X] T013 [P] [US1] Create `src/components/decision/ContextSummaryCard.tsx` displaying region name, administrative tier, Layer 2–4 metrics, official/estimated provenance indicator, and explicit `"No data"` / `"Chưa có dữ liệu"` badges for `null` fields (supporting National-view tip banner)
- [X] T014 [US1] Rebuild `src/components/decision/AiConsultantDialog.tsx` using atomic Zustand selectors, `@ai-sdk/react` `useChat` with static `new DefaultChatTransport({ api: '/api/analyze' })` and per-request `sendMessage({ text }, { body })`, `Streamdown` Markdown renderer, client-side dual-timer watchdog (10s inactivity reset on reasoning/text chunks + 30s hard cap), offline/429/503 deterministic fallback banner + `"Retry live AI"` button, duplicate-submit lock, and in-memory session `Map<SessionKey, ConsultationSession>` (per `data-model.md` `ConsultationSession.status`, `ConsultationSession.fallbackReport`, `ConsultationSession.fallbackReason`, `ConsultationSession.retryAfterSeconds`)

**Checkpoint**: User Story 1 (MVP) is independently functional — full 4-layer grounded streaming reports + graceful fallback + VI/EN sync + session memory work end-to-end.

---

## Phase 4: User Story 2 - Select Target Business Scenario and Incorporate 3-Concentric-Ring Site Score (Priority: P2)

**Goal**: Users can select among AtlasIQ's 3 target business scenarios (*O2O Showroom / Satellite Hub* [default], *SME Retail Chain*, *Last-Mile Logistics*), open AI Consultant directly from the Site Evaluation results panel, and have 3-Concentric-Ring (`0–3km`) site evaluation results automatically attached when inside the selected region (or detached with an explanatory note when outside) with an in-dialog toggle and explicit interpretation of the `suitabilityScore = 0` (`< 5,000` population) exclusion threshold.

**Independent Test**: Switch across all 3 scenarios for the same region and verify distinct strategic recommendations + session restoration; run Site Evaluation inside and outside the selected region, open AI Consultant from the Site Evaluation panel, verify auto-attach/detach + toggle behavior + score interpretation (including `score = 0` exclusion).

### Implementation for User Story 2

- [X] T015 [P] [US2] Implement client-side spatial containment helper (`evaluateSiteRegionAttachment`) in `src/lib/ai/siteAttachment.ts` using `@turf/turf` (`booleanPointInPolygon` against cached boundary GeoJSON with distance fallback and National-view auto-attach) per `data-model.md` (`SiteEvaluationContext.center`, `SiteEvaluationContext.isWithinSelectedRegion`, `SiteEvaluationContext.attached`, `SiteEvaluationContext.isExclusionTriggered`)
- [X] T016 [P] [US2] Create `src/components/decision/ScenarioSelector.tsx` rendering the 3 selectable business scenario cards (`o2o_showroom` pre-selected default, `sme_retail`, `last_mile_logistics`) per `data-model.md` (`BusinessScenario`)
- [X] T017 [US2] Extend `src/lib/ai/prompts.ts` and `src/lib/ai/fallback.ts` with scenario-specific strategic lenses for all 3 `BusinessScenario` values and explicit 3-Concentric-Ring site evaluation interpretation (including `< 5,000` reachable population / `suitabilityScore = 0` exclusion guidance)
- [X] T018 [US2] Extend `src/components/decision/ContextSummaryCard.tsx` to display the optional `SiteEvaluationContext` summary card (suitability score, 3km reachable population, logistics/competitor counts, exclusion warning badge) with an in-dialog attach/detach toggle and out-of-region explanatory note
- [X] T019 [US2] Integrate `ScenarioSelector`, `evaluateSiteRegionAttachment`, and site-attachment context tuple updates into `src/components/decision/AiConsultantDialog.tsx` so toggling site attachment or switching scenario updates `SessionKey` and restores/resets session state per FR-011
- [X] T020 [P] [US2] Refactor `src/components/decision/SiteSelectionTool.tsx` to use atomic Zustand selectors and add the **"Analyze with AI Consultant"** entry-point CTA button inside the site evaluation results panel (FR-001)

**Checkpoint**: User Stories 1 and 2 work seamlessly together and are independently testable.

---

## Phase 5: User Story 3 - Contextual Follow-Up Q&A and One-Click Report Copy (Priority: P3)

**Goal**: After a live AI report completes, users can ask contextual follow-up questions (typed or from 3+ scenario-tailored suggested prompts, up to 10 turns and 500 chars/message), stop an in-progress stream cleanly (including on dialog close), recover from individual follow-up failures with inline retry while preserving prior turns, and copy the full strategic report to the clipboard in one click.

**Independent Test**: Generate a live report, click a suggested prompt and submit a custom follow-up, test empty and >500-char validation, click Stop mid-stream, simulate a follow-up error to verify prior turns remain intact with inline retry, verify follow-up input is disabled in fallback mode, and verify one-click Copy Report.

### Implementation for User Story 3

- [X] T021 [P] [US3] Create `src/components/decision/FollowUpPanel.tsx` implementing 3+ scenario-tailored bilingual suggested questions, validated input (disabled when empty, inline error when `> 500` chars, disabled at 10-turn limit or in fallback mode), remaining-turn indicator, and inline error + retry button for failed follow-ups per `data-model.md` (`ConsultationSession.followUpCount`, `ConsultationSession.lastFailedFollowUp`)
- [X] T022 [US3] Wire follow-up conversation rendering (`message.parts` filtering `text` and optional collapsible `reasoning` status), `stop()` abort button, dialog-close mid-stream cancellation cleanup, follow-up error preservation (`lastFailedFollowUp`), and one-click **Copy Report** button with confirmation indicator into `src/components/decision/AiConsultantDialog.tsx`
- [X] T023 [US3] Enforce off-topic polite redirection and multi-turn regional grounding rules for `mode === 'followup'` in `src/lib/ai/prompts.ts` and `src/app/api/analyze/route.ts`

**Checkpoint**: All 3 user stories (P1, P2, P3) are complete and independently testable.

---

## Phase 6: Polish & Cross-Cutting Concerns

**Purpose**: Automated unit tests for core AI modules, responsive Light/Dark UI polish, and full Constitution Quality Gate verification.

- [X] T024 [P] Write unit tests for Zod payload validation (null preservation, 500-char limit, 11-user-message cap = 1 initial + 10 follow-up turns, `[lng, lat]` tuple) in `tests/unit/ai-consultant/schema.test.ts`
- [X] T025 [P] Write unit tests for system prompt grounding (3 scenarios, VI/EN, null-safety, `suitabilityScore = 0` exclusion) in `tests/unit/ai-consultant/prompts.test.ts`
- [X] T026 [P] Write unit tests for deterministic fallback report generator (all 3 scenarios, missing data `"No data"` / `"Chưa có dữ liệu"`, zero-coercion prevention) in `tests/unit/ai-consultant/fallback.test.ts`
- [X] T027 [P] Write unit tests for 5 req/min sliding-window rate limiter (`retryAfterSeconds`, window expiry, per-IP isolation) in `tests/unit/ai-consultant/rateLimit.test.ts`
- [X] T028 Polish Light/Dark theme contrast, desktop & mobile responsive modal sizing, and internal report scrolling in `src/components/decision/AiConsultantDialog.tsx`, `src/components/decision/ContextSummaryCard.tsx`, `src/components/decision/ScenarioSelector.tsx`, and `src/components/decision/FollowUpPanel.tsx` (FR-014)
- [X] T029 Run full verification suite (`pnpm test`, `pnpm run lint`, `pnpm run build`) and execute all 5 E2E scenarios in `specs/002-ai-consultant/quickstart.md` on desktop and mobile viewports
- [X] T030 Implement 4-model Google Gemini Free-Tier fallback chain, 60s 429 cooldown tracker, error classifier, and pre-stream probe in `src/lib/ai/models.ts` and integrate into `src/app/api/analyze/route.ts` with `X-AtlasIQ-Model` / `X-AtlasIQ-Fallback` headers and `GEMINI_MODELS` env override
- [X] T031 Add typed `ConsultantMessageMetadata` (`src/types/ai-consultant.ts`, `src/lib/ai/schema.ts`), VI/EN model fallback badge labels (`src/lib/i18n/translations.ts`), `INITIAL_RESPONSE_TIMEOUT_MS = 16_000` submit watchdog and model/fallback pills in `src/components/decision/AiConsultantDialog.tsx`, and comprehensive unit tests in `tests/unit/ai-consultant/models.test.ts`

---

## Dependencies & Execution Order

### Phase Dependencies
- **Phase 1 (Setup)**: No dependencies — start immediately.
- **Phase 2 (Foundational)**: Depends on Phase 1 — **BLOCKS** all User Story phases.
- **Phase 3 (US1 — P1 MVP)**: Depends on Phase 2.
- **Phase 4 (US2 — P2)**: Depends on Phase 2 and integrates with US1 UI/prompt files (`AiConsultantDialog.tsx`, `ContextSummaryCard.tsx`, `prompts.ts`, `fallback.ts`); `siteAttachment.ts`, `ScenarioSelector.tsx`, and `SiteSelectionTool.tsx` can start in parallel as soon as Phase 2 finishes.
- **Phase 5 (US3 — P3)**: Depends on Phase 3 (`AiConsultantDialog.tsx` & `/api/analyze`); `FollowUpPanel.tsx` can be built in parallel with US2.
- **Phase 6 (Polish & Verification)**: Depends on Phases 3–5 completion; unit tests (`T024`–`T027`) can run in parallel as soon as their corresponding `src/lib/ai/*` modules are complete.

### Parallel Execution Examples

```bash
# Phase 2 parallel foundation (after T004 types):
T005 (src/lib/ai/schema.ts)
T006 (src/lib/ai/rateLimit.ts)
T007 (src/lib/i18n/translations.ts)
T008 (src/components/layout/Navbar.tsx + src/components/analytics/DetailDrawer.tsx)

# Phase 3 (US1) parallel core modules:
T009 (src/lib/ai/context.ts)
T010 (src/lib/ai/prompts.ts)
T011 (src/lib/ai/fallback.ts)
T013 (src/components/decision/ContextSummaryCard.tsx)

# Phase 4 (US2) parallel independent components:
T015 (src/lib/ai/siteAttachment.ts)
T016 (src/components/decision/ScenarioSelector.tsx)
T020 (src/components/decision/SiteSelectionTool.tsx)

# Phase 6 parallel unit tests:
T024 (tests/unit/ai-consultant/schema.test.ts)
T025 (tests/unit/ai-consultant/prompts.test.ts)
T026 (tests/unit/ai-consultant/fallback.test.ts)
T027 (tests/unit/ai-consultant/rateLimit.test.ts)
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)
1. Complete **Phase 1 (Setup)** + **Phase 2 (Foundational)**.
2. Complete **Phase 3 (US1)** (`T009`–`T014`).
3. **STOP & VALIDATE**: Test Scenario A & Scenario E from `quickstart.md` — grounded 4-layer Gemini 4 Hydrogen streaming report + 2s deterministic fallback + VI/EN sync.

### Incremental Delivery
1. Setup + Foundational → Core contracts, Zod schemas, rate limiter, i18n ready.
2. Add **US1 (P1)** → Deployable MVP AI Consultant.
3. Add **US2 (P2)** → 3 business scenarios + 3-Concentric-Ring spatial attachment & `SiteSelectionTool` CTA.
4. Add **US3 (P3)** → Contextual follow-up Q&A (up to 10 turns), stop generation, inline retry, one-click copy.
5. Complete **Phase 6** → Unit tests + Light/Dark/mobile polish + `pnpm test` / `pnpm run lint` / `pnpm run build` gates.
