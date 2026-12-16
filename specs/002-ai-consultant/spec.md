# Feature Specification: AI Strategic E-Commerce Consultant

**Feature Branch**: `002-ai-consultant`

**Created**: 2026-12-01

**Status**: Draft

**Input**: User description: "làm tính năng AI consultant dùng vercel ai sdk @[tmp/tmdt_plan.md] @[tmp/phan_cong_chi_tiet.md]"

## Clarifications

### Session 2026-12-01

- Q: When a consultation report already exists and the user changes the region, business scenario, language, or runs a new site evaluation, how should the system handle the previous report? → A: Retain consultation sessions temporarily in browser session memory keyed by `(region, scenario, language, siteEvaluation)`; switching to an unanalyzed context shows a clean ready-to-generate state, while returning to a previously analyzed context restores its report and follow-up conversation (all session state is cleared on page reload).
- Q: When the system enters graceful fallback mode (because the AI service is temporarily unavailable) or when a follow-up question encounters a connection error, how should follow-up Q&A behave? → A: Disable follow-up Q&A while the report is in fallback mode and display a **"Retry live AI"** action; if the primary report succeeded via live AI and a subsequent follow-up question fails, preserve all prior report and conversation content and display an inline error message with a retry button for that specific question.
- Q: When the user has run the 3-Concentric-Ring Site Evaluation tool and then selects a different region on the map (or wants a region-only overview without the pinned site), how should site evaluation attachment be handled? → A: Automatically attach the site evaluation when the evaluated point lies within the currently selected region (or in National view) with an in-dialog toggle to include or exclude it; if the evaluated point lies outside the currently selected region, default to detached with a short explanatory note (while still allowing the user to opt in manually).
- Q: How long should the system wait for the initial AI response before falling back, and how should the "within 2 seconds" fallback criterion be measured? → A: Wait up to **10 seconds without receiving any activity signal** from the AI service (do not interrupt while the AI is actively reasoning and sending progress signals), subject to a **30-second hard cap**; once a connection failure, offline state, or timeout threshold is detected, render the structured fallback report within **2 seconds** (or within 2 seconds of clicking generate when offline or the service is unconfigured).
- Q: Since the application is publicly accessible without login, how should AI request frequency be controlled to prevent rapid bursts or excessive operating costs? → A: Enforce a rate limit of **5 requests per minute** per access source; when exceeded, display a clear temporary limit notice with the wait time and automatically serve a structured fallback report for primary report generation (for follow-up questions, preserve the existing conversation and display the retry wait time).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Generate a Strategic Consultation Report Grounded in 4-Layer Regional Data (Priority: P1)

While exploring the market map with a selected administrative area (Province/City or Ward/Commune/Special Zone), the user opens the **AI Consultant** dialog to request a strategic analysis report. The system displays a transparent summary of the active region's actual indicators (population, density, EBI, purchasing power, logistics infrastructure, and retail points), then streams a structured strategic report in real time following the *Needs – Wants – Demand – Behavior* framework with clear, actionable recommendations.

**Why this priority**: This delivers the core decision-support value of the AI feature: turning raw figures across the four spatial data layers into grounded strategic insights so users do not have to manually synthesize scattered metrics.

**Independent Test**: Can be tested independently by selecting any Province/City or Ward/Commune on the map, opening the AI Consultant dialog, triggering report generation, and verifying that the report streams incrementally with all required sections, accurately cites the selected region's data, and matches the active interface language (Vietnamese or English).

**Acceptance Scenarios**:

1. **Given** the user has selected a region with complete 4-layer data on the map (e.g., Hanoi or a key urban ward), **When** the user opens the AI Consultant dialog and triggers analysis, **Then** the system displays the active region's data summary and streams a structured strategic report covering: market evaluation using the *Needs – Wants – Demand – Behavior* framework, priority product categories/segments, logistics infrastructure & competitive assessment, and actionable recommendations with field-verification reminders.
2. **Given** the selected region has missing metrics (no data available) or estimated/interpolated figures, **When** the report is generated, **Then** the context summary explicitly displays "No data" / "Chưa có dữ liệu" (never coercing missing values to `0`), and the consultation transparently acknowledges data gaps or estimation status instead of fabricating figures.
3. **Given** the user is viewing the application in English (or Vietnamese), **When** the user requests an analysis, **Then** all dialog headings, context summary labels, and generated strategic content are returned in the active language.
4. **Given** the external AI service is temporarily unavailable or times out, **When** the user requests an analysis, **Then** the system clearly indicates fallback mode and immediately provides a structured fallback strategic assessment computed directly from the region's available indicators.

---

### User Story 2 - Select Target Business Scenario and Incorporate 3-Concentric-Ring Site Score (Priority: P2)

AtlasIQ's three target user groups (O2O Brands/E-Commerce Sellers, SME Retail Chains, and Last-Mile Logistics Operators) have distinct decision criteria. Inside the AI Consultant dialog, users can choose the business scenario matching their objective. If the user has recently run the **3-Concentric-Ring Site Evaluation (0–3km)** tool on the map, the AI Consultant attaches the suitability score and ring metrics to the analysis context to tailor recommendations to that specific site.

**Why this priority**: Generic commentary lacks sufficient depth for real store-opening or hub-placement decisions. Tailoring advice across the three business scenarios and connecting it with 3-ring spatial scoring makes recommendations practical and unifies the platform's analytical modules.

**Independent Test**: Can be tested independently by: (a) switching across all three business scenarios for the same region and verifying that strategic focus and recommendations shift clearly per business model; (b) running the 3-ring site evaluation at a map point, opening the AI Consultant, and confirming that the suitability score and 3km reachable population/POI counts appear in the context summary and are explicitly interpreted in the report.

**Acceptance Scenarios**:

1. **Given** the user has selected a region and opened the AI Consultant dialog, **When** the user selects **"O2O Showroom / Satellite Fulfillment Hub"** and triggers analysis, **Then** the report focuses on e-commerce readiness (EBI), average order value (AOV), online order volume, and feasibility of express delivery / omnichannel experience.
2. **Given** the user selects **"SME Retail Chain Expansion (Cosmetics, Fashion, FMCG)"**, **When** analysis is triggered, **Then** the report focuses on youth/working-age demographic share (Gen Z and working-age cohorts), average monthly income, saturation of competing malls/supermarkets, and convenience of nearby postal/delivery access.
3. **Given** the user selects **"Last-Mile Logistics Post Office / Transfer Hub Placement"**, **When** analysis is triggered, **Then** the report contrasts population density and online order demand against existing post-office/warehouse density to pinpoint underserved delivery zones.
4. **Given** the user has just evaluated a specific map location using the 3-Concentric-Ring tool (including the exclusion case where `suitabilityScore = 0` because reachable population within 3km is under 5,000), **When** the user opens the AI Consultant and runs analysis, **Then** the dialog displays the attached site evaluation summary card and the AI report directly explains what that score means for the final recommendation.

---

### User Story 3 - Contextual Follow-Up Q&A and One-Click Report Copy (Priority: P3)

After receiving the initial strategic report for a region and scenario, the user can ask follow-up questions directly inside the dialog (e.g., *"What price tier fits Gen Z buyers here?"* or *"What is the biggest risk of opening a store in this area?"*), pick from suggested quick questions, stop an in-progress response at any time, and copy the report into business planning documents.

**Why this priority**: Elevates the experience from a static report generator to an interactive decision assistant while remaining fully independent of the core P1 and P2 value.

**Independent Test**: Can be tested independently by completing a P1/P2 report, sending 1–2 follow-up questions (typed or selected from suggestions), confirming answers stay grounded in the active region's data, and verifying the stop-generation and copy-to-clipboard actions.

**Acceptance Scenarios**:

1. **Given** the initial strategic report has finished generating in the AI Consultant dialog, **When** the user submits a follow-up question or clicks a suggested question, **Then** the system streams a contextual reply grounded in the current region's 4-layer data without requiring the user to restate metrics.
2. **Given** the system is currently generating a report or follow-up reply, **When** the user clicks the stop button, **Then** generation halts immediately, preserves the partial content already rendered, and allows the user to submit a new request or close the dialog.
3. **Given** a report has been generated, **When** the user clicks the copy button, **Then** the full strategic report is copied to the clipboard with a brief confirmation indicator.

---

### Edge Cases

- **No specific region selected on the map**: The user opens the AI Consultant immediately upon entering the app (National view). The system displays a gentle prompt recommending selection of a Province/City or Ward/Commune for localized depth, while still allowing generation of a National-level overview report using Country-level data.
- **Changing region, scenario, language, or site evaluation when a previous report exists**: When the user switches to a different context tuple `(region, scenario, language, siteEvaluation)`, the system immediately updates the context summary card; if the new tuple has no report yet, it shows a clean ready-to-generate state, whereas returning to a previously analyzed tuple in the same browser session restores its report and follow-up history (all temporary session data is cleared on page reload).
- **Region with partially or completely missing data layers**: For example, a ward lacking top product category data or falling outside demo POI coverage. The system still allows report generation from available layers while clearly marking missing layers as "No data" / "Chưa có dữ liệu" and flagging confidence limitations.
- **Site evaluation score equals 0 due to the exclusion threshold (< 5,000 people within 3km)**: The AI Consultant must explicitly explain that the score of `0` results from failing to meet the minimum reachable population threshold for viable operations, and advise surveying an alternative location or broader catchment instead of recommending opening on-site.
- **Site evaluation point lies outside the currently selected region**: If the user scores a location in Region A and then selects Region B before opening the AI Consultant, the system defaults to NOT attaching Region A's site evaluation to Region B's context, displaying a brief explanatory note while still allowing the user to manually toggle attachment back on if desired for reference.
- **Off-topic, empty, or overly long follow-up questions**: The submit button is disabled when input is empty; inputs exceeding the character limit display a clear validation message; off-topic questions unrelated to e-commerce market or GIS analysis are politely redirected back to the active region's market data.
- **Repeated generate clicks or closing the dialog mid-stream**: The generate button is locked while a request is in flight to prevent duplicate submissions; closing the dialog mid-generation cleanly cancels the active request so no stale UI updates occur.
- **Connection failure during follow-up Q&A or while in fallback mode**: While a session is in fallback mode, follow-up input is disabled and a **"Retry live AI"** button is shown to regenerate via live AI once available; if the primary report succeeded via live AI and a later follow-up question fails, the system preserves all prior report and conversation turns and shows an inline error message with a retry action for that specific question.
- **Exceeding the rate limit (more than 5 requests/minute from the same access source)**: For a new report request, the system clearly notifies the user of the temporary limit with the wait time and immediately serves a structured fallback report (disabling follow-up input with a "Retry live AI" button); for a follow-up question, the system preserves the existing report and conversation and displays the temporary limit notice with the retry wait time.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The system MUST allow users to open the **AI Strategic Consultant** dialog from the main navigation bar and from the selected region's analytics drawer (or from the site evaluation results panel).
- **FR-002**: Before and during analysis, the system MUST display a clear summary of the data context used for consultation, including: the selected region's name and administrative tier (Country / Province-City / Ward-Commune-Special Zone), key metrics from Layer 2 (population, density), Layer 3 (EBI, average monthly income, AOV), Layer 4 (logistics hub count and retail/competitor count), and the 3-Concentric-Ring Site Evaluation summary (when present). When a 3-Concentric-Ring result exists, the system MUST automatically attach it if the evaluated point falls within the selected region (or in National view) with an in-dialog toggle to attach/detach it; if the point lies outside the selected region, the system MUST default to detached with a brief explanatory note (while allowing the user to manually enable attachment). Toggling site evaluation attachment counts as a context change under FR-011.
- **FR-003**: The system MUST allow users to select one of 3 target business scenarios before running analysis:
  1. **E-Commerce Brands & Sellers (O2O)** — opening an experience showroom or satellite express-delivery hub (default pre-selected scenario).
  2. **SME Retail Chains (Cosmetics, Fashion, FMCG)** — expanding retail locations targeting young demographics and manageable competition.
  3. **Last-Mile Logistics Operators** — placing post offices or transfer hubs in high-demand, infrastructure-underserved clusters.
  Users MUST be able to trigger report generation in a single click using the pre-selected default scenario.
- **FR-004**: The system MUST assemble all available quantitative metrics from the active region's 4 data layers and attached 3-Concentric-Ring site evaluation (when enabled) as the sole quantitative foundation for analytical claims in the consultation report.
- **FR-005**: Every generated strategic report MUST follow a clear, scannable structure (section headings and bullet points), apply the *Needs – Wants – Demand – Behavior* framework (distinguishing raw population scale from actual online purchasing demand via proxy indicators), and include concrete action recommendations alongside items to verify during field surveys.
- **FR-006**: The system MUST enforce strict null-safety and grounding: every missing metric MUST be represented as "No data" / "Chưa có dữ liệu" (never coerced to `0`), and the AI assistant MUST explicitly state data limitations rather than inferring or fabricating missing values (without cluttering UI tiles or AI reports with official-vs-estimated provenance badges).
- **FR-007**: The system MUST display generated reports and follow-up replies incrementally in real time, accompanied by a clear processing/status indicator and a stop button allowing users to halt generation at any time.
- **FR-008**: The system MUST support contextual follow-up Q&A within the same dialog session after a primary report has been successfully generated by live AI (including at least 3 suggested questions tailored to the active business scenario), preserving the active region's data context across turns (up to 10 follow-up turns per session). If a follow-up request encounters a connection or service failure, the system MUST preserve all prior report and conversation content and display a clear inline error with a retry action for that specific question.
- **FR-009**: The system MUST provide full Vietnamese–English bilingual support, automatically synchronizing dialog labels, context summaries, generated reports, and follow-up answers with the application's active language.
- **FR-010**: The system MUST provide a structured graceful fallback mechanism: when the AI service is unavailable, rate-limited, disconnected, or times out (**10 seconds without receiving any activity signal** — without interrupting active reasoning while progress signals continue — subject to a **30-second hard cap**), the system MUST display a clear fallback status banner, return a structured strategic analysis computed directly from the active region's real metrics and chosen scenario, disable follow-up input while in fallback mode, and provide a **"Retry live AI"** action to regenerate via live AI once available.
- **FR-011**: The system MUST manage consultation sessions in current browser session memory keyed by the tuple `(region, scenario, language, siteEvaluation)`: when the user changes the region, business scenario, language, or site evaluation attachment/result, the system MUST update the context summary immediately, display a clean ready-to-generate state for unanalyzed tuples, and restore the previously generated report and follow-up conversation when returning to an already-analyzed tuple (all temporary sessions are cleared on page reload).
- **FR-012**: The system MUST allow users to copy the full strategic report to the clipboard in a single action, and disable duplicate submission triggers while a request is already in flight.
- **FR-013**: The system MUST validate inputs before processing: reject empty follow-up submissions or messages exceeding 500 characters with a clear validation message, and safely handle partially missing data layers or National-view (unselected region) consultations.
- **FR-014**: The AI Consultant dialog MUST render cleanly in both Light and Dark themes, adapt smoothly to desktop and mobile viewports, and support smooth internal scrolling of report content without breaking the full-viewport map layout.
- **FR-015**: The system MUST enforce a rate limit of **5 requests per minute** per public access source; when exceeded, the system MUST display a clear temporary limit notice with the wait time and automatically serve a structured fallback report per FR-010 (for primary report requests), or preserve the conversation and display the retry wait time (for follow-up questions).

### Key Entities *(include if feature involves data)*

- **Consultation Region Context**: The input dataset representing the analyzed geography, including administrative identifiers (code, name, 3-tier administrative level), demographic metrics (population, density, gender ratio, 4 age cohorts, urbanization), purchasing power & e-commerce metrics (EBI, average monthly income, monthly online orders, AOV, top categories), aggregated logistics and retail competitor counts, and internal `DataProvenance` schema metadata (`official` / `estimated` / `missing`).
- **Business Scenario**: The user-selected strategic lens, taking one of three values: `O2O Showroom & Satellite Hub`, `SME Retail Chain`, or `Last-Mile Logistics`, which governs report emphasis and suggested follow-up prompts.
- **Site Evaluation Context**: Optional context attached from the 3-Concentric-Ring Site Evaluation tool (`0–1km`, `1–2km`, `2–3km`), containing evaluated coordinates, composite suitability score (`0–100`), estimated reachable population, nearby logistics and competitor counts, and exclusion-threshold status (`< 5,000` reachable population).
- **Consultation Session**: Temporary browser-session state identified by the tuple `(region, scenario, language, siteEvaluation)`, storing the primary strategic report, follow-up Q&A turns, and generation state (`idle` / `streaming` / `completed` / `stopped` / `fallback`); supports restoring prior sessions when switching between analyzed contexts within the same session and clears on page reload.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Users can open the dialog, confirm a scenario, and begin reading the first streamed lines of the strategic report within **3 seconds** of triggering analysis (under normal network conditions).
- **SC-002**: **100%** of quantitative figures cited in generated reports (population, density, EBI, income, AOV, POI counts, site score) match the active region's input data exactly, with **0%** instances of missing metrics coerced to `0` or fabricated values.
- **SC-003**: **100%** of reports generated across all 3 business scenarios demonstrate distinct strategic focus tailored to the chosen scenario and include actionable recommendations plus field-verification reminders framed around *Needs – Wants – Demand – Behavior*.
- **SC-004**: In **100%** of offline, AI-service-unavailable, or timeout test cases (exceeding 10 seconds with no activity signal or hitting the 30-second hard cap), the system displays a structured fallback report with a clear status notice within **2 seconds** of detecting the failure or timeout (and within 2 seconds of clicking generate when offline or unconfigured), with no UI freezes or cryptic technical errors.
- **SC-005**: Non-technical test users can complete the full end-to-end flow—select region → open AI Consultant → select scenario → generate report → copy result—in **under 60 seconds** on their first attempt with at least a **95%** completion rate.
- **SC-006**: When switching between Vietnamese and English, **100%** of UI labels, data context cards, and newly generated reports remain consistent with the active language.

## Assumptions

- **No authentication or long-term history persistence**: Aligned with an open-access analytical platform requiring no user accounts or persistent storage, consultation sessions are held temporarily in browser memory keyed by context tuple during the active session and cleared on page reload.
- **Single-region analysis scope (v1)**: Version 1 focuses on analyzing one active region (Province/City, Ward/Commune, or National overview) combined with at most one 3-Concentric-Ring site evaluation result. Side-by-side multi-region AI comparison for Compare Mode is deferred to a future iteration.
- **Dependency on 4-layer datasets and Site Evaluation tool**: Report richness depends on the regional metrics provided by the 4 market data layers (administrative boundaries, demographics, purchasing power & EBI, logistics & retail POIs) and outputs from the 3-Concentric-Ring Site Evaluation tool.
- **Regional POI coverage**: Because logistics and retail POI datasets are focused on primary demo cities (Hanoi, Ho Chi Minh City, Da Nang), regions outside detailed POI coverage explicitly show "No data" / "Chưa có dữ liệu" rather than asserting zero post offices or supermarkets.
- **Follow-up conversation & rate-limit bounds**: To keep consultations focused and manage operating costs in a public unauthenticated environment, each session is capped at 10 follow-up turns, 500 characters per follow-up question, and 5 AI requests per minute per access source.
- **Decision-support advisory role**: AI Consultant recommendations serve as spatial-data-grounded screening and hypothesis generation and do not replace on-site field surveys or formal financial due diligence.
