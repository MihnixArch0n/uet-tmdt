import * as turf from '@turf/turf';
import type {
  CompanyCollection,
  GeoJsonFeature,
  GeoJsonFeatureCollection,
  GeoJsonMultiPolygon,
  GeoJsonPolygon,
  PoiCategory,
  PoiCollection,
  ProvinceBoundaryCollection,
  RoadCollection,
  WardBoundaryCollection,
  WardDemographicMetric,
} from '@/types/market';
import {
  DEFAULT_SITE_WEIGHTS,
  MIN_POPULATION_THRESHOLD,
  RING_CONFIGS,
  SITE_EVALUATION_RADIUS_KM,
  SITE_SCORING_BOUNDS,
  type ConcentricSiteAnalysisResult,
  type NearestPoiMatch,
  type NormalizedSiteFactors,
  type RingBreakdown,
  type SiteComparisonMetricDelta,
  type SiteComparisonMetricKey,
  type SiteComparisonSummary,
  type SiteWeights,
} from '@/types/site-selection';

type AnyBoundaryCollection =
  | WardBoundaryCollection
  | ProvinceBoundaryCollection
  | GeoJsonFeatureCollection<GeoJsonPolygon | GeoJsonMultiPolygon, Record<string, unknown>>;

type TurfPolyFeature = Parameters<typeof turf.booleanPointInPolygon>[1];
type TurfIntersectArg = Parameters<typeof turf.intersect>[0];
type TurfIntersectFeature = TurfIntersectArg['features'][number];

export interface SiteScoringContextData {
  poisGeoJson?: PoiCollection | null;
  companiesGeoJson?: CompanyCollection | null;
  roadsGeoJson?: RoadCollection | null;
  demographics?: WardDemographicMetric[] | null;
  boundaries?: AnyBoundaryCollection[] | null; // ordered finest-first: [wards, province]
  weights?: Partial<SiteWeights>;
  locale?: 'vi' | 'en';
}

export interface ResolvedLocationMarketMetrics {
  regionCode: string | null;
  regionName: string | null;
  regionNameEn: string | null;
  density: number | null;
}

const LOGISTICS_CATEGORIES = new Set<PoiCategory>(['logistics']);
const COMPETITION_CATEGORIES = new Set<PoiCategory>(['retail']);
const TOTAL_BUFFER_AREA_KM2 = Math.PI * SITE_EVALUATION_RADIUS_KM * SITE_EVALUATION_RADIUS_KM;

/**
 * Min-Max normalizes a metric into [0, 100] using calibrated single-province bounds.
 */
export function minMaxNormalize(
  value: number,
  min: number,
  max: number,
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
  bbox: unknown,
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

function bboxesOverlap(
  a: [number, number, number, number],
  b: unknown,
): boolean {
  if (!Array.isArray(b) || b.length < 4) return true;
  const [bMinX, bMinY, bMaxX, bMaxY] = b;
  if (
    typeof bMinX !== 'number' ||
    typeof bMinY !== 'number' ||
    typeof bMaxX !== 'number' ||
    typeof bMaxY !== 'number'
  ) {
    return true;
  }
  return a[0] <= bMaxX && a[2] >= bMinX && a[1] <= bMaxY && a[3] >= bMinY;
}

function isFinitePositiveOrZero(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

function getFeatureProp(feat: unknown, key: string): unknown {
  if (!feat || typeof feat !== 'object') return undefined;
  const props = (feat as { properties?: Record<string, unknown> }).properties;
  return props?.[key];
}

/**
 * Resolves local population density (people/km2) and ward/province name for a point
 * by inspecting boundaries finest-first (ward -> province).
 */
export function resolveLocationMarketMetrics(
  centerLngLat: [number, number],
  demographics: WardDemographicMetric[] = [],
  boundaries: AnyBoundaryCollection[] = [],
): ResolvedLocationMarketMetrics {
  if (!isValidLngLat(centerLngLat)) {
    return {
      regionCode: null,
      regionName: null,
      regionNameEn: null,
      density: 0,
    };
  }

  const demoByCode = new Map<string, WardDemographicMetric>();
  for (const row of demographics) {
    if (row?.code) demoByCode.set(row.code, row);
  }

  const nonEmptyBoundaries = boundaries.filter(
    (col) => col && Array.isArray(col.features) && col.features.length > 0,
  );

  if (nonEmptyBoundaries.length > 0) {
    const pt = turf.point(centerLngLat);
    let primaryCode: string | null = null;
    let primaryName: string | null = null;
    let primaryNameEn: string | null = null;
    let density: number | null = null;
    const matchedCodes: string[] = [];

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
            getFeatureProp(feat, 'bbox'),
          )
        ) {
          continue;
        }
        let inside = false;
        try {
          inside = turf.booleanPointInPolygon(pt, feat as unknown as TurfPolyFeature);
        } catch {
          continue;
        }
        if (inside) {
          const code = (getFeatureProp(feat, 'code') as string | undefined) ?? null;
          const name = (getFeatureProp(feat, 'name') as string | undefined) ?? null;
          const nameEn = (getFeatureProp(feat, 'nameEn') as string | undefined) ?? null;
          const provCode = (getFeatureProp(feat, 'provinceCode') as string | undefined) ?? null;
          if (code) {
            matchedCodes.push(code);
            if (!primaryCode) {
              primaryCode = code;
              primaryName = name;
              primaryNameEn = nameEn;
            }
          }
          if (provCode) matchedCodes.push(provCode);
          break;
        }
      }
    }

    if (!primaryCode) {
      return {
        regionCode: null,
        regionName: null,
        regionNameEn: null,
        density: 0,
      };
    }

    for (const code of matchedCodes) {
      const d = demoByCode.get(code)?.density;
      if (isFinitePositiveOrZero(d)) {
        density = d;
        break;
      }
    }

    return {
      regionCode: primaryCode,
      regionName: primaryName,
      regionNameEn: primaryNameEn,
      density: density ?? 0,
    };
  }

  // Fallback when no boundaries are passed: use province demographic density if present
  const provinceDemo = demographics.find((d) => d.level === 'province') ?? demographics[0];
  return {
    regionCode: provinceDemo?.code ?? null,
    regionName: provinceDemo?.name ?? null,
    regionNameEn: null,
    density: isFinitePositiveOrZero(provinceDemo?.density) ? provinceDemo.density : 0,
  };
}

/**
 * Generates non-overlapping GeoJSON annulus polygons for the 3 concentric rings:
 * Ring 1 (0-1km), Ring 2 (1-2km), Ring 3 (2-3km).
 */
export function createConcentricRingsGeoJson(
  centerLngLat: [number, number],
): GeoJsonFeatureCollection<GeoJsonPolygon, { ring: 1 | 2 | 3; label: string; maxKm: number }> {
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

function computeRingPopulations(
  safeCenter: [number, number],
  demographics: WardDemographicMetric[],
  boundaries: AnyBoundaryCollection[],
  fallbackDensity: number,
): [number, number, number] {
  const defaultPops: [number, number, number] = [
    RING_CONFIGS[0].areaKm2 * fallbackDensity,
    RING_CONFIGS[1].areaKm2 * fallbackDensity,
    RING_CONFIGS[2].areaKm2 * fallbackDensity,
  ];

  // Look for a ward-level boundary collection (features with code length > 2 or unitType)
  const wardCollection = boundaries.find((col) =>
    col.features.some(
      (f) =>
        typeof getFeatureProp(f, 'unitType') === 'string' ||
        (typeof getFeatureProp(f, 'code') === 'string' &&
          (getFeatureProp(f, 'code') as string).length > 2),
    ),
  );

  if (!wardCollection || demographics.length === 0) {
    return defaultPops;
  }

  const demoByCode = new Map<string, WardDemographicMetric>();
  for (const row of demographics) {
    if (row?.code) demoByCode.set(row.code, row);
  }

  const centerPt = turf.point(safeCenter);
  const outerCircle = turf.circle(centerPt, 3, { units: 'kilometers', steps: 48 });
  const outerBbox = turf.bbox(outerCircle) as [number, number, number, number];

  const candidateWards = wardCollection.features.filter((wf) => {
    if (
      wf.geometry?.type !== 'Polygon' &&
      wf.geometry?.type !== 'MultiPolygon'
    ) {
      return false;
    }
    return bboxesOverlap(outerBbox, getFeatureProp(wf, 'bbox'));
  });

  if (candidateWards.length === 0) {
    return [0, 0, 0];
  }

  const ringsCollection = createConcentricRingsGeoJson(safeCenter);
  // ringsCollection order is [ring3, ring2, ring1]
  const ringFeatByNum: Record<1 | 2 | 3, GeoJsonFeature<GeoJsonPolygon, { ring: 1 | 2 | 3; label: string; maxKm: number }> | undefined> = {
    1: ringsCollection.features.find((f) => f.properties.ring === 1),
    2: ringsCollection.features.find((f) => f.properties.ring === 2),
    3: ringsCollection.features.find((f) => f.properties.ring === 3),
  };

  const result: [number, number, number] = [0, 0, 0];
  for (const ringNum of [1, 2, 3] as const) {
    const ringPoly = ringFeatByNum[ringNum];
    if (!ringPoly) continue;

    let ringPop = 0;
    let intersectedAny = false;

    for (const wf of candidateWards) {
      const code = getFeatureProp(wf, 'code') as string | undefined;
      if (!code) continue;
      const density = demoByCode.get(code)?.density;
      if (!isFinitePositiveOrZero(density)) continue;

      try {
        const inter = turf.intersect(
          turf.featureCollection([
            ringPoly as unknown as TurfIntersectFeature,
            wf as unknown as TurfIntersectFeature,
          ]),
        );
        if (inter) {
          const areaKm2 = turf.area(inter) / 1_000_000;
          if (areaKm2 > 0) {
            ringPop += areaKm2 * density;
            intersectedAny = true;
          }
        }
      } catch {
        // Skip malformed ring/ward topology edge case
      }
    }

    result[ringNum - 1] = intersectedAny ? ringPop : 0;
  }

  return result;
}

const EARTH_RADIUS_KM = 6371.0088;
const DEG_TO_RAD = Math.PI / 180;

function haversineKm(lng1: number, lat1: number, lng2: number, lat2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLng = (lng2 - lng1) * DEG_TO_RAD;
  const rLat1 = lat1 * DEG_TO_RAD;
  const rLat2 = lat2 * DEG_TO_RAD;
  const sinDLat = Math.sin(dLat * 0.5);
  const sinDLng = Math.sin(dLng * 0.5);
  const h = sinDLat * sinDLat + Math.cos(rLat1) * Math.cos(rLat2) * sinDLng * sinDLng;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

function accumulateRoadMetricsByRing(
  centerPt: ReturnType<typeof turf.point>,
  roadsGeoJson: RoadCollection | null,
): {
  ringRoadLengthKm: Record<1 | 2 | 3, number>;
  ringRoadIds: Record<1 | 2 | 3, Set<string>>;
  totalUniqueRoadIds: Set<string>;
} {
  const ringRoadLengthKm: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0 };
  const ringRoadIds: Record<1 | 2 | 3, Set<string>> = {
    1: new Set<string>(),
    2: new Set<string>(),
    3: new Set<string>(),
  };
  const totalUniqueRoadIds = new Set<string>();

  if (!roadsGeoJson || !Array.isArray(roadsGeoJson.features)) {
    return { ringRoadLengthKm, ringRoadIds, totalUniqueRoadIds };
  }

  const MAX_SUBSEG_KM = 0.15;
  const centerLng = centerPt.geometry.coordinates[0];
  const centerLat = centerPt.geometry.coordinates[1];
  const padDeg = 0.035; // ~3.8 km buffer in degrees for fast pure-JS bbox rejection
  const minLngBound = centerLng - padDeg;
  const maxLngBound = centerLng + padDeg;
  const minLatBound = centerLat - padDeg;
  const maxLatBound = centerLat + padDeg;

  for (let fi = 0; fi < roadsGeoJson.features.length; fi++) {
    const feature = roadsGeoJson.features[fi];
    if (feature.geometry?.type !== 'LineString') continue;
    const coords = feature.geometry.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) continue;

    let roadMinLng = Infinity;
    let roadMaxLng = -Infinity;
    let roadMinLat = Infinity;
    let roadMaxLat = -Infinity;
    for (let i = 0; i < coords.length; i++) {
      const c = coords[i];
      if (!Array.isArray(c) || c.length < 2) continue;
      const lng = c[0];
      const lat = c[1];
      if (lng < roadMinLng) roadMinLng = lng;
      if (lng > roadMaxLng) roadMaxLng = lng;
      if (lat < roadMinLat) roadMinLat = lat;
      if (lat > roadMaxLat) roadMaxLat = lat;
    }
    if (
      roadMaxLng < minLngBound ||
      roadMinLng > maxLngBound ||
      roadMaxLat < minLatBound ||
      roadMinLat > maxLatBound
    ) {
      continue;
    }

    const roadId = feature.properties?.id ?? `road-${fi}`;

    for (let i = 0; i < coords.length - 1; i++) {
      const a = coords[i];
      const b = coords[i + 1];
      if (!isValidLngLat(a) || !isValidLngLat(b)) continue;

      // Quick reject: if both vertices are way outside 3km + segment length, skip fine sampling
      const dA = haversineKm(centerLng, centerLat, a[0], a[1]);
      const dB = haversineKm(centerLng, centerLat, b[0], b[1]);
      const segLen = haversineKm(a[0], a[1], b[0], b[1]);
      if (segLen <= 0) continue;
      if (dA > 3 + segLen && dB > 3 + segLen) continue;

      const steps = Math.max(1, Math.ceil(segLen / MAX_SUBSEG_KM));
      const subLen = segLen / steps;

      for (let s = 0; s < steps; s++) {
        const t = (s + 0.5) / steps;
        const midLng = a[0] + (b[0] - a[0]) * t;
        const midLat = a[1] + (b[1] - a[1]) * t;
        const midDist = haversineKm(centerLng, centerLat, midLng, midLat);
        const ring = assignPoiRing(midDist);
        if (ring === null) continue;

        ringRoadLengthKm[ring] += subLen;
        ringRoadIds[ring].add(roadId);
        totalUniqueRoadIds.add(roadId);
      }
    }
  }

  return { ringRoadLengthKm, ringRoadIds, totalUniqueRoadIds };
}

function normalizeWeights(partial?: Partial<SiteWeights>): SiteWeights {
  const clampWeight = (val: unknown, fallback: number): number => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
    return Math.min(1, Math.max(0, val));
  };
  return {
    population: clampWeight(partial?.population, DEFAULT_SITE_WEIGHTS.population),
    businessDensity: clampWeight(
      partial?.businessDensity,
      DEFAULT_SITE_WEIGHTS.businessDensity,
    ),
    logistics: clampWeight(partial?.logistics, DEFAULT_SITE_WEIGHTS.logistics),
    competition: clampWeight(
      partial?.competition,
      DEFAULT_SITE_WEIGHTS.competition,
    ),
  };
}

function buildRecommendations(params: {
  locale: 'vi' | 'en';
  isExclusionTriggered: boolean;
  estimatedPopulation: number;
  logisticsHubCount: number;
  competitorCount: number;
  companyCount: number;
  roadLengthKm: number;
  ring1Logistics: number;
  suitabilityScore: number;
}): string[] {
  const {
    locale,
    isExclusionTriggered,
    estimatedPopulation,
    logisticsHubCount,
    competitorCount,
    companyCount,
    roadLengthKm,
    ring1Logistics,
    suitabilityScore,
  } = params;

  if (locale === 'vi') {
    if (isExclusionTriggered) {
      return [
        `Ngưỡng loại trừ: Dân số tiếp cận 3km (~${estimatedPopulation.toLocaleString('vi-VN')} người) dưới mức tối thiểu 5.000 người → Điểm = 0/100.`,
        'Không khuyến nghị mở điểm bán hoặc trạm giao nhận tại tọa độ này do thiếu quy mô cầu.',
        'Hãy dịch chuyển về khu vực lõi đô thị hoặc cụm phường có mật độ dân số và doanh nghiệp cao hơn.',
      ];
    }

    return [
      `Dân số tiếp cận 3km: ~${estimatedPopulation.toLocaleString('vi-VN')} người, ${companyCount} doanh nghiệp & ${roadLengthKm.toFixed(1)} km đường → Điểm phù hợp ${suitabilityScore}/100.`,
      logisticsHubCount > 0
        ? `Hạ tầng giao vận: ${logisticsHubCount} điểm logistics/bưu cục trong 3km (${ring1Logistics} điểm ở vòng lõi 0–1km).`
        : 'Cảnh báo hạ tầng: Chưa ghi nhận kho vận hoặc bưu cục trong bán kính 3km.',
      competitorCount >= 4
        ? `Mật độ cạnh tranh cao: Có ${competitorCount} điểm bán lẻ/siêu thị trong 3km — cần định vị khác biệt.`
        : `Dư địa bán lẻ thuận lợi: Chỉ có ${competitorCount} điểm bán lẻ cạnh tranh trực tiếp trong 3km.`,
    ];
  }

  if (isExclusionTriggered) {
    return [
      `Exclusion threshold triggered: 3km reachable population (~${estimatedPopulation.toLocaleString('en-US')}) is below 5,000 → Score = 0/100.`,
      'Site is not recommended for retail or fulfillment expansion due to insufficient local demand.',
      'Shift candidate pin toward denser urban wards with stronger business activity.',
    ];
  }

  return [
    `3km catchment: ~${estimatedPopulation.toLocaleString('en-US')} residents, ${companyCount} companies & ${roadLengthKm.toFixed(1)} km roads → Composite Score ${suitabilityScore}/100.`,
    logisticsHubCount > 0
      ? `Logistics access: ${logisticsHubCount} facilities within 3km (${ring1Logistics} in the 0–1km core ring).`
      : 'Logistics gap: No warehouses, hubs, or post offices detected within 3km.',
    competitorCount >= 4
      ? `High retail saturation: ${competitorCount} retail POIs within 3km — differentiate via service mix or fulfillment speed.`
      : `Favorable retail whitespace: Only ${competitorCount} direct retail competitors within 3km.`,
  ];
}

export function computeCompositeScore(
  normalized: NormalizedSiteFactors,
  weights: SiteWeights,
  isExclusionTriggered: boolean,
): number {
  if (isExclusionTriggered) return 0;
  const raw =
    weights.population * normalized.dNorm +
    weights.businessDensity * normalized.bNorm +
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
  locale: 'vi' | 'en' = 'vi',
): ConcentricSiteAnalysisResult {
  const weights = normalizeWeights(nextWeights);
  const suitabilityScore = computeCompositeScore(
    existing.normalized,
    weights,
    existing.isExclusionTriggered,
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
      companyCount: existing.companyCount,
      roadLengthKm: existing.roadLengthKm,
      ring1Logistics: existing.rings[0].logisticsCount,
      suitabilityScore,
    }),
  };
}

/**
 * Evaluates a candidate [longitude, latitude] coordinate using the 3-Concentric-Ring
 * model (0-1km, 1-2km, 2-3km) over all 6 layers (wards, demographics, roads, POIs, companies)
 * with < 5,000 population exclusion, ring distance decay, and calibrated Min-Max [0, 100] normalization.
 */
export function analyzeSiteBuffer(
  centerLngLat: [number, number],
  _radiusKm?: number,
  poisGeoJson?: PoiCollection | null,
  context: SiteScoringContextData = {},
): ConcentricSiteAnalysisResult {
  void _radiusKm;
  const evaluationRadiusKm = SITE_EVALUATION_RADIUS_KM;
  const hasValidCenter = isValidLngLat(centerLngLat);
  const safeCenter: [number, number] = hasValidCenter
    ? [centerLngLat[0], centerLngLat[1]]
    : [0, 0];

  const effectivePois = context.poisGeoJson ?? poisGeoJson ?? null;
  const companiesGeoJson = context.companiesGeoJson ?? null;
  const roadsGeoJson = context.roadsGeoJson ?? null;
  const demographics = context.demographics ?? [];
  const boundaries = context.boundaries ?? [];
  const weights = normalizeWeights(context.weights);
  const locale = context.locale ?? 'vi';

  const resolved = hasValidCenter
    ? resolveLocationMarketMetrics(safeCenter, demographics, boundaries)
    : {
        regionCode: null,
        regionName: null,
        regionNameEn: null,
        density: 0,
      };

  const effectiveDensity = isFinitePositiveOrZero(resolved.density)
    ? resolved.density
    : 0;

  // Ring raw point counts
  const ringCounts: Record<1 | 2 | 3, { logistics: number; competitors: number; companies: number }> = {
    1: { logistics: 0, competitors: 0, companies: 0 },
    2: { logistics: 0, competitors: 0, companies: 0 },
    3: { logistics: 0, competitors: 0, companies: 0 },
  };

  const centerPt = turf.point(safeCenter);

  if (hasValidCenter && effectivePois && Array.isArray(effectivePois.features)) {
    for (const feature of effectivePois.features) {
      if (
        feature.geometry?.type !== 'Point' ||
        !isValidLngLat(feature.geometry.coordinates)
      ) {
        continue;
      }
      const distKm = turf.distance(
        centerPt,
        feature.geometry.coordinates as [number, number],
        { units: 'kilometers' },
      );
      const ring = assignPoiRing(distKm);
      if (ring === null) continue;

      const cat = feature.properties?.category;
      if (!cat) continue;
      if (LOGISTICS_CATEGORIES.has(cat)) {
        ringCounts[ring].logistics += 1;
      } else if (COMPETITION_CATEGORIES.has(cat)) {
        ringCounts[ring].competitors += 1;
      }
    }
  }

  if (hasValidCenter && companiesGeoJson && Array.isArray(companiesGeoJson.features)) {
    for (const feature of companiesGeoJson.features) {
      if (
        feature.geometry?.type !== 'Point' ||
        !isValidLngLat(feature.geometry.coordinates)
      ) {
        continue;
      }
      const distKm = turf.distance(
        centerPt,
        feature.geometry.coordinates as [number, number],
        { units: 'kilometers' },
      );
      const ring = assignPoiRing(distKm);
      if (ring === null) continue;
      ringCounts[ring].companies += 1;
    }
  }

  const { ringRoadLengthKm, ringRoadIds, totalUniqueRoadIds } = hasValidCenter
    ? accumulateRoadMetricsByRing(centerPt, roadsGeoJson)
    : {
        ringRoadLengthKm: { 1: 0, 2: 0, 3: 0 },
        ringRoadIds: { 1: new Set<string>(), 2: new Set<string>(), 3: new Set<string>() },
        totalUniqueRoadIds: new Set<string>(),
      };

  const rawRingPops: [number, number, number] = hasValidCenter
    ? computeRingPopulations(safeCenter, demographics, boundaries, effectiveDensity)
    : [0, 0, 0];

  const rings = RING_CONFIGS.map((cfg, idx): RingBreakdown => ({
    ring: cfg.ring,
    minKm: cfg.minKm,
    maxKm: cfg.maxKm,
    areaKm2: Number(cfg.areaKm2.toFixed(4)),
    estimatedPopulation: Math.round(rawRingPops[idx]),
    logisticsCount: ringCounts[cfg.ring].logistics,
    competitorCount: ringCounts[cfg.ring].competitors,
    companyCount: ringCounts[cfg.ring].companies,
    roadLengthKm: Number(ringRoadLengthKm[cfg.ring].toFixed(2)),
    roadSegmentsCount: ringRoadIds[cfg.ring].size,
    decayPopulationWeight: cfg.decayPopulationWeight,
    decayBusinessWeight: cfg.decayBusinessWeight,
    decayLogisticsWeight: cfg.decayLogisticsWeight,
    decayCompetitionWeight: cfg.decayCompetitionWeight,
  })) as [RingBreakdown, RingBreakdown, RingBreakdown];

  const estimatedPopulation = Math.round(
    rawRingPops[0] + rawRingPops[1] + rawRingPops[2],
  );
  const logisticsHubCount =
    rings[0].logisticsCount + rings[1].logisticsCount + rings[2].logisticsCount;
  const competitorCount =
    rings[0].competitorCount + rings[1].competitorCount + rings[2].competitorCount;
  const companyCount =
    rings[0].companyCount + rings[1].companyCount + rings[2].companyCount;
  const roadLengthKm = Number(
    (ringRoadLengthKm[1] + ringRoadLengthKm[2] + ringRoadLengthKm[3]).toFixed(2),
  );
  const roadSegmentsCount = totalUniqueRoadIds.size;
  const businessDensity = Number((companyCount / TOTAL_BUFFER_AREA_KM2).toFixed(2));

  const isExclusionTriggered = estimatedPopulation < MIN_POPULATION_THRESHOLD;

  const rawAdjustedPopulation =
    rawRingPops[0] * rings[0].decayPopulationWeight +
    rawRingPops[1] * rings[1].decayPopulationWeight +
    rawRingPops[2] * rings[2].decayPopulationWeight;

  const rawAdjustedBusiness =
    rings[0].companyCount * rings[0].decayBusinessWeight +
    rings[1].companyCount * rings[1].decayBusinessWeight +
    rings[2].companyCount * rings[2].decayBusinessWeight;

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
    rawAdjustedBusiness: Number(rawAdjustedBusiness.toFixed(2)),
    rawAdjustedLogistics: Number(rawAdjustedLogistics.toFixed(2)),
    rawAdjustedCompetition: Number(rawAdjustedCompetition.toFixed(2)),
    dNorm: Number(
      minMaxNormalize(
        rawAdjustedPopulation,
        SITE_SCORING_BOUNDS.population.min,
        SITE_SCORING_BOUNDS.population.max,
      ).toFixed(2),
    ),
    bNorm: Number(
      minMaxNormalize(
        rawAdjustedBusiness,
        SITE_SCORING_BOUNDS.businessDensity.min,
        SITE_SCORING_BOUNDS.businessDensity.max,
      ).toFixed(2),
    ),
    lNorm: Number(
      minMaxNormalize(
        rawAdjustedLogistics,
        SITE_SCORING_BOUNDS.logistics.min,
        SITE_SCORING_BOUNDS.logistics.max,
      ).toFixed(2),
    ),
    cNorm: Number(
      minMaxNormalize(
        rawAdjustedCompetition,
        SITE_SCORING_BOUNDS.competition.min,
        SITE_SCORING_BOUNDS.competition.max,
      ).toFixed(2),
    ),
  };

  const suitabilityScore = computeCompositeScore(
    normalized,
    weights,
    isExclusionTriggered,
  );

  const nearestLogistics = hasValidCenter
    ? findNearestPoiByCategory(safeCenter, effectivePois, 'logistics')
    : null;
  const nearestCompetitor = hasValidCenter
    ? findNearestPoiByCategory(safeCenter, effectivePois, 'retail')
    : null;

  return {
    center: safeCenter,
    radiusKm: evaluationRadiusKm,
    estimatedPopulation,
    competitorCount,
    logisticsHubCount,
    companyCount,
    roadLengthKm,
    roadSegmentsCount,
    businessDensity,
    suitabilityScore,
    isExclusionTriggered,
    resolvedRegionCode: resolved.regionCode,
    resolvedRegionName: resolved.regionName,
    resolvedRegionNameEn: resolved.regionNameEn,
    resolvedDensity: resolved.density,
    rings,
    normalized,
    weights,
    recommendations: buildRecommendations({
      locale,
      isExclusionTriggered,
      estimatedPopulation,
      logisticsHubCount,
      competitorCount,
      companyCount,
      roadLengthKm,
      ring1Logistics: rings[0].logisticsCount,
      suitabilityScore,
    }),
    nearestLogistics,
    nearestCompetitor,
  };
}

/**
 * Finds the nearest POI feature matching the given category from a center point.
 * Ignores features with invalid coordinates.
 */
export function findNearestPoiByCategory(
  center: [number, number],
  pois: PoiCollection | null | undefined,
  category: PoiCategory,
): NearestPoiMatch | null {
  if (!isValidLngLat(center) || !pois || !Array.isArray(pois.features)) {
    return null;
  }

  const centerPt = turf.point(center);
  let best: NearestPoiMatch | null = null;
  let minDistanceKm = Infinity;

  for (const feature of pois.features) {
    if (
      feature?.geometry?.type !== 'Point' ||
      !isValidLngLat(feature.geometry.coordinates) ||
      feature.properties?.category !== category
    ) {
      continue;
    }

    const coords: [number, number] = [
      feature.geometry.coordinates[0],
      feature.geometry.coordinates[1],
    ];
    const distKm = turf.distance(centerPt, coords, { units: 'kilometers' });
    if (!Number.isFinite(distKm) || distKm >= minDistanceKm) continue;

    minDistanceKm = distKm;
    const address = feature.properties.address?.trim();
    best = {
      id: feature.properties.id,
      name: feature.properties.name,
      category,
      coordinates: coords,
      distanceKm: Number(distKm.toFixed(3)),
      ...(address ? { address } : {}),
    };
  }

  return best;
}

const COMPARISON_METRICS: ReadonlyArray<{
  key: SiteComparisonMetricKey;
  lowerIsBetter?: boolean;
}> = [
  { key: 'suitabilityScore' },
  { key: 'estimatedPopulation' },
  { key: 'companyCount' },
  { key: 'businessDensity' },
  { key: 'roadLengthKm' },
  { key: 'logisticsHubCount' },
  { key: 'competitorCount', lowerIsBetter: true },
];

const FLOAT_TIE_EPSILON = 1e-6;

/**
 * Builds a structured metric-by-metric comparison summary between Site A and Site B.
 */
export function buildSiteComparisonSummary(
  siteA: ConcentricSiteAnalysisResult,
  siteB: ConcentricSiteAnalysisResult,
): SiteComparisonSummary {
  const metrics: SiteComparisonMetricDelta[] = COMPARISON_METRICS.map(
    ({ key, lowerIsBetter }) => {
      const valueA = siteA[key];
      const valueB = siteB[key];
      const rawDelta = valueA - valueB;
      const isTie = Math.abs(rawDelta) < FLOAT_TIE_EPSILON;
      const delta = isTie ? 0 : Number(rawDelta.toFixed(6));
      let winner: 'A' | 'B' | 'tie' = 'tie';
      if (!isTie) {
        if (lowerIsBetter) {
          winner = valueA < valueB ? 'A' : 'B';
        } else {
          winner = valueA > valueB ? 'A' : 'B';
        }
      }
      return {
        key,
        valueA,
        valueB,
        delta,
        winner,
        ...(lowerIsBetter ? { lowerIsBetter: true } : {}),
      };
    },
  );

  const excludedA = siteA.isExclusionTriggered;
  const excludedB = siteB.isExclusionTriggered;
  const rawScoreDelta = siteA.suitabilityScore - siteB.suitabilityScore;
  const scoreDelta =
    Math.abs(rawScoreDelta) < FLOAT_TIE_EPSILON ? 0 : Number(rawScoreDelta.toFixed(6));

  let overallWinner: 'A' | 'B' | 'tie';
  if (excludedA && !excludedB) {
    overallWinner = 'B';
  } else if (!excludedA && excludedB) {
    overallWinner = 'A';
  } else if (excludedA && excludedB) {
    overallWinner = 'tie';
  } else if (Math.abs(rawScoreDelta) < FLOAT_TIE_EPSILON) {
    overallWinner = 'tie';
  } else {
    overallWinner = rawScoreDelta > 0 ? 'A' : 'B';
  }

  return {
    metrics,
    scoreDelta,
    overallWinner,
    excludedA,
    excludedB,
  };
}

/**
 * Computes a combined `[minLng, minLat, maxLng, maxLat]` bounding box covering
 * both candidate sites' circular buffers.
 */
export function computeCombinedSitesBbox(
  centerA: [number, number],
  centerB: [number, number],
  radiusKm: number = SITE_EVALUATION_RADIUS_KM,
): [number, number, number, number] {
  const safeRadius =
    typeof radiusKm === 'number' && Number.isFinite(radiusKm) && radiusKm > 0
      ? radiusKm
      : SITE_EVALUATION_RADIUS_KM;
  const bufA = turf.buffer(turf.point(centerA), safeRadius, {
    units: 'kilometers',
  });
  const bufB = turf.buffer(turf.point(centerB), safeRadius, {
    units: 'kilometers',
  });
  const features = [bufA, bufB].filter(
    (f): f is NonNullable<typeof f> => Boolean(f),
  );
  return turf.bbox(turf.featureCollection(features)) as [
    number,
    number,
    number,
    number,
  ];
}
