# API Contract: `/api/analyze` Extensions

**Feature**: `008-wemap-routing-site-compare`
**Endpoint**: `POST /api/analyze`
**Backward Compatibility**: 100% additive / optional fields. Existing feature 007 payloads validate and respond identically.

---

## Request Payload Additions

### 1. Optional Fields on `siteEvaluation` (`SiteEvaluationPayload`)

```json
{
  "siteEvaluation": {
    "center": [107.5847, 16.4637],
    "radiusKm": 3,
    "estimatedPopulation": 68420,
    "competitorCount": 5,
    "logisticsHubCount": 4,
    "companyCount": 94,
    "roadLengthKm": 142.3,
    "roadSegmentsCount": 512,
    "businessDensity": 3.32,
    "suitabilityScore": 74,
    "isExclusionTriggered": false,
    "resolvedAddress": "01 Lê Lợi, Phường Thuận Hóa, Thành phố Huế",
    "resolvedRegionName": "Phường Thuận Hóa"
  }
}
```

| Field | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `resolvedAddress` | `string \| null \| undefined` | Optional, trimmed, max ~300 chars | Preferred from `feature.address` via reverse geocoder |
| `resolvedRegionName` | `string \| null \| undefined` | Optional, trimmed, max ~160 chars | Ward/province name resolved from Layer 2 boundaries |

### 2. Optional `comparisonSites` (`SiteComparisonPayload`)

```json
{
  "comparisonSites": {
    "siteA": {
      "center": [107.5847, 16.4637],
      "radiusKm": 3,
      "estimatedPopulation": 68420,
      "competitorCount": 5,
      "logisticsHubCount": 4,
      "companyCount": 94,
      "roadLengthKm": 142.3,
      "roadSegmentsCount": 512,
      "businessDensity": 3.32,
      "suitabilityScore": 74,
      "isExclusionTriggered": false,
      "resolvedAddress": "01 Lê Lợi, Phường Thuận Hóa, Thành phố Huế",
      "resolvedRegionName": "Phường Thuận Hóa"
    },
    "siteB": {
      "center": [107.6012, 16.4589],
      "radiusKm": 3,
      "estimatedPopulation": 51200,
      "competitorCount": 2,
      "logisticsHubCount": 6,
      "companyCount": 61,
      "roadLengthKm": 118.6,
      "roadSegmentsCount": 430,
      "businessDensity": 2.16,
      "suitabilityScore": 79,
      "isExclusionTriggered": false,
      "resolvedAddress": "42 Hùng Vương, Phường Phú Hội, Thành phố Huế",
      "resolvedRegionName": "Phường Phú Hội"
    }
  }
}
```

| Field | Type | Notes |
| :--- | :--- | :--- |
| `comparisonSites` | `SiteComparisonPayload \| undefined` | When provided, prompt/mock/fallback switch to structured A vs B comparison referencing both sites' quantitative metrics, deltas, exclusion flags, and resolved addresses. |

---

## Response Behavior

- **No changes to response stream format** (Vercel AI SDK UI message stream in live & mock modes, structured fallback text on upstream errors).
- **Session keying**: When `comparisonSites` is attached, client session key incorporates both Site A and Site B coordinates/scores so switching between single-site and comparison consultations never collides with cached transcripts.
- **Validation**:
  - `resolvedAddress` and `resolvedRegionName` are validated as `z.string().trim().max(...).nullable().optional()`.
  - `comparisonSites` is validated as `z.object({ siteA: siteEvaluationSchema, siteB: siteEvaluationSchema }).optional()`.
  - Existing payloads lacking these optional fields continue to pass strict schema validation.
