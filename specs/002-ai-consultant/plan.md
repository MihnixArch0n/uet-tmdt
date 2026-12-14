# Implementation Plan: AI Strategic E-Commerce Consultant

**Branch**: `002-ai-consultant` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/002-ai-consultant/spec.md` and user requirement: *"sử dụng gemini 4 hydrogen và vercel ai sdk để làm ai consultant"*.

## Summary

Upgrade AtlasIQ's placeholder AI Consultant (`src/app/api/analyze/route.ts` and `src/components/decision/AiConsultantDialog.tsx`) into a production-ready, grounded **AI Strategic E-Commerce Consultant** powered by a **Google Gemini Free-Tier Fallback Chain** (`gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite`, overridable via optional `GEMINI_MODELS`) and the **Vercel AI SDK** (`ai` v7, `@ai-sdk/google` v4, `@ai-sdk/react` v4). The feature synthesizes all 4 spatial data layers plus optional 3-Concentric-Ring Site Evaluation results (`0–3km`) into real-time streamed Markdown reports (rendered with `streamdown`) with AI SDK `messageMetadata` model badges, tailored to 3 business scenarios (*O2O Showroom / Satellite Hub*, *SME Retail Chain*, *Last-Mile Logistics*) under the *Needs – Wants – Demand – Behavior* framework, with bilingual VI/EN sync, contextual follow-up Q&A (up to 10 turns), in-memory session caching keyed by `(region, scenario, language, siteEvaluation)`, 5 req/min serverless rate limiting, 60s per-model 429 cooldown with pre-stream fail-fast probing, and a deterministic fallback engine.

## Technical Context

**Language/Version**: TypeScript 5 (strict mode), Next.js 16.4.6 (App Router, Turbopack), React 19.3.0  
**Primary Dependencies**:
- Existing: `zustand` (`^5.1.0`), `@turf/turf` (`^7.4.0`), `lucide-react` (`^1.77.0`), `tailwindcss` (`4.3.3`), `shadcn` (`^4.23.0`)
- To install: `ai` (`^7.0.186`), `@ai-sdk/google` (`^4.0.129`), `@ai-sdk/react` (`^4.0.191`), `zod` (`^4.6.7`), `streamdown` (`^2.8.1`), and devDependency `tsx`  
**Storage**: None / Zero-Backend (static GIS assets in `public/data/`, temporary consultation sessions in browser memory `Map` cleared on page reload, in-memory server rate-limit sliding window)  
**Testing**: Node built-in test runner via `tsx --test tests/unit/**/*.test.ts` (resolving `tsconfig.json` `@/*` path aliases) for unit-testing pure AI modules (prompt builder, deterministic fallback, rate limiter, context assembler, Zod validator) + `pnpm run lint` + `pnpm run build` + manual/Playwright interactive verification across desktop & mobile viewports, Light/Dark themes, and VI/EN languages  
**Target Platform**: Web application deployed to Vercel Serverless (Node.js runtime for Route Handlers with `maxDuration = 30`)  
**Project Type**: Full-stack Next.js App Router web application (single-repository client-centric GIS platform)  
**Performance Goals**:
- First streamed lines visible within **3 seconds** (SC-001) using `gemini-4-hydrogen` with `thinkingLevel: 'low'`
- Deterministic fallback rendered within **2 seconds** of offline/unconfigured/timeout/429 detection (SC-004; target < 200ms locally)
- Maintain **60fps** MapLibre GL canvas performance via atomic Zustand selectors and zero GeoJSON/transcript storage in Zustand  
**Constraints**:
- Zero external database/Redis backend (Constitution Principle I)
- Strict null-safety: missing metrics MUST remain `null` ("No data" / "Chưa có dữ liệu"), never coerced to `0` (FR-006, Constitution Principles III & VI)
- Dual timeout watchdog: **10s inactivity** (reset on any reasoning/text chunk) + **30s hard cap** (FR-010)
- Public unauthenticated rate limit: **5 requests/minute** per IP (FR-015); max **10 follow-up turns** & **500 chars** per follow-up message (FR-008, FR-013)  
**Scale/Scope**: Single-region consultation (Country, 34 Provinces/Cities, 3,321 Wards/Communes/Special Zones) + optional 3-Concentric-Ring site evaluation; 1 primary Route Handler, 6 modular TypeScript utilities under `src/lib/ai/`, 1 dialog container with focused subcomponents, and 3 UI entry points (`Navbar`, `DetailDrawer`, `SiteSelectionTool`).

## Constitution Check

*GATE: Evaluated before Phase 0 research and re-verified after Phase 1 design.*

| Principle | Gate Requirement | Pre-Design Status | Post-Design Status | Design Verification |
| :--- | :--- | :--- | :--- | :--- |
| **I. Static-First & Zero-Backend GIS** | No VPS/DB/Redis; spatial ops client-side via `@turf/turf` | PASS | PASS | Site-in-region containment runs client-side with `@turf/turf`; POI aggregation reads static `public/data/pois.geojson`; rate limiting uses in-memory sliding window; sessions stay in browser memory. |
| **II. SSR Safety & WebGL Isolation** | No browser APIs during SSR; `[lng, lat]` coordinates | PASS | PASS | All AI UI components use `'use client'`; `SiteEvaluationContext.center` strictly enforces `[lng, lat]`; no MapLibre imports in AI modules. |
| **III. Strict Schema Contracts & Null-Safety** | Adhere to `src/types/market.ts`; `null` preserved, never coerced to `0` | PASS | PASS | `src/types/ai-consultant.ts` extends contracts without mutating `src/types/market.ts`; Zod schema and UI context card explicitly preserve `null` as `"No data"` / `"Chưa có dữ liệu"`. |
| **IV. Atomic State & 60fps Performance** | Atomic Zustand selectors; no large payloads in store | PASS (remediates existing violation) | PASS | Refactor `AiConsultantDialog`, `DetailDrawer`, `Navbar`, and `SiteSelectionTool` to atomic selectors. Session history `Map` and POI cache live outside Zustand. |
| **V. Grounded AI Decision Advisory** | Next.js Route Handler `/api/analyze`, Vercel AI SDK, Gemini 4 Hydrogen + lightweight fallback, *Needs–Wants–Demand–Behavior*, 3 scenarios, graceful fallback | PASS | PASS | `src/app/api/analyze/route.ts` uses `createGoogle` (`@ai-sdk/google` v4) + `probeAndLockModelStream` (`src/lib/ai/models.ts`) across `gemini-4-hydrogen` → `gemini-3.8-flash` → `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` with 60s 429 cooldown, `streamText` (`instructions`, per-model `firstChunkMs`, `chunkMs: 10_000`, `totalMs` within `28_500`), and `createUIMessageStreamResponse` with `messageMetadata` model badges, grounded exclusively in 4-layer + 3-ring data, with shared deterministic fallback (`src/lib/ai/fallback.ts`). |
| **VI. 3-Tier Admin Model, Sovereignty & Data Integrity** | 3-tier hierarchy, strict null-safety, demand proxies | PASS | PASS | `ConsultationRegionContext` supports 3-tier `country -> province -> ward`, preserves internal `DataProvenance` schema without rendering UI provenance badges, retains the brief ward parent-province reference note in `ContextSummaryCard`, and prompts frame Layer 2/3 metrics as demand proxies. |

**Gate Result**: **ALL GATES PASS** — Zero Constitution violations; no entries required in Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/002-ai-consultant/
├── plan.md                      # This file (/speckit-plan output)
├── research.md                  # Phase 0 research decisions (Gemini 4 Hydrogen, AI SDK v7, Streamdown, fallback, rate limit)
├── data-model.md                # Phase 1 entity schemas & session state machine
├── quickstart.md                # Phase 1 runnable validation & E2E verification scenarios
├── contracts/
│   └── analyze-api.md           # Phase 1 POST /api/analyze request/response & streaming contract
└── tasks.md                     # Phase 2 output (/speckit-tasks - NOT created by /speckit-plan)
```

### Source Code (repository root)

```text
src/
├── app/
│   ├── api/
│   │   └── analyze/
│   │       └── route.ts                 # Upgraded: Gemini 4 Hydrogen + Vercel AI SDK streamText + Zod + 5 req/min rate limit
│   └── globals.css                      # Updated: add @source "../node_modules/streamdown/dist/*.js";
├── types/
│   ├── market.ts                        # Existing authoritative Layer 1-4 contracts (unchanged)
│   └── ai-consultant.ts                 # New: BusinessScenario, ConsultationRegionContext, SiteEvaluationContext, ConsultationSession
├── lib/
│   ├── ai/
│   │   ├── models.ts                    # New: 4-model Free-Tier fallback chain, 60s 429 cooldown, error classifier, pre-stream probe
│   │   ├── schema.ts                    # New: Zod request validation schemas (500-char & 10-turn bounds)
│   │   ├── prompts.ts                   # New: Grounded system prompt builder (Needs-Wants-Demand-Behavior, 3 scenarios, VI/EN, null-safety)
│   │   ├── fallback.ts                  # New: Deterministic structured fallback report generator (shared client/server)
│   │   ├── rateLimit.ts                 # New: In-memory 5 req/min sliding-window IP rate limiter
│   │   ├── context.ts                   # New: 4-layer context assembler, POI coverage aggregator, session key builder
│   │   └── siteAttachment.ts            # New: Client-side @turf/turf point-in-region check for 3-ring auto-attach/detach
│   └── i18n/
│       └── translations.ts              # Updated: Complete VI/EN keys for scenarios, context badges, fallback banners, Q&A, copy, errors
└── components/
    ├── decision/
    │   ├── AiConsultantDialog.tsx       # Upgraded: useChat + DefaultChatTransport, dual-timer watchdog, session Map, Streamdown
    │   ├── ContextSummaryCard.tsx       # New: Transparent 4-layer + 3-ring context card with attach/detach toggle & null badges
    │   ├── ScenarioSelector.tsx         # New: 3 business scenario cards (O2O default, SME Retail, Last-Mile Logistics)
    │   ├── FollowUpPanel.tsx            # New: Suggested quick prompts (3+ per scenario), 500-char validated input, retry inline error
    │   └── SiteSelectionTool.tsx        # Updated: Atomic selectors + "Analyze with AI Consultant" entry-point button (FR-001)
    ├── analytics/
    │   └── DetailDrawer.tsx             # Updated: Atomic Zustand selectors
    └── layout/
        └── Navbar.tsx                   # Updated: Atomic Zustand selectors

tests/
└── unit/
    └── ai-consultant/
        ├── models.test.ts               # Unit tests: Free-Tier fallback chain, 60s 429 cooldown, error classifier, pre-stream probe
        ├── prompts.test.ts              # Unit tests: 3 scenarios, VI/EN, null transparency, score=0 exclusion
        ├── fallback.test.ts             # Unit tests: deterministic fallback structure & zero-coercion check
        ├── rateLimit.test.ts            # Unit tests: 5 req/min sliding window & retryAfterSeconds
        └── schema.test.ts               # Unit tests: Zod validation (500-char cap, 10-turn cap, null-safe metrics)
```

**Structure Decision**: Single Next.js 16 App Router project following the existing `src/` vertical-slice layout in `AGENTS.md`. All AI business logic is modularized into pure, unit-testable modules under `src/lib/ai/`, cleanly separating server route orchestration (`src/app/api/analyze/route.ts`) from client UI components (`src/components/decision/`).

## Complexity Tracking

No Constitution violations were identified. All requirements are satisfied within AtlasIQ's static-first, zero-backend, atomic-state architecture.
