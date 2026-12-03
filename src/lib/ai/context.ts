import type { Language } from '@/lib/i18n/translations';
import { createCachedJsonLoader } from '@/lib/ai/format';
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

/**
 * Fetches and caches Layer 4 POI GeoJSON in module memory (never stored in Zustand).
 */
export const loadCachedPoisGeoJson =
  createCachedJsonLoader<GeoJSON.FeatureCollection>('/data/pois.geojson');

/**
 * Fetches and caches Layer 2 demographics JSON for National overview aggregation.
 */
export const loadCachedDemographics =
  createCachedJsonLoader<DemographicMetric[]>('/data/demographics.json');

/**
 * Fetches and caches Layer 3 ecommerce JSON for National overview aggregation.
 */
export const loadCachedEcommerce =
  createCachedJsonLoader<EcommerceMetric[]>('/data/ecommerce.json');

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

function selectNationalSourceRows<T extends { code: string }>(rows: T[]): T[] {
  const provinceRows = rows.filter((item) => item.code.startsWith('VN-'));
  return provinceRows.length > 0 ? provinceRows : rows;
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

  const explicitNational = demoList.find((item) => item.code === 'VN');
  if (explicitNational) {
    return {
      population: explicitNational.population ?? null,
      density: explicitNational.density ?? null,
      genderRatio: explicitNational.genderRatio
        ? {
            male: explicitNational.genderRatio.male ?? null,
            female: explicitNational.genderRatio.female ?? null,
          }
        : null,
      ageGroups: explicitNational.ageGroups
        ? {
            under18: explicitNational.ageGroups.under18 ?? null,
            genZ: explicitNational.ageGroups.genZ ?? null,
            workingAge: explicitNational.ageGroups.workingAge ?? null,
            above45: explicitNational.ageGroups.above45 ?? null,
          }
        : null,
      urbanizationRate: explicitNational.urbanizationRate ?? null,
      provenance: 'official',
    };
  }

  const rows = selectNationalSourceRows(demoList);
  const count = rows.length;
  const totalPopulation = rows.reduce(
    (acc, item) =>
      acc +
      (typeof item.population === 'number' && Number.isFinite(item.population)
        ? item.population
        : 0),
    0
  );

  const weightedOrSimpleMean = (
    selector: (item: DemographicMetric) => number | null | undefined,
    decimals = 1
  ): number | null => {
    const valid = rows
      .map((item) => ({
        value: selector(item),
        weight:
          typeof item.population === 'number' &&
          Number.isFinite(item.population) &&
          item.population > 0
            ? item.population
            : 0,
      }))
      .filter(
        (entry): entry is { value: number; weight: number } =>
          typeof entry.value === 'number' && Number.isFinite(entry.value)
      );

    if (valid.length === 0) return null;

    const totalWeight = valid.reduce((sum, entry) => sum + entry.weight, 0);
    const mean =
      totalWeight > 0
        ? valid.reduce((sum, entry) => sum + entry.value * entry.weight, 0) /
          totalWeight
        : valid.reduce((sum, entry) => sum + entry.value, 0) / valid.length;

    return decimals === 0 ? Math.round(mean) : Number(mean.toFixed(decimals));
  };

  const validDensities = rows
    .map((item) => item.density)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const avgDensity =
    validDensities.length > 0
      ? Math.round(validDensities.reduce((acc, v) => acc + v, 0) / count)
      : null;

  const avgUrban = weightedOrSimpleMean((item) => item.urbanizationRate, 1);
  const avgMale = weightedOrSimpleMean((item) => item.genderRatio?.male, 1);
  const avgFemale = weightedOrSimpleMean((item) => item.genderRatio?.female, 1);
  const avgUnder18 = weightedOrSimpleMean((item) => item.ageGroups?.under18, 1);
  const avgGenZ = weightedOrSimpleMean((item) => item.ageGroups?.genZ, 1);
  const avgWorkingAge = weightedOrSimpleMean(
    (item) => item.ageGroups?.workingAge,
    1
  );
  const avgAbove45 = weightedOrSimpleMean((item) => item.ageGroups?.above45, 1);

  return {
    population: totalPopulation,
    density: avgDensity,
    genderRatio:
      avgMale !== null || avgFemale !== null
        ? { male: avgMale, female: avgFemale }
        : null,
    ageGroups:
      avgUnder18 !== null ||
      avgGenZ !== null ||
      avgWorkingAge !== null ||
      avgAbove45 !== null
        ? {
            under18: avgUnder18,
            genZ: avgGenZ,
            workingAge: avgWorkingAge,
            above45: avgAbove45,
          }
        : null,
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

  const explicitNational = ecomList.find((item) => item.code === 'VN');
  if (explicitNational) {
    return {
      ebiScore: explicitNational.ebiScore ?? null,
      avgMonthlyIncome: explicitNational.avgMonthlyIncome ?? null,
      monthlyOnlineOrders: explicitNational.monthlyOnlineOrders ?? null,
      avgOrderValue: explicitNational.avgOrderValue ?? null,
      topCategories:
        Array.isArray(explicitNational.topCategories) &&
        explicitNational.topCategories.length > 0
          ? explicitNational.topCategories.slice(0, 4)
          : null,
      provenance: 'official',
    };
  }

  const rows = selectNationalSourceRows(ecomList);
  const validEbi = rows.filter((item) => typeof item.ebiScore === 'number');
  const validIncome = rows.filter(
    (item) => typeof item.avgMonthlyIncome === 'number'
  );
  const validOrders = rows.filter(
    (item) => typeof item.monthlyOnlineOrders === 'number'
  );
  const validAov = rows.filter(
    (item) => typeof item.avgOrderValue === 'number'
  );

  const avg = (items: number[]) =>
    items.length > 0 ? items.reduce((acc, v) => acc + v, 0) / items.length : null;

  const avgEbi = avg(validEbi.map((x) => x.ebiScore));
  const avgIncome = avg(validIncome.map((x) => x.avgMonthlyIncome));
  const avgOrders = avg(validOrders.map((x) => x.monthlyOnlineOrders));
  const avgAov = avg(validAov.map((x) => x.avgOrderValue));

  const firstCategories = rows.find(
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
