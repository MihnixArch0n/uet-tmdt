import type { Language } from '@/lib/i18n/translations';
import type {
  BusinessScenario,
  ConsultationDemographics,
  ConsultationEcommerce,
  ConsultationPoiSummary,
  ConsultationRegionContext,
  SessionKey,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import type {
  DemographicMetric,
  EcommerceMetric,
  PoiCategory,
  RegionProperties,
} from '@/types/market';

const LOGISTICS_CATEGORIES = new Set<PoiCategory>([
  'warehouse',
  'post_office',
  'logistics_hub',
]);
const RETAIL_CATEGORIES = new Set<PoiCategory>(['mall', 'supermarket']);

let cachedPoisGeoJson: GeoJSON.FeatureCollection | null = null;
let poisFetchPromise: Promise<GeoJSON.FeatureCollection | null> | null = null;

let cachedDemographics: DemographicMetric[] | null = null;
let demographicsFetchPromise: Promise<DemographicMetric[] | null> | null = null;

let cachedEcommerce: EcommerceMetric[] | null = null;
let ecommerceFetchPromise: Promise<EcommerceMetric[] | null> | null = null;

/**
 * Fetches and caches Layer 4 POI GeoJSON in module memory (never stored in Zustand).
 */
export async function loadCachedPoisGeoJson(): Promise<GeoJSON.FeatureCollection | null> {
  if (typeof window === 'undefined') return null;
  if (cachedPoisGeoJson) return cachedPoisGeoJson;
  if (!poisFetchPromise) {
    poisFetchPromise = fetch('/data/pois.geojson')
      .then((res) => (res.ok ? (res.json() as Promise<GeoJSON.FeatureCollection>) : null))
      .then((data) => {
        cachedPoisGeoJson = data;
        return data;
      })
      .catch(() => null);
  }
  return poisFetchPromise;
}

/**
 * Fetches and caches Layer 2 demographics JSON for National overview aggregation.
 */
export async function loadCachedDemographics(): Promise<DemographicMetric[] | null> {
  if (typeof window === 'undefined') return null;
  if (cachedDemographics) return cachedDemographics;
  if (!demographicsFetchPromise) {
    demographicsFetchPromise = fetch('/data/demographics.json')
      .then((res) => (res.ok ? (res.json() as Promise<DemographicMetric[]>) : null))
      .then((data) => {
        cachedDemographics = data;
        return data;
      })
      .catch(() => null);
  }
  return demographicsFetchPromise;
}

/**
 * Fetches and caches Layer 3 ecommerce JSON for National overview aggregation.
 */
export async function loadCachedEcommerce(): Promise<EcommerceMetric[] | null> {
  if (typeof window === 'undefined') return null;
  if (cachedEcommerce) return cachedEcommerce;
  if (!ecommerceFetchPromise) {
    ecommerceFetchPromise = fetch('/data/ecommerce.json')
      .then((res) => (res.ok ? (res.json() as Promise<EcommerceMetric[]>) : null))
      .then((data) => {
        cachedEcommerce = data;
        return data;
      })
      .catch(() => null);
  }
  return ecommerceFetchPromise;
}

/**
 * Aggregates Layer 4 logistics & retail POI counts for a region without zero-coercion
 * when the region falls outside demo POI coverage.
 */
export function aggregatePoiSummary(
  regionCode: string,
  isNationalFallback: boolean,
  poisGeoJson: GeoJSON.FeatureCollection | null
): ConsultationPoiSummary {
  if (!poisGeoJson || !Array.isArray(poisGeoJson.features) || poisGeoJson.features.length === 0) {
    return {
      logisticsCount: null,
      retailCount: null,
      hasPoiCoverage: false,
      provenance: 'missing',
    };
  }

  if (isNationalFallback) {
    let logisticsCount = 0;
    let retailCount = 0;

    for (const feature of poisGeoJson.features) {
      const cat = feature.properties?.category as PoiCategory | undefined;
      if (cat && LOGISTICS_CATEGORIES.has(cat)) logisticsCount += 1;
      if (cat && RETAIL_CATEGORIES.has(cat)) retailCount += 1;
    }

    return {
      logisticsCount,
      retailCount,
      hasPoiCoverage: true,
      provenance: 'estimated',
    };
  }

  const matching = poisGeoJson.features.filter(
    (feature) => feature.properties?.regionCode === regionCode
  );

  if (matching.length === 0) {
    return {
      logisticsCount: null,
      retailCount: null,
      hasPoiCoverage: false,
      provenance: 'missing',
    };
  }

  let logisticsCount = 0;
  let retailCount = 0;
  for (const feature of matching) {
    const cat = feature.properties?.category as PoiCategory | undefined;
    if (cat && LOGISTICS_CATEGORIES.has(cat)) logisticsCount += 1;
    if (cat && RETAIL_CATEGORIES.has(cat)) retailCount += 1;
  }

  return {
    logisticsCount,
    retailCount,
    hasPoiCoverage: true,
    provenance: 'official',
  };
}

function buildNationalDemographics(
  demoList: DemographicMetric[] | null
): ConsultationDemographics {
  if (!demoList || demoList.length === 0) {
    return {
      population: null,
      density: null,
      genderRatio: null,
      ageGroups: null,
      urbanizationRate: null,
      provenance: 'missing',
    };
  }

  const count = demoList.length;
  const totalPopulation = demoList.reduce((acc, item) => acc + item.population, 0);
  const avgDensity = Math.round(
    demoList.reduce((acc, item) => acc + item.density, 0) / count
  );
  const avgUrban = Number(
    (demoList.reduce((acc, item) => acc + item.urbanizationRate, 0) / count).toFixed(1)
  );
  const avgMale = Number(
    (demoList.reduce((acc, item) => acc + item.genderRatio.male, 0) / count).toFixed(1)
  );
  const avgFemale = Number(
    (demoList.reduce((acc, item) => acc + item.genderRatio.female, 0) / count).toFixed(1)
  );
  const avgUnder18 = Number(
    (demoList.reduce((acc, item) => acc + item.ageGroups.under18, 0) / count).toFixed(1)
  );
  const avgGenZ = Number(
    (demoList.reduce((acc, item) => acc + item.ageGroups.genZ, 0) / count).toFixed(1)
  );
  const avgWorkingAge = Number(
    (demoList.reduce((acc, item) => acc + item.ageGroups.workingAge, 0) / count).toFixed(1)
  );
  const avgAbove45 = Number(
    (demoList.reduce((acc, item) => acc + item.ageGroups.above45, 0) / count).toFixed(1)
  );

  return {
    population: totalPopulation,
    density: avgDensity,
    genderRatio: { male: avgMale, female: avgFemale },
    ageGroups: {
      under18: avgUnder18,
      genZ: avgGenZ,
      workingAge: avgWorkingAge,
      above45: avgAbove45,
    },
    urbanizationRate: avgUrban,
    provenance: 'estimated',
  };
}

function buildNationalEcommerce(
  ecomList: EcommerceMetric[] | null
): ConsultationEcommerce {
  if (!ecomList || ecomList.length === 0) {
    return {
      ebiScore: null,
      avgMonthlyIncome: null,
      monthlyOnlineOrders: null,
      avgOrderValue: null,
      topCategories: null,
      provenance: 'missing',
    };
  }

  const validEbi = ecomList.filter((item) => typeof item.ebiScore === 'number');
  const validIncome = ecomList.filter((item) => typeof item.avgMonthlyIncome === 'number');
  const validOrders = ecomList.filter(
    (item) => typeof item.monthlyOnlineOrders === 'number'
  );
  const validAov = ecomList.filter((item) => typeof item.avgOrderValue === 'number');

  const avg = (items: number[]) =>
    items.length > 0 ? items.reduce((acc, v) => acc + v, 0) / items.length : null;

  const avgEbi = avg(validEbi.map((x) => x.ebiScore));
  const avgIncome = avg(validIncome.map((x) => x.avgMonthlyIncome));
  const avgOrders = avg(validOrders.map((x) => x.monthlyOnlineOrders));
  const avgAov = avg(validAov.map((x) => x.avgOrderValue));

  const firstCategories = ecomList.find(
    (item) => Array.isArray(item.topCategories) && item.topCategories.length > 0
  )?.topCategories;

  return {
    ebiScore: avgEbi !== null ? Number(avgEbi.toFixed(1)) : null,
    avgMonthlyIncome: avgIncome !== null ? Math.round(avgIncome) : null,
    monthlyOnlineOrders: avgOrders !== null ? Number(avgOrders.toFixed(1)) : null,
    avgOrderValue: avgAov !== null ? Math.round(avgAov) : null,
    topCategories: firstCategories ? firstCategories.slice(0, 4) : null,
    provenance: 'estimated',
  };
}

/**
 * Assembles the 4-layer quantitative context for a selected region or National overview.
 */
export function buildConsultationRegionContext(params: {
  selectedRegion: RegionProperties | null;
  selectedDemographics: DemographicMetric | null;
  selectedEcommerce: EcommerceMetric | null;
  poisGeoJson: GeoJSON.FeatureCollection | null;
  language: Language;
  nationalDemographicsList?: DemographicMetric[] | null;
  nationalEcommerceList?: EcommerceMetric[] | null;
}): ConsultationRegionContext {
  const {
    selectedRegion,
    selectedDemographics,
    selectedEcommerce,
    poisGeoJson,
    language,
    nationalDemographicsList = null,
    nationalEcommerceList = null,
  } = params;

  if (!selectedRegion) {
    return {
      code: 'VN-NATIONAL',
      name: language === 'vi' ? 'Việt Nam (Toàn quốc)' : 'Vietnam (National)',
      level: 'country',
      isNationalFallback: true,
      demographics: buildNationalDemographics(nationalDemographicsList),
      ecommerce: buildNationalEcommerce(nationalEcommerceList),
      poiSummary: aggregatePoiSummary('VN-NATIONAL', true, poisGeoJson),
    };
  }

  const demographics: ConsultationDemographics = selectedDemographics
    ? {
        population: selectedDemographics.population ?? null,
        density: selectedDemographics.density ?? null,
        genderRatio: selectedDemographics.genderRatio
          ? {
              male: selectedDemographics.genderRatio.male ?? null,
              female: selectedDemographics.genderRatio.female ?? null,
            }
          : null,
        ageGroups: selectedDemographics.ageGroups
          ? {
              under18: selectedDemographics.ageGroups.under18 ?? null,
              genZ: selectedDemographics.ageGroups.genZ ?? null,
              workingAge: selectedDemographics.ageGroups.workingAge ?? null,
              above45: selectedDemographics.ageGroups.above45 ?? null,
            }
          : null,
        urbanizationRate: selectedDemographics.urbanizationRate ?? null,
        provenance: selectedRegion.level === 'ward' ? 'estimated' : 'official',
      }
    : {
        population: null,
        density: null,
        genderRatio: null,
        ageGroups: null,
        urbanizationRate: null,
        provenance: 'missing',
      };

  const ecommerce: ConsultationEcommerce = selectedEcommerce
    ? {
        ebiScore: selectedEcommerce.ebiScore ?? null,
        avgMonthlyIncome: selectedEcommerce.avgMonthlyIncome ?? null,
        monthlyOnlineOrders: selectedEcommerce.monthlyOnlineOrders ?? null,
        avgOrderValue: selectedEcommerce.avgOrderValue ?? null,
        topCategories:
          Array.isArray(selectedEcommerce.topCategories) &&
          selectedEcommerce.topCategories.length > 0
            ? selectedEcommerce.topCategories
            : null,
        provenance: selectedRegion.level === 'ward' ? 'estimated' : 'official',
      }
    : {
        ebiScore: null,
        avgMonthlyIncome: null,
        monthlyOnlineOrders: null,
        avgOrderValue: null,
        topCategories: null,
        provenance: 'missing',
      };

  return {
    code: selectedRegion.code,
    name: selectedRegion.name,
    level: selectedRegion.level,
    isNationalFallback: false,
    demographics,
    ecommerce,
    poiSummary: aggregatePoiSummary(selectedRegion.code, false, poisGeoJson),
  };
}

/**
 * Generates deterministic session key for (region, scenario, language, siteEvaluation) per FR-011.
 */
export function buildSessionKey(params: {
  regionCode: string | null | undefined;
  scenario: BusinessScenario;
  language: Language;
  siteEvaluation: (SiteEvaluationPayload & { attached?: boolean }) | null;
}): SessionKey {
  const normalizedCode = params.regionCode?.trim() || 'VN-NATIONAL';
  const siteEval = params.siteEvaluation;
  const isAttached = Boolean(siteEval && siteEval.attached !== false);

  const siteFingerprint =
    isAttached && siteEval
      ? `${siteEval.center[0].toFixed(4)},${siteEval.center[1].toFixed(4)}:${siteEval.radiusKm}:${siteEval.suitabilityScore}`
      : 'none';

  return `${normalizedCode}::${params.scenario}::${params.language}::${siteFingerprint}`;
}
