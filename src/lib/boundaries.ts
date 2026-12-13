import Fuse from 'fuse.js';
import type { AdminLevel, RegionProperties } from '@/types/market';
import type {
  BreadcrumbItem,
  Province63To34Entry,
  RegionSearchEntry,
} from '@/types/boundaries';

const BOUNDARY_URLS: Record<AdminLevel, string> = {
  country: '/data/boundaries/country.geojson',
  province: '/data/boundaries/provinces.geojson',
  district: '/data/boundaries/districts.geojson',
  ward: '/data/boundaries/wards.geojson',
};

const MAPPING_63_TO_34_URL = '/data/boundaries/mapping_63_to_34.json';

const PROVINCES_WITH_CHILDREN = new Set(['VN-HN', 'VN-DN', 'VN-SG']);
const DISTRICTS_WITH_CHILDREN = new Set(['005', '006', '760', '778']);

const boundaryCache = new Map<AdminLevel, GeoJSON.FeatureCollection>();
const boundaryPromises = new Map<AdminLevel, Promise<GeoJSON.FeatureCollection>>();

let mappingCache: Province63To34Entry[] | null = null;
let mappingPromise: Promise<Province63To34Entry[]> | null = null;

let regionPropsCache: Record<string, RegionProperties> | null = null;
let regionPropsPromise: Promise<Record<string, RegionProperties>> | null = null;

let searchIndexCache: RegionSearchEntry[] | null = null;
let searchIndexPromise: Promise<RegionSearchEntry[]> | null = null;

let combinedCollectionCache: GeoJSON.FeatureCollection | null = null;
let combinedCollectionPromise: Promise<GeoJSON.FeatureCollection> | null = null;

/**
 * Normalizes Vietnamese strings into accent-folded lowercase ASCII for consistent
 * search and matching regardless of diacritics, `đ/d`, tone placement, or punctuation.
 */
export function normalizeVietnameseText(input: string): string {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function hasSubordinateBoundaries(code: string, level: AdminLevel): boolean {
  if (level === 'country') return true;
  if (level === 'province') return PROVINCES_WITH_CHILDREN.has(code);
  if (level === 'district') return DISTRICTS_WITH_CHILDREN.has(code);
  return false;
}

export function getRecommendedZoom(level: AdminLevel, hasChildren?: boolean): number {
  switch (level) {
    case 'country':
      return 5.5;
    case 'province':
      return hasChildren ? 10.5 : 8.5;
    case 'district':
      return hasChildren ? 13.2 : 12.5;
    case 'ward':
      return 14.5;
  }
}

export function parseCenter(
  rawCenter: unknown,
  fallback: [number, number] = [106.5, 16.0]
): [number, number] {
  if (Array.isArray(rawCenter) && rawCenter.length >= 2) {
    const lng = Number(rawCenter[0]);
    const lat = Number(rawCenter[1]);
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  if (typeof rawCenter === 'string') {
    try {
      const parsed = JSON.parse(rawCenter) as unknown;
      if (Array.isArray(parsed) && parsed.length >= 2) {
        const lng = Number(parsed[0]);
        const lat = Number(parsed[1]);
        if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
      }
    } catch {
      // fall through to fallback
    }
  }
  return fallback;
}

export function parseAdminLevel(
  raw: unknown,
  fallback: AdminLevel = 'province'
): AdminLevel {
  if (raw === 'country' || raw === 'province' || raw === 'district' || raw === 'ward') {
    return raw;
  }
  return fallback;
}

export function extractRegionProperties(
  props: Record<string, unknown> | null | undefined,
  fallbackLevel: AdminLevel = 'province',
  fallbackCenter: [number, number] = [106.5, 16.0]
): RegionProperties | null {
  if (!props) return null;
  const code = typeof props.code === 'string' ? props.code : '';
  const name = typeof props.name === 'string' ? props.name : code;
  if (!code) return null;

  return {
    code,
    name,
    level: parseAdminLevel(props.level, fallbackLevel),
    parentCode: typeof props.parentCode === 'string' ? props.parentCode : undefined,
    center: parseCenter(props.center, fallbackCenter),
  };
}

export async function loadBoundaryCollection(
  level: AdminLevel
): Promise<GeoJSON.FeatureCollection> {
  const cached = boundaryCache.get(level);
  if (cached) return cached;

  const inflight = boundaryPromises.get(level);
  if (inflight) return inflight;

  const promise = fetch(BOUNDARY_URLS[level])
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch ${BOUNDARY_URLS[level]}: ${res.status}`);
      }
      return res.json() as Promise<GeoJSON.FeatureCollection>;
    })
    .then((data) => {
      if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
        throw new Error(`Invalid GeoJSON FeatureCollection at ${BOUNDARY_URLS[level]}`);
      }
      boundaryCache.set(level, data);
      return data;
    })
    .finally(() => {
      boundaryPromises.delete(level);
    });

  boundaryPromises.set(level, promise);
  return promise;
}

export async function loadFilteredBoundaries(
  level: AdminLevel,
  parentCode?: string | null
): Promise<GeoJSON.FeatureCollection> {
  const collection = await loadBoundaryCollection(level);
  if (!parentCode || level === 'country' || level === 'province') {
    return collection;
  }

  return {
    type: 'FeatureCollection',
    features: collection.features.filter(
      (feature) => String(feature.properties?.parentCode ?? '') === parentCode
    ),
  };
}

export async function loadAllBoundaryFeaturesCollection(): Promise<GeoJSON.FeatureCollection> {
  if (combinedCollectionCache) return combinedCollectionCache;
  if (combinedCollectionPromise) return combinedCollectionPromise;

  combinedCollectionPromise = Promise.all([
    loadBoundaryCollection('country'),
    loadBoundaryCollection('province'),
    loadBoundaryCollection('district'),
    loadBoundaryCollection('ward'),
  ])
    .then(([country, provinces, districts, wards]) => {
      combinedCollectionCache = {
        type: 'FeatureCollection',
        features: [
          ...country.features,
          ...provinces.features,
          ...districts.features,
          ...wards.features,
        ],
      };
      return combinedCollectionCache;
    })
    .finally(() => {
      combinedCollectionPromise = null;
    });

  return combinedCollectionPromise;
}

export async function loadAllRegionProperties(): Promise<Record<string, RegionProperties>> {
  if (regionPropsCache) return regionPropsCache;
  if (regionPropsPromise) return regionPropsPromise;

  regionPropsPromise = Promise.all([
    loadBoundaryCollection('country'),
    loadBoundaryCollection('province'),
    loadBoundaryCollection('district'),
    loadBoundaryCollection('ward'),
  ])
    .then((collections) => {
      const map: Record<string, RegionProperties> = {};
      for (const col of collections) {
        for (const feature of col.features) {
          const region = extractRegionProperties(
            feature.properties as Record<string, unknown> | undefined
          );
          if (region) {
            map[region.code] = region;
          }
        }
      }
      regionPropsCache = map;
      return map;
    })
    .finally(() => {
      regionPropsPromise = null;
    });

  return regionPropsPromise;
}

export async function loadProvince63To34Mapping(): Promise<Province63To34Entry[]> {
  if (mappingCache) return mappingCache;
  if (mappingPromise) return mappingPromise;

  mappingPromise = fetch(MAPPING_63_TO_34_URL)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch ${MAPPING_63_TO_34_URL}: ${res.status}`);
      }
      return res.json() as Promise<Province63To34Entry[]>;
    })
    .then((data) => {
      mappingCache = Array.isArray(data) ? data : [];
      return mappingCache;
    })
    .finally(() => {
      mappingPromise = null;
    });

  return mappingPromise;
}

function buildExtraAliasesForUnit(region: RegionProperties, mappingEntry?: Province63To34Entry): string[] {
  const aliases = new Set<string>();
  const stripped = region.name
    .replace(/^(Thành phố|Tỉnh|Quận|Huyện|Thị xã|Phường|Xã|Thị trấn)\s+/i, '')
    .trim();
  if (stripped && stripped !== region.name) {
    aliases.add(stripped);
  }

  if (region.level === 'country') {
    aliases.add('Vietnam');
    aliases.add('Việt Nam');
    aliases.add('VN');
    aliases.add('Toàn quốc');
  }

  if (mappingEntry) {
    aliases.add(mappingEntry.new34NameVi);
    aliases.add(mappingEntry.gsoCode);
    for (const a of mappingEntry.aliases) {
      if (a) aliases.add(a);
    }
  }

  if (region.level === 'district') {
    const qMatch = region.name.match(/^Quận\s+(\d+)$/i);
    if (qMatch) {
      aliases.add(`Q${qMatch[1]}`);
      aliases.add(`Q.${qMatch[1]}`);
      aliases.add(`District ${qMatch[1]}`);
    }
    if (region.code === '769') {
      aliases.add('TP Thủ Đức');
      aliases.add('Thu Duc City');
    }
  }

  return Array.from(aliases);
}

/**
 * Pure builder for the 113-entry fuzzy search index.
 */
export function buildSearchIndexFromCollections(
  collections: GeoJSON.FeatureCollection[],
  mapping63To34: Province63To34Entry[]
): RegionSearchEntry[] {
  const mappingByCode = new Map<string, Province63To34Entry>();
  for (const m of mapping63To34) {
    mappingByCode.set(m.code, m);
  }

  const regionsByCode = new Map<string, RegionProperties>();
  const orderedRegions: RegionProperties[] = [];

  for (const col of collections) {
    for (const feature of col.features) {
      const region = extractRegionProperties(
        feature.properties as Record<string, unknown> | undefined
      );
      if (region && !regionsByCode.has(region.code)) {
        regionsByCode.set(region.code, region);
        orderedRegions.push(region);
      }
    }
  }

  return orderedRegions.map((region) => {
    const parent = region.parentCode ? regionsByCode.get(region.parentCode) : undefined;
    const mappingEntry = mappingByCode.get(region.code);
    const aliases = buildExtraAliasesForUnit(region, mappingEntry);
    const normalizedAliases = Array.from(
      new Set(aliases.map((a) => normalizeVietnameseText(a)).filter(Boolean))
    );

    const hasChildren = hasSubordinateBoundaries(region.code, region.level);
    return {
      code: region.code,
      name: region.name,
      normalizedName: normalizeVietnameseText(region.name),
      level: region.level,
      parentCode: region.parentCode,
      parentName: parent?.name,
      aliases,
      normalizedAliases,
      center: region.center,
      zoom: getRecommendedZoom(region.level, hasChildren),
    };
  });
}

export async function buildSearchIndex(): Promise<RegionSearchEntry[]> {
  if (searchIndexCache) return searchIndexCache;
  if (searchIndexPromise) return searchIndexPromise;

  searchIndexPromise = Promise.all([
    loadBoundaryCollection('country'),
    loadBoundaryCollection('province'),
    loadBoundaryCollection('district'),
    loadBoundaryCollection('ward'),
    loadProvince63To34Mapping(),
  ])
    .then(([country, provinces, districts, wards, mapping]) => {
      searchIndexCache = buildSearchIndexFromCollections(
        [country, provinces, districts, wards],
        mapping
      );
      return searchIndexCache;
    })
    .finally(() => {
      searchIndexPromise = null;
    });

  return searchIndexPromise;
}

export function createRegionSearchFuse(entries: RegionSearchEntry[]): Fuse<RegionSearchEntry> {
  return new Fuse(entries, {
    keys: [
      { name: 'name', weight: 0.4 },
      { name: 'normalizedName', weight: 0.35 },
      { name: 'aliases', weight: 0.15 },
      { name: 'normalizedAliases', weight: 0.1 },
      { name: 'code', weight: 0.1 },
    ],
    threshold: 0.35,
    ignoreLocation: true,
    minMatchCharLength: 1,
    includeScore: true,
  });
}

/**
 * Queries Fuse with both raw and Vietnamese-normalized text so accented queries match
 * unaccented aliases (and vice versa) while preserving ranked order.
 */
export function searchRegions(
  fuse: Fuse<RegionSearchEntry>,
  rawQuery: string,
  limit = 8
): RegionSearchEntry[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  const normalized = normalizeVietnameseText(trimmed);
  const rawResults = fuse.search(trimmed, { limit: limit * 2 });
  const normResults =
    normalized && normalized !== trimmed.toLowerCase()
      ? fuse.search(normalized, { limit: limit * 2 })
      : [];

  const bestByCode = new Map<string, { item: RegionSearchEntry; score: number }>();
  for (const res of [...rawResults, ...normResults]) {
    const score = res.score ?? 1;
    const prev = bestByCode.get(res.item.code);
    if (!prev || score < prev.score) {
      bestByCode.set(res.item.code, { item: res.item, score });
    }
  }

  return Array.from(bestByCode.values())
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((r) => r.item);
}

/**
 * Resolves the full breadcrumb path and target drill-down tier for any selected region,
 * used by SearchBar when jumping directly to a province, district, or ward.
 */
export function resolveDrillStateForRegion(
  region: RegionProperties,
  allRegions: Record<string, RegionProperties>
): {
  nextLevel: AdminLevel;
  trail: BreadcrumbItem[];
  zoom: number;
} {
  const vnRoot: BreadcrumbItem = {
    code: 'VN',
    name: allRegions['VN']?.name ?? 'Việt Nam',
    level: 'country',
    center: [106.0, 16.0],
    zoom: 5.5,
  };

  if (region.level === 'country') {
    return { nextLevel: 'province', trail: [vnRoot], zoom: 5.5 };
  }

  if (region.level === 'province') {
    const hasChildren = hasSubordinateBoundaries(region.code, 'province');
    const zoom = getRecommendedZoom('province', hasChildren);
    if (hasChildren) {
      return {
        nextLevel: 'district',
        trail: [
          vnRoot,
          { code: region.code, name: region.name, level: 'province', center: region.center, zoom },
        ],
        zoom,
      };
    }
    return { nextLevel: 'province', trail: [vnRoot], zoom };
  }

  if (region.level === 'district') {
    const parentProv = region.parentCode ? allRegions[region.parentCode] : undefined;
    const hasChildren = hasSubordinateBoundaries(region.code, 'district');
    const zoom = getRecommendedZoom('district', hasChildren);
    const trail: BreadcrumbItem[] = [vnRoot];
    if (parentProv) {
      trail.push({
        code: parentProv.code,
        name: parentProv.name,
        level: 'province',
        center: parentProv.center,
        zoom: getRecommendedZoom('province', true),
      });
    }
    if (hasChildren) {
      trail.push({
        code: region.code,
        name: region.name,
        level: 'district',
        center: region.center,
        zoom,
      });
      return { nextLevel: 'ward', trail, zoom };
    }
    return { nextLevel: 'district', trail, zoom };
  }

  // Ward level: trail is [VN, Province, District] so AdminBreadcrumb displays parent hierarchy
  const parentDist = region.parentCode ? allRegions[region.parentCode] : undefined;
  const parentProv = parentDist?.parentCode ? allRegions[parentDist.parentCode] : undefined;
  const trail: BreadcrumbItem[] = [vnRoot];
  if (parentProv) {
    trail.push({
      code: parentProv.code,
      name: parentProv.name,
      level: 'province',
      center: parentProv.center,
      zoom: getRecommendedZoom('province', true),
    });
  }
  if (parentDist) {
    trail.push({
      code: parentDist.code,
      name: parentDist.name,
      level: 'district',
      center: parentDist.center,
      zoom: getRecommendedZoom('district', true),
    });
  }

  return {
    nextLevel: 'ward',
    trail,
    zoom: getRecommendedZoom('ward', false),
  };
}
