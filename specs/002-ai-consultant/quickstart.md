# Quickstart Validation Guide: AI Strategic E-Commerce Consultant

**Feature Branch**: `002-ai-consultant`  
**Spec**: [spec.md](./spec.md) | **Contract**: [contracts/analyze-api.md](./contracts/analyze-api.md)

---

## 1. Prerequisites

1. Node.js 20+ and `pnpm` v12+ installed.
2. Dependencies installed (`ai`, `@ai-sdk/google`, `@ai-sdk/react`, `zod`, `streamdown`).
3. Environment variable configured in `.env.local` (for live Gemini 4 Hydrogen testing):
   ```bash
   GOOGLE_GENERATIVE_AI_API_KEY="your-gemini-api-key"
   # Or alternatively:
   # GEMINI_API_KEY="your-gemini-api-key"
   ```
   *(Leaving the key unset is supported and tests the graceful fallback path.)*

---

## 2. Build, Lint & Unit Validation

Run from repository root (`/home/hplab/code/uet-tmdt`):

```bash
# 1. Lint check (must pass with 0 errors)
pnpm run lint

# 2. TypeScript typecheck & production build (must pass cleanly)
pnpm run build

# 3. Unit tests for prompt builder, fallback generator, rate limiter, and context assembly
pnpm test

# 4. Start local dev server
pnpm run dev
```

Open `http://localhost:3000` in desktop (`1440x900`) and mobile (`390x844`) viewports.

---

## 3. End-to-End Validation Scenarios

### Scenario A — Grounded 4-Layer Report Streaming (US1, SC-001, SC-002)
1. Click **Hà Nội** on the map (or select it via SearchBar).
2. Click **AI Consultant** from the Navbar or DetailDrawer.
3. Verify the context summary card displays: region name, administrative tier, population, density, EBI, avg monthly income, AOV, and POI counts — with `"No data"` / `"Chưa có dữ liệu"` for any `null` field (never `0`).
4. Leave the default scenario (**O2O Showroom / Satellite Fulfillment Hub**) selected and click **Generate**.
5. **Expected**:
   - First streamed Markdown lines appear within **3 seconds**.
   - Report includes all required sections (*Needs – Wants – Demand – Behavior*, priority categories, logistics/competition, actionable recommendations + field-verification checklist).
   - Every quantitative figure matches the context card exactly.

### Scenario B — Business Scenarios & 3-Ring Site Evaluation Attachment (US2, SC-003, FR-002)
1. Switch scenario to **SME Retail Chain** and generate → verify focus shifts to Gen Z / working-age demographics, income, and mall/supermarket competition.
2. Switch scenario to **Last-Mile Logistics** and generate → verify focus shifts to density/order demand vs. post-office/hub coverage.
3. Switch back to **O2O Showroom** → verify the previously generated report is immediately restored from session memory (FR-011).
4. Activate **Site Selection Tool**, click a point inside Hà Nội, then click **Analyze with AI Consultant** inside the site evaluation panel.
   - **Expected**: Site evaluation summary card is automatically attached with a toggle to detach; generated report interprets the score.
5. Select a different region (e.g., **TP. Hồ Chí Minh**) while the Hà Nội site evaluation is still present, and open AI Consultant.
   - **Expected**: Site evaluation defaults to **detached** with a brief explanatory note, while allowing manual toggle back on.
6. Test exclusion case (`suitabilityScore = 0` / reachable population `< 5,000`) → verify report explicitly explains the `< 5,000` exclusion threshold and advises surveying an alternative site.

### Scenario C — Follow-Up Q&A, Stop Generation & Copy (US3, FR-007, FR-008, FR-012)
1. After a live AI report completes, click one of the 3 scenario-tailored suggested questions.
   - **Expected**: Contextual answer streams incrementally without restating metrics.
2. Submit a custom follow-up question, then click **Stop** mid-stream.
   - **Expected**: Streaming halts immediately, partial text is preserved, and input remains usable.
3. Try submitting an empty message or a >500-character message.
   - **Expected**: Submit disabled for empty input; clear validation message shown for >500 chars.
4. Click **Copy Report** → verify full Markdown report is copied to clipboard with confirmation indicator.

### Scenario D — Bilingual Sync & Light/Dark Theme (FR-009, FR-014, SC-006)
1. Toggle language between **VI** and **EN** → verify dialog labels, context card, suggested questions, and newly generated reports match the active language.
2. Toggle **Light / Dark** mode → verify crisp contrast, readable Streamdown typography, and smooth internal scrolling on both desktop and mobile without breaking the `100vh` map canvas.

### Scenario E — Graceful Fallback & Rate Limiting (FR-010, FR-015, SC-004)
1. **Unconfigured / Offline**: Remove API key (or toggle browser Offline in DevTools) and click Generate.
   - **Expected**: Fallback banner + structured strategic report computed from real regional metrics renders within **2 seconds**; follow-up input is disabled; **"Retry live AI"** button is visible.
2. **Rate Limit (5 req/min)**: Trigger 6 requests within 60 seconds from the same browser.
   - **Expected**: 6th request returns HTTP `429` with `Retry-After`; primary report shows temporary limit notice with wait time and serves structured fallback report; follow-up request preserves existing conversation and displays retry wait time.
