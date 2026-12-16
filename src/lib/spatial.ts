import * as turf from '@turf/turf';
import type {
  DemographicMetric,
  EcommerceMetric,
  PoiCategory,
} from '@/types/market';
import {
  DEFAULT_SITE_WEIGHTS,
  MIN_POPULATION_THRESHOLD,
  RING_CONFIGS,
  SITE_EVALUATION_RADIUS_KM,
  SITE_SCORING_BOUNDS,
  type ConcentricSiteAnalysisResult,
  type NormalizedSiteFactors,
  type RingBreakdown,
  type SiteWeights,
} from '@/types/site-selection';

export interface SiteScoringContextData {
  poisGeoJson?: GeoJSON.FeatureCollection | null;
  demographics?: DemographicMetric[] | null;
  ecommerce?: EcommerceMetric[] | null;
  boundaries?: GeoJSON.FeatureCollection[] | null; // ordered finest-first: [wards, provinces]
  weights?: Partial<SiteWeights>;
  locale?: 'vi' | 'en';
}

export interface ResolvedLocationMarketMetrics {
  regionCode: string | null;
  regionName: string | null;
  regionNameEn: string | null;
  density: number | null;
  ebiScore: number | null;
}

const LOGISTICS_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
]);
const COMPETITION_CATEGORIES = new Set<PoiCategory>(['mall', 'supermarket']);

/**
 * Min-Max normalizes a metric into [0, 100] using fixed national bounds.
 */
export function minMaxNormalize(
  value: number,
  min: number,
  max: number
): number {
  if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max)) {
    return 0;
  }
  if (max <= min) return 0;
  const pct = ((value - min) / (max - min)) * 100;
  return Math.min(100, Math.max(0, pct));
}

/**
 * Maps a geodesic distance (km) into one exclusive concentric ring:
 * - Ring 1: 0 <= d <= 1 km
 * - Ring 2: 1 < d <= 2 km
 * - Ring 3: 2 < d <= 3 km
 * - Outside 3 km or negative/NaN: null
 */
export function assignPoiRing(distanceKm: number): 1 | 2 | 3 | null {
  if (!Number.isFinite(distanceKm) || distanceKm < 0 || distanceKm > 3) {
    return null;
  }
  if (distanceKm <= 1) return 1;
  if (distanceKm <= 2) return 2;
  return 3;
}

function isValidLngLat(coords: unknown): coords is [number, number] {
  return (
    Array.isArray(coords) &&
    coords.length >= 2 &&
    typeof coords[0] === 'number' &&
    typeof coords[1] === 'number' &&
    Number.isFinite(coords[0]) &&
    Number.isFinite(coords[1]) &&
    coords[0] >= -180 &&
    coords[0] <= 180 &&
    coords[1] >= -90 &&
    coords[1] <= 90
  );
}

function isPointInFeatureBbox(
  lng: number,
  lat: number,
  bbox: unknown
): boolean {
  if (!Array.isArray(bbox) || bbox.length < 4) return true;
  const [minX, minY, maxX, maxY] = bbox;
  if (
    typeof minX !== 'number' ||
    typeof minY !== 'number' ||
    typeof maxX !== 'number' ||
    typeof maxY !== 'number'
  ) {
    return true;
  }
  return lng >= minX && lng <= maxX && lat >= minY && lat <= maxY;
}

function isFinitePositiveOrZero(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

/**
 * Resolves local population density (people/km2) and EBI score (0-100) for a point
 * by inspecting boundaries finest-first (ward -> province) and falling back up
 * parentCode to the 34-province official metrics when ward stats are absent.
 */
export function resolveLocationMarketMetrics(
  centerLngLat: [number, number],
  demographics: DemographicMetric[] = [],
  ecommerce: EcommerceMetric[] = [],
  boundaries: GeoJSON.FeatureCollection[] = []
): ResolvedLocationMarketMetrics {
  if (!isValidLngLat(centerLngLat)) {
    return {
      regionCode: null,
      regionName: null,
      regionNameEn: null,
      density: 0,
      ebiScore: null,
    };
  }
  const demoByCode = new Map<string, DemographicMetric>();
  for (const row of demographics) {
    if (row?.code) demoByCode.set(row.code, row);
  }

  const ecomByCode = new Map<string, EcommerceMetric>();
  for (const row of ecommerce) {
    if (row?.code) ecomByCode.set(row.code, row);
  }

  const nonEmptyBoundaries = boundaries.filter(
    (col) => col && Array.isArray(col.features) && col.features.length > 0
  );

  // Build parentCode map across all boundary features for hierarchical fallback
  const parentByCode = new Map<string, string>();
  for (const col of nonEmptyBoundaries) {
    for (const feat of col.features) {
      const code = feat.properties?.code as string | undefined;
      const parentCode = feat.properties?.parentCode as string | undefined;
      if (code && parentCode) {
        parentByCode.set(code, parentCode);
      }
    }
  }

  const resolveMetricWithParentFallback = (
    startCode: string,
    matchedChain: string[]
  ): { density: number | null; ebiScore: number | null } => {
    const candidateCodes: string[] = [];
    const visited = new Set<string>();

    const enqueue = (code: string | undefined) => {
      if (code && !visited.has(code)) {
        visited.add(code);
        candidateCodes.push(code);
      }
    };

    let cur: string | undefined = startCode;
    while (cur && !visited.has(cur)) {
      enqueue(cur);
      cur = parentByCode.get(cur);
    }
    for (const code of matchedChain) {
      enqueue(code);
    }

    let density: number | null = null;
    for (const code of candidateCodes) {
      const d = demoByCode.get(code)?.density;
      if (isFinitePositiveOrZero(d)) {
        density = d;
        break;
      }
    }

    let ebiScore: number | null = null;
    for (const code of candidateCodes) {
      const e = ecomByCode.get(code)?.ebiScore;
      if (isFinitePositiveOrZero(e)) {
        ebiScore = e;
        break;
      }
    }

    return { density, ebiScore };
  };

  if (nonEmptyBoundaries.length > 0) {
    const pt = turf.point(centerLngLat);
    const matchedCodes: string[] = [];
    let primaryCode: string | null = null;
    let primaryName: string | null = null;
    let primaryNameEn: string | null = null;

    for (const col of nonEmptyBoundaries) {
      for (const feat of col.features) {
        if (
          (feat.geometry?.type !== 'Polygon' &&
            feat.geometry?.type !== 'MultiPolygon') ||
          !Array.isArray(feat.geometry.coordinates) ||
          feat.geometry.coordinates.length === 0
        ) {
          continue;
        }
        if (
          !isPointInFeatureBbox(
            centerLngLat[0],
            centerLngLat[1],
            feat.properties?.bbox
          )
        ) {
          continue;
        }
        let inside = false;
        try {
          inside = turf.booleanPointInPolygon(
            pt,
            feat as GeoJSON.Feature<GeoJSON.Polygon | GeoJSON.MultiPolygon>
          );
        } catch {
          continue;
        }
        if (inside) {
          const code = (feat.properties?.code as string | undefined) ?? null;
          const name = (feat.properties?.name as string | undefined) ?? null;
          const nameEn = (feat.properties?.nameEn as string | undefined) ?? null;
          if (code) {
            matchedCodes.push(code);
            if (!primaryCode) {
              primaryCode = code;
              primaryName = name;
              primaryNameEn = nameEn;
            }
          }
          break;
        }
      }
    }

    if (!primaryCode) {
      // Point lies outside all Vietnam boundary polygons (e.g., offshore / open sea)
      return {
        regionCode: null,
        regionName: null,
        regionNameEn: null,
        density: 0,
        ebiScore: null,
      };
    }

    const { density, ebiScore } = resolveMetricWithParentFallback(
      primaryCode,
      matchedCodes
    );

    return {
      regionCode: primaryCode,
      regionName: primaryName,
      regionNameEn: primaryNameEn,
      density: density ?? 0,
      ebiScore,
    };
  }

  // Fallback when no boundary collections were provided (e.g. legacy 2-arg calls)
  const nationalDemo = demoByCode.get('VN');
  const validEbis = ecommerce
    .map((e) => e.ebiScore)
    .filter((v): v is number => isFinitePositiveOrZero(v));
  const avgEbi =
    validEbis.length > 0
      ? validEbis.reduce((a, b) => a + b, 0) / validEbis.length
      : null;

  return {
    regionCode: nationalDemo ? 'VN' : null,
    regionName: nationalDemo ? 'Việt Nam' : null,
    regionNameEn: nationalDemo ? 'Vietnam' : null,
    density: isFinitePositiveOrZero(nationalDemo?.density)
      ? nationalDemo.density
      : 0,
    ebiScore: avgEbi,
  };
}

function normalizeWeights(partial?: Partial<SiteWeights>): SiteWeights {
  const clampWeight = (val: unknown, fallback: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.min(1, Math.max(0, val));
  };
  return {
    population: clampWeight(partial?.population, DEFAULT_SITE_WEIGHTS.population),
    ebi: clampWeight(partial?.ebi, DEFAULT_SITE_WEIGHTS.ebi),
    logistics: clampWeight(partial?.logistics, DEFAULT_SITE_WEIGHTS.logistics),
    competition: clampWeight(
      partial?.competition,
      DEFAULT_SITE_WEIGHTS.competition
    ),
  };
}

function buildRecommendations(params: {
  locale: 'vi' | 'en';
  isExclusionTriggered: boolean;
  estimatedPopulation: number;
  logisticsHubCount: number;
  competitorCount: number;
  ring1Logistics: number;
  resolvedEbiScore: number | null;
  suitabilityScore: number;
}): string[] {
  const {
    locale,
    isExclusionTriggered,
    estimatedPopulation,
    logisticsHubCount,
    competitorCount,
    ring1Logistics,
    resolvedEbiScore,
    suitabilityScore,
  } = params;

  if (locale === 'vi') {
    if (isExclusionTriggered) {
      return [
        `Ngưỡng loại trừ: Dân số tiếp cận 3km (~${estimatedPopulation.toLocaleString('vi-VN')} người) dưới mức tối thiểu 5.000 người → Điểm = 0/100.`,
        'Không khuyến nghị mở điểm bán hoặc trạm giao nhận tại tọa độ này do thiếu quy mô cầu.',
        'Hãy dịch chuyển về khu vực lõi đô thị hoặc cụm dân cư có mật độ dân số cao hơn.',
      ];
    }

    return [
      `Dân số tiếp cận 3km: ~${estimatedPopulation.toLocaleString('vi-VN')} người (${
        resolvedEbiScore !== null ? `EBI ${resolvedEbiScore.toFixed(1)}/100` : 'EBI cơ sở'
      }) → Điểm phù hợp ${suitabilityScore}/100.`,
      logisticsHubCount > 0
        ? `Hạ tầng giao vận: ${logisticsHubCount} điểm logistics/bưu cục trong 3km (${ring1Logistics} điểm ở vòng lõi 0–1km).`
        : 'Cảnh báo hạ tầng: Chưa ghi nhận kho vận hoặc bưu cục trong bán kính 3km.',
      competitorCount >= 6
        ? `Cạnh tranh cao: Có ${competitorCount} TTTM/siêu thị trong 3km — cần chiến lược khác biệt hóa O2O.`
        : `Dư địa bán lẻ tốt: Chỉ có ${competitorCount} TTTM/siêu thị cạnh tranh trực tiếp trong 3km.`,
    ];
  }

  if (isExclusionTriggered) {
    return [
      `Exclusion threshold triggered: 3km reachable population (~${estimatedPopulation.toLocaleString('en-US')}) is below 5,000 → Score = 0/100.`,
      'Site is not recommended for retail or fulfillment expansion due to insufficient local demand.',
      'Shift candidate pin toward denser urban wards or commercial corridors.',
    ];
  }

  return [
    `3km reachable population: ~${estimatedPopulation.toLocaleString('en-US')} (${
      resolvedEbiScore !== null ? `EBI ${resolvedEbiScore.toFixed(1)}/100` : 'baseline EBI'
    }) → Composite Score ${suitabilityScore}/100.`,
    logisticsHubCount > 0
      ? `Logistics access: ${logisticsHubCount} facilities within 3km (${ring1Logistics} in the 0–1km core ring).`
      : 'Logistics gap: No warehouses, hubs, or post offices detected within 3km.',
    competitorCount >= 6
      ? `High retail saturation: ${competitorCount} malls/supermarkets within 3km — differentiate via O2O fulfillment.`
      : `Favorable retail whitespace: Only ${competitorCount} direct retail competitors within 3km.`,
  ];
}

export function computeCompositeScore(
  normalized: NormalizedSiteFactors,
  weights: SiteWeights,
  isExclusionTriggered: boolean
): number {
  if (isExclusionTriggered) return 0;
  const raw =
    weights.population * normalized.dNorm +
    weights.ebi * normalized.eNorm +
    weights.logistics * normalized.lNorm -
    weights.competition * normalized.cNorm;
  if (!Number.isFinite(raw)) return 0;
  return Math.round(Math.min(100, Math.max(0, raw)));
}

/**
 * Re-computes score & recommendations instantaneously in O(1) when weight sliders or presets change.
 */
export function recomputeConcentricSiteScore(
  existing: ConcentricSiteAnalysisResult,
  nextWeights: Partial<SiteWeights>,
  locale: 'vi' | 'en' = 'vi'
): ConcentricSiteAnalysisResult {
  const weights = normalizeWeights(nextWeights);
  const suitabilityScore = computeCompositeScore(
    existing.normalized,
    weights,
    existing.isExclusionTriggered
  );

  return {
    ...existing,
    suitabilityScore,
    weights,
    recommendations: buildRecommendations({
      locale,
      isExclusionTriggered: existing.isExclusionTriggered,
      estimatedPopulation: existing.estimatedPopulation,
      logisticsHubCount: existing.logisticsHubCount,
      competitorCount: existing.competitorCount,
      ring1Logistics: existing.rings[0].logisticsCount,
      resolvedEbiScore: existing.resolvedEbiScore,
      suitabilityScore,
    }),
  };
}

/**
 * Evaluates a candidate [longitude, latitude] coordinate using the 3-Concentric-Ring
 * model (0-1km, 1-2km, 2-3km) with < 5,000 population exclusion, ring distance decay,
 * and fixed national Min-Max [0, 100] normalization.
 */
export function analyzeSiteBuffer(
  centerLngLat: [number, number],
  _radiusKm?: number,
  poisGeoJson?: GeoJSON.FeatureCollection | null,
  context: SiteScoringContextData = {}
): ConcentricSiteAnalysisResult {
  // The 3-Concentric-Ring model fixes the outer evaluation boundary at 3 km.
  void _radiusKm;
  const evaluationRadiusKm = SITE_EVALUATION_RADIUS_KM;
  const safeCenter: [number, number] = isValidLngLat(centerLngLat)
    ? [centerLngLat[0], centerLngLat[1]]
    : [0, 0];
  const hasValidCenter = isValidLngLat(centerLngLat);
  const effectivePois = context.poisGeoJson ?? poisGeoJson ?? null;
  const demographics = context.demographics ?? [];
  const ecommerce = context.ecommerce ?? [];
  const boundaries = context.boundaries ?? [];
  const weights = normalizeWeights(context.weights);
  const locale = context.locale ?? 'vi';

  const resolved = hasValidCenter
    ? resolveLocationMarketMetrics(
        safeCenter,
        demographics,
        ecommerce,
        boundaries
      )
    : {
        regionCode: null,
        regionName: null,
        regionNameEn: null,
        density: 0,
        ebiScore: null,
      };

  const effectiveDensity = isFinitePositiveOrZero(resolved.density)
    ? resolved.density
    : 0;
  const effectiveEbi = isFinitePositiveOrZero(resolved.ebiScore)
    ? Math.min(100, resolved.ebiScore)
    : 0;

  // Ring raw counts
  const ringCounts: Record<1 | 2 | 3, { logistics: number; competitors: number }> = {
    1: { logistics: 0, competitors: 0 },
    2: { logistics: 0, competitors: 0 },
    3: { logistics: 0, competitors: 0 },
  };

  if (hasValidCenter && effectivePois && Array.isArray(effectivePois.features)) {
    const centerPt = turf.point(safeCenter);
    for (const feature of effectivePois.features) {
      if (
        feature.geometry?.type !== 'Point' ||
        !isValidLngLat(feature.geometry.coordinates)
      ) {
        continue;
      }
      const distKm = turf.distance(
        centerPt,
        feature.geometry as GeoJSON.Point,
        { units: 'kilometers' }
      );
      const ring = assignPoiRing(distKm);
      if (ring === null) continue;

      const cat = feature.properties?.category as PoiCategory | undefined;
      if (!cat) continue;
      if (LOGISTICS_CATEGORIES.has(cat)) {
        ringCounts[ring].logistics += 1;
      } else if (COMPETITION_CATEGORIES.has(cat)) {
        ringCounts[ring].competitors += 1;
      }
    }
  }

  const rawRingPops = RING_CONFIGS.map((cfg) => cfg.areaKm2 * effectiveDensity);
  const rings = RING_CONFIGS.map((cfg, idx): RingBreakdown => ({
    ring: cfg.ring,
    minKm: cfg.minKm,
    maxKm: cfg.maxKm,
    areaKm2: Number(cfg.areaKm2.toFixed(4)),
    estimatedPopulation: Math.round(rawRingPops[idx]),
    logisticsCount: ringCounts[cfg.ring].logistics,
    competitorCount: ringCounts[cfg.ring].competitors,
    decayPopulationWeight: cfg.decayPopulationWeight,
    decayLogisticsWeight: cfg.decayLogisticsWeight,
    decayCompetitionWeight: cfg.decayCompetitionWeight,
  })) as [RingBreakdown, RingBreakdown, RingBreakdown];

  const estimatedPopulation = Math.round(
    rawRingPops[0] + rawRingPops[1] + rawRingPops[2]
  );
  const logisticsHubCount =
    rings[0].logisticsCount + rings[1].logisticsCount + rings[2].logisticsCount;
  const competitorCount =
    rings[0].competitorCount +
    rings[1].competitorCount +
    rings[2].competitorCount;

  const isExclusionTriggered = estimatedPopulation < MIN_POPULATION_THRESHOLD;

  const rawAdjustedPopulation =
    rawRingPops[0] * rings[0].decayPopulationWeight +
    rawRingPops[1] * rings[1].decayPopulationWeight +
    rawRingPops[2] * rings[2].decayPopulationWeight;

  const rawAdjustedLogistics =
    rings[0].logisticsCount * rings[0].decayLogisticsWeight +
    rings[1].logisticsCount * rings[1].decayLogisticsWeight +
    rings[2].logisticsCount * rings[2].decayLogisticsWeight;

  const rawAdjustedCompetition =
    rings[0].competitorCount * rings[0].decayCompetitionWeight +
    rings[1].competitorCount * rings[1].decayCompetitionWeight +
    rings[2].competitorCount * rings[2].decayCompetitionWeight;

  const normalized: NormalizedSiteFactors = {
    rawAdjustedPopulation: Number(rawAdjustedPopulation.toFixed(2)),
    rawEbiScore: Number(effectiveEbi.toFixed(2)),
    rawAdjustedLogistics: Number(rawAdjustedLogistics.toFixed(2)),
    rawAdjustedCompetition: Number(rawAdjustedCompetition.toFixed(2)),
    dNorm: Number(
      minMaxNormalize(
        rawAdjustedPopulation,
        SITE_SCORING_BOUNDS.population.min,
        SITE_SCORING_BOUNDS.population.max
      ).toFixed(2)
    ),
    eNorm: Number(
      minMaxNormalize(
        effectiveEbi,
        SITE_SCORING_BOUNDS.ebi.min,
        SITE_SCORING_BOUNDS.ebi.max
      ).toFixed(2)
    ),
    lNorm: Number(
      minMaxNormalize(
        rawAdjustedLogistics,
        SITE_SCORING_BOUNDS.logistics.min,
        SITE_SCORING_BOUNDS.logistics.max
      ).toFixed(2)
    ),
    cNorm: Number(
      minMaxNormalize(
        rawAdjustedCompetition,
        SITE_SCORING_BOUNDS.competition.min,
        SITE_SCORING_BOUNDS.competition.max
      ).toFixed(2)
    ),
  };

  const suitabilityScore = computeCompositeScore(
    normalized,
    weights,
    isExclusionTriggered
  );

  return {
    center: safeCenter,
    radiusKm: evaluationRadiusKm,
    estimatedPopulation,
    competitorCount,
    logisticsHubCount,
    suitabilityScore,
    isExclusionTriggered,
    resolvedRegionCode: resolved.regionCode,
    resolvedRegionName: resolved.regionName,
    resolvedRegionNameEn: resolved.regionNameEn,
    resolvedDensity: resolved.density,
    resolvedEbiScore: resolved.ebiScore,
    rings,
    normalized,
    weights,
    recommendations: buildRecommendations({
      locale,
      isExclusionTriggered,
      estimatedPopulation,
      logisticsHubCount,
      competitorCount,
      ring1Logistics: rings[0].logisticsCount,
      resolvedEbiScore: resolved.ebiScore,
      suitabilityScore,
    }),
  };
}

/**
 * Generates non-overlapping GeoJSON annulus polygons for the 3 concentric rings:
 * Ring 1 (0-1km), Ring 2 (1-2km), Ring 3 (2-3km).
 */
export function createConcentricRingsGeoJson(
  centerLngLat: [number, number]
): GeoJSON.FeatureCollection {
  if (!isValidLngLat(centerLngLat)) {
    return { type: 'FeatureCollection', features: [] };
  }
  const centerPt = turf.point(centerLngLat);
  const c1 = turf.circle(centerPt, 1, { units: 'kilometers', steps: 64 });
  const c2 = turf.circle(centerPt, 2, { units: 'kilometers', steps: 64 });
  const c3 = turf.circle(centerPt, 3, { units: 'kilometers', steps: 64 });

  const r1Outer = c1.geometry.coordinates[0];
  const r2Outer = c2.geometry.coordinates[0];
  const r3Outer = c3.geometry.coordinates[0];

  const r1Hole = [...r1Outer].reverse();
  const r2Hole = [...r2Outer].reverse();

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { ring: 3, label: '2–3 km', maxKm: 3 },
        geometry: {
          type: 'Polygon',
          coordinates: [r3Outer, r2Hole],
        },
      },
      {
        type: 'Feature',
        properties: { ring: 2, label: '1–2 km', maxKm: 2 },
        geometry: {
          type: 'Polygon',
          coordinates: [r2Outer, r1Hole],
        },
      },
      {
        type: 'Feature',
        properties: { ring: 1, label: '0–1 km', maxKm: 1 },
        geometry: {
          type: 'Polygon',
          coordinates: [r1Outer],
        },
      },
    ],
  };
}
