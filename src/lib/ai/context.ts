import { ACTIVE_PROVINCE } from '@/config/province';
import type { Language } from '@/lib/i18n/translations';
import {
  computeProvinceSummary,
  computeWardSummary,
  type AllMarketDatasets,
} from '@/lib/marketData';
import type {
  BusinessScenario,
  ConsultationDemographics,
  ConsultationRegionContext,
  SessionKey,
  SiteComparisonPayload,
  SiteEvaluationPayload,
} from '@/types/ai-consultant';
import {
  ALL_COMPANY_INDUSTRIES,
  ALL_EMPLOYEE_BANDS,
  ALL_POI_CATEGORIES,
  ALL_ROAD_CLASSES,
  type CompanyEmployeeBand,
  type CompanyIndustry,
  type DataSourceKind,
  type PoiCategory,
  type RoadClass,
  type SelectedEntity,
  type WardDemographicMetric,
} from '@/types/market';

function emptyByKey<K extends string>(keys: readonly K[]): Record<K, number> {
  return keys.reduce(
    (acc, k) => {
      acc[k] = 0;
      return acc;
    },
    {} as Record<K, number>,
  );
}

function normalizeDemographics(
  raw: WardDemographicMetric | null,
  fallbackAreaKm2?: number | null,
): ConsultationDemographics {
  if (!raw) {
    return {
      areaKm2: fallbackAreaKm2 ?? null,
      population: null,
      density: null,
      households: null,
      genderRatio: null,
      ageGroups: null,
      urbanizationRate: null,
      avgMonthlyIncome: null,
      provenance: 'missing',
    };
  }
  return {
    areaKm2: raw.areaKm2 ?? fallbackAreaKm2 ?? null,
    population: raw.population ?? null,
    density: raw.density ?? null,
    households: raw.households ?? null,
    genderRatio: raw.genderRatio
      ? {
          male: raw.genderRatio.male ?? null,
          female: raw.genderRatio.female ?? null,
        }
      : null,
    ageGroups: raw.ageGroups
      ? {
          under18: raw.ageGroups.under18 ?? null,
          genZ: raw.ageGroups.genZ ?? null,
          workingAge: raw.ageGroups.workingAge ?? null,
          above45: raw.ageGroups.above45 ?? null,
        }
      : null,
    urbanizationRate: raw.urbanizationRate ?? null,
    avgMonthlyIncome: raw.avgMonthlyIncome ?? null,
    provenance: raw.dataSource === 'official' ? 'official' : 'mock',
  };
}

function resolveFeatureProvenance(
  features: ReadonlyArray<{ properties: { dataSource: DataSourceKind } }>,
): 'official' | 'mock' | 'missing' {
  if (features.length === 0) return 'missing';
  return features.every((f) => f.properties.dataSource === 'official') ? 'official' : 'mock';
}

function resolveTargetWardCode(selectedEntity: SelectedEntity | null): string | null {
  if (!selectedEntity) return null;
  if (selectedEntity.type === 'ward') return selectedEntity.code;
  if (selectedEntity.type === 'company') return selectedEntity.properties.wardCode;
  if (selectedEntity.type === 'poi') return selectedEntity.properties.wardCode;
  if (selectedEntity.type === 'road') return selectedEntity.properties.wardCode;
  if (selectedEntity.type === 'place') return selectedEntity.wardCode ?? null;
  return null;
}

/**
 * Builds an empty placeholder context using ACTIVE_PROVINCE before static JSONs finish loading.
 */
export function buildDefaultProvinceContext(language: Language): ConsultationRegionContext {
  return {
    code: ACTIVE_PROVINCE.code,
    name: language === 'en' ? ACTIVE_PROVINCE.nameEn : ACTIVE_PROVINCE.name,
    level: 'province',
    areaKm2: ACTIVE_PROVINCE.areaKm2,
    demographics: normalizeDemographics(null, ACTIVE_PROVINCE.areaKm2),
    companySummary: {
      totalCompanies: 0,
      byIndustry: emptyByKey<CompanyIndustry>(ALL_COMPANY_INDUSTRIES),
      byEmployeeBand: emptyByKey<CompanyEmployeeBand>(ALL_EMPLOYEE_BANDS),
      provenance: 'missing',
    },
    poiSummary: {
      totalPois: 0,
      byCategory: emptyByKey<PoiCategory>(ALL_POI_CATEGORIES),
      logisticsCount: 0,
      retailCount: 0,
      hasPoiCoverage: false,
      provenance: 'missing',
    },
    roadSummary: {
      totalSegments: 0,
      totalLengthKm: 0,
      byClass: emptyByKey<RoadClass>(ALL_ROAD_CLASSES),
      provenance: 'missing',
    },
  };
}

/**
 * Assembles the 6-layer quantitative context for the selected entity (ward, parent ward
 * for company/poi/road, or ACTIVE_PROVINCE overview when nothing / province is selected).
 */
export function buildConsultationRegionContext(params: {
  selectedEntity: SelectedEntity | null;
  datasets: Pick<
    AllMarketDatasets,
    'province' | 'wards' | 'roads' | 'pois' | 'wardDemographics' | 'companies'
  > | null;
  language: Language;
}): ConsultationRegionContext {
  const { selectedEntity, datasets, language } = params;

  if (!datasets) {
    return buildDefaultProvinceContext(language);
  }

  const wardCode = resolveTargetWardCode(selectedEntity);
  if (wardCode) {
    const wardSummary = computeWardSummary(wardCode, datasets);
    if (wardSummary) {
      const wardPois = datasets.pois.features.filter((f) => f.properties.wardCode === wardCode);
      const wardRoads = datasets.roads.features.filter((f) => f.properties.wardCode === wardCode);
      const wardCompanies = datasets.companies.features.filter(
        (f) => f.properties.wardCode === wardCode,
      );
      return {
        code: wardSummary.code,
        name: wardSummary.name,
        level: 'ward',
        areaKm2: wardSummary.areaKm2,
        unitType: wardSummary.unitType,
        parentProvinceName:
          language === 'en' ? ACTIVE_PROVINCE.nameEn : ACTIVE_PROVINCE.name,
        demographics: normalizeDemographics(wardSummary.demographics, wardSummary.areaKm2),
        companySummary: {
          totalCompanies: wardSummary.companyCount,
          byIndustry: wardSummary.companyCountsByIndustry,
          byEmployeeBand: wardSummary.companyCountsByBand,
          provenance: resolveFeatureProvenance(wardCompanies),
        },
        poiSummary: {
          totalPois: wardSummary.poiCount,
          byCategory: wardSummary.poiCountsByCategory,
          logisticsCount: wardSummary.poiCountsByCategory.logistics ?? 0,
          retailCount: wardSummary.poiCountsByCategory.retail ?? 0,
          hasPoiCoverage: wardSummary.poiCount > 0,
          provenance: resolveFeatureProvenance(wardPois),
        },
        roadSummary: {
          totalSegments: wardSummary.roadCount,
          totalLengthKm: wardSummary.roadLengthKm,
          byClass: wardSummary.roadCountsByClass,
          provenance: resolveFeatureProvenance(wardRoads),
        },
      };
    }
  }

  const provSummary = computeProvinceSummary(datasets);
  return {
    code: provSummary.code || ACTIVE_PROVINCE.code,
    name:
      language === 'en'
        ? ACTIVE_PROVINCE.nameEn
        : provSummary.name || ACTIVE_PROVINCE.name,
    level: 'province',
    areaKm2: provSummary.areaKm2 || ACTIVE_PROVINCE.areaKm2,
    demographics: normalizeDemographics(
      provSummary.demographics,
      provSummary.areaKm2 || ACTIVE_PROVINCE.areaKm2,
    ),
    companySummary: {
      totalCompanies: provSummary.totalCompanies,
      byIndustry: provSummary.companyCountsByIndustry,
      byEmployeeBand: provSummary.companyCountsByBand,
      provenance: resolveFeatureProvenance(datasets.companies.features),
    },
    poiSummary: {
      totalPois: provSummary.totalPois,
      byCategory: provSummary.poiCountsByCategory,
      logisticsCount: provSummary.poiCountsByCategory.logistics ?? 0,
      retailCount: provSummary.poiCountsByCategory.retail ?? 0,
      hasPoiCoverage: provSummary.totalPois > 0,
      officialCount: provSummary.officialPoiCount,
      mockCount: provSummary.mockPoiCount,
      provenance: resolveFeatureProvenance(datasets.pois.features),
    },
    roadSummary: {
      totalSegments: provSummary.totalRoads,
      totalLengthKm: provSummary.totalRoadLengthKm,
      byClass: provSummary.roadCountsByClass,
      provenance: resolveFeatureProvenance(datasets.roads.features),
    },
  };
}

function formatSiteFingerprint(site: SiteEvaluationPayload): string {
  return `${site.center[0].toFixed(4)},${site.center[1].toFixed(4)}:${site.radiusKm}:${site.suitabilityScore}`;
}

/**
 * Generates deterministic session key for (region, scenario, language, siteEvaluation, comparisonSites).
 */
export function buildSessionKey(params: {
  regionCode: string | null | undefined;
  scenario: BusinessScenario;
  language: Language;
  siteEvaluation: (SiteEvaluationPayload & { attached?: boolean }) | null;
  comparisonSites?: SiteComparisonPayload | null;
}): SessionKey {
  const normalizedCode = params.regionCode?.trim() || ACTIVE_PROVINCE.code;
  const siteEval = params.siteEvaluation;
  const isAttached = Boolean(siteEval && siteEval.attached !== false);

  if (params.comparisonSites) {
    const fpA = formatSiteFingerprint(params.comparisonSites.siteA);
    const fpB = formatSiteFingerprint(params.comparisonSites.siteB);
    return `${normalizedCode}::${params.scenario}::${params.language}::compare(${fpA}|${fpB})`;
  }

  const siteFingerprint =
    isAttached && siteEval ? formatSiteFingerprint(siteEval) : 'none';

  return `${normalizedCode}::${params.scenario}::${params.language}::${siteFingerprint}`;
}
