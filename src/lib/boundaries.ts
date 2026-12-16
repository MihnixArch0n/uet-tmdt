import Fuse from 'fuse.js';
import type { AdminLevel, RegionProperties, WardUnitType } from '@/types/market';
import type {
  BreadcrumbItem,
  Province63To34Entry,
  RegionSearchEntry,
} from '@/types/boundaries';
import {
  COUNTRY_DEFAULT_ZOOM,
  estimateZoomFromArea,
  type LngLatBbox,
} from '@/lib/camera';

export const BOUNDARY_URLS = {
  country: '/data/boundaries/country.geojson',
  province: '/data/boundaries/provinces.geojson',
} as const;

const SEARCH_INDEX_URL = '/data/boundaries/search_index.json';
const MAPPING_63_TO_34_URL = '/data/boundaries/mapping_63_to_34.json';

const ADMIN_PREFIX_REGEX = /^(Thành phố|Tỉnh|Phường|Xã|Đặc khu)\s+/i;
const NORMALIZED_ADMIN_PREFIX_REGEX = /^(thanh pho|tinh|phuong|xa|dac khu)\s+/;
const PROVINCE_CODE_REGEX = /^\d{2}$/;

const boundaryCache = new Map<'country' | 'province', GeoJSON.FeatureCollection>();
const boundaryPromises = new Map<'country' | 'province', Promise<GeoJSON.FeatureCollection>>();

const wardCache = new Map<string, GeoJSON.FeatureCollection>();
const wardPromises = new Map<string, Promise<GeoJSON.FeatureCollection>>();

let mappingCache: Province63To34Entry[] | null = null;
let mappingPromise: Promise<Province63To34Entry[]> | null = null;

let searchIndexMetadataCache: RegionSearchEntry[] | null = null;
let searchIndexMetadataPromise: Promise<RegionSearchEntry[]> | null = null;

let regionPropsCache: Record<string, RegionProperties> | null = null;
let regionPropsPromise: Promise<Record<string, RegionProperties>> | null = null;

let searchIndexCache: RegionSearchEntry[] | null = null;
let searchIndexPromise: Promise<RegionSearchEntry[]> | null = null;

let combinedCollectionCache: GeoJSON.FeatureCollection | null = null;
let combinedCollectionPromise: Promise<GeoJSON.FeatureCollection> | null = null;

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function stripAdminPrefix(name: string): string {
  return name.replace(ADMIN_PREFIX_REGEX, '').trim();
}

function stripNormalizedAdminPrefix(normalized: string): string {
  return normalized.replace(NORMALIZED_ADMIN_PREFIX_REGEX, '').trim();
}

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

export function inferAdminLevelFromCode(code: string): AdminLevel {
  if (code === 'VN') return 'country';
  if (PROVINCE_CODE_REGEX.test(code)) return 'province';
  return 'ward';
}

export function hasSubordinateBoundaries(_code: string, level: AdminLevel): boolean {
  return level === 'country' || level === 'province';
}

export function getRecommendedZoom(
  level: AdminLevel,
  hasChildren?: boolean,
  areaKm2?: number | null
): number {
  if (level === 'country') {
    return COUNTRY_DEFAULT_ZOOM;
  }
  if (typeof areaKm2 === 'number' && Number.isFinite(areaKm2) && areaKm2 > 0) {
    return estimateZoomFromArea(level, areaKm2);
  }
  switch (level) {
    case 'province':
      return hasChildren === false ? 7.8 : 8.2;
    case 'ward':
      return 11.2;
  }
}

export function parseBbox(rawBbox: unknown): LngLatBbox | undefined {
  let candidate: unknown = rawBbox;
  if (typeof candidate === 'string') {
    try {
      candidate = JSON.parse(candidate) as unknown;
    } catch {
      return undefined;
    }
  }
  if (Array.isArray(candidate) && candidate.length === 4) {
    const nums = candidate.map((n) => Number(n));
    if (
      nums.every((n) => Number.isFinite(n)) &&
      nums[2] >= nums[0] &&
      nums[3] >= nums[1]
    ) {
      return [nums[0], nums[1], nums[2], nums[3]];
    }
  }
  return undefined;
}

export function parseCenter(
  rawCenter: unknown,
  fallback: [number, number] = [106.0, 16.0]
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
  if (raw === 'country' || raw === 'province' || raw === 'ward') {
    return raw;
  }
  return fallback;
}

function parseWardUnitType(raw: unknown): WardUnitType | undefined {
  if (raw === 'Phường' || raw === 'Xã' || raw === 'Đặc khu') {
    return raw;
  }
  return undefined;
}

export function extractRegionProperties(
  props: Record<string, unknown> | null | undefined,
  fallbackLevel: AdminLevel = 'province',
  fallbackCenter: [number, number] = [106.0, 16.0]
): RegionProperties | null {
  if (!props) return null;
  const code = typeof props.code === 'string' ? props.code : '';
  const name = typeof props.name === 'string' ? props.name : code;
  if (!code) return null;

  const region: RegionProperties = {
    code,
    name,
    level: parseAdminLevel(props.level, fallbackLevel),
    parentCode: typeof props.parentCode === 'string' ? props.parentCode : undefined,
    center: parseCenter(props.center, fallbackCenter),
  };

  if (typeof props.nameEn === 'string' && props.nameEn.trim().length > 0) {
    region.nameEn = props.nameEn.trim();
  }

  if (typeof props.areaKm2 === 'number' && Number.isFinite(props.areaKm2)) {
    region.areaKm2 = props.areaKm2;
  } else if (props.areaKm2 === null) {
    region.areaKm2 = null;
  }

  const unitType = parseWardUnitType(props.unitType);
  if (unitType) {
    region.unitType = unitType;
  }

  if (typeof props.wardCount === 'number' && Number.isFinite(props.wardCount)) {
    region.wardCount = props.wardCount;
  }

  if (typeof props.hasChildren === 'boolean') {
    region.hasChildren = props.hasChildren;
  }

  const bbox = parseBbox(props.bbox);
  if (bbox) {
    region.bbox = bbox;
  }

  return region;
}

export async function loadBoundaryCollection(
  level: 'country' | 'province'
): Promise<GeoJSON.FeatureCollection> {
  const cached = boundaryCache.get(level);
  if (cached) return cached;

  const inflight = boundaryPromises.get(level);
  if (inflight) return inflight;

  const url = BOUNDARY_URLS[level];
  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch ${url}: ${res.status}`);
      }
      return res.json() as Promise<GeoJSON.FeatureCollection>;
    })
    .then((data) => {
      if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
        throw new Error(`Invalid GeoJSON FeatureCollection at ${url}`);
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

/**
 * Lazy-loads the ward GeoJSON collection for a single 2-digit GSO province code.
 * Cached in module memory with inflight request deduplication; never stored in Zustand.
 */
export async function loadWardsForProvince(
  provinceCode: string
): Promise<GeoJSON.FeatureCollection> {
  if (!PROVINCE_CODE_REGEX.test(provinceCode)) {
    return emptyFeatureCollection();
  }

  const cached = wardCache.get(provinceCode);
  if (cached) return cached;

  const inflight = wardPromises.get(provinceCode);
  if (inflight) return inflight;

  const url = `/data/boundaries/wards/${provinceCode}.geojson`;
  const promise = fetch(url)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch ${url}: ${res.status}`);
      }
      return res.json() as Promise<GeoJSON.FeatureCollection>;
    })
    .then((data) => {
      if (!data || data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
        throw new Error(`Invalid GeoJSON FeatureCollection at ${url}`);
      }
      wardCache.set(provinceCode, data);
      return data;
    })
    .finally(() => {
      wardPromises.delete(provinceCode);
    });

  wardPromises.set(provinceCode, promise);
  return promise;
}

export const loadProvinceWards = loadWardsForProvince;

export async function loadFilteredBoundaries(
  level: AdminLevel,
  parentCode?: string | null
): Promise<GeoJSON.FeatureCollection> {
  if (level === 'country') {
    return loadBoundaryCollection('country');
  }
  if (level === 'province') {
    return loadBoundaryCollection('province');
  }
  if (!parentCode || !PROVINCE_CODE_REGEX.test(parentCode)) {
    return emptyFeatureCollection();
  }
  return loadWardsForProvince(parentCode);
}

/**
 * Resolves the exact geographic bounding box `[minLng, minLat, maxLng, maxLat]`
 * for a province or ward, reusing cached boundary GeoJSON collections whenever possible.
 */
export async function resolveRegionBbox(
  region: Pick<RegionProperties, 'code' | 'level' | 'parentCode' | 'bbox'>
): Promise<LngLatBbox | undefined> {
  const direct = parseBbox(region.bbox);
  if (direct) return direct;

  if (region.level === 'country') {
    return undefined;
  }

  try {
    let collection: GeoJSON.FeatureCollection | null = null;
    if (region.level === 'province') {
      collection = await loadBoundaryCollection('province');
    } else if (region.level === 'ward' && region.parentCode && PROVINCE_CODE_REGEX.test(region.parentCode)) {
      collection = await loadWardsForProvince(region.parentCode);
    }

    if (!collection) return undefined;
    const match = collection.features.find(
      (f) => (f.properties as Record<string, unknown> | undefined)?.code === region.code
    );
    return parseBbox((match?.properties as Record<string, unknown> | undefined)?.bbox);
  } catch {
    return undefined;
  }
}

/**
 * Returns country + 34-province GeoJSON features without eagerly fetching 34 ward files.
 */
export async function loadAllBoundaryFeaturesCollection(): Promise<GeoJSON.FeatureCollection> {
  if (combinedCollectionCache) return combinedCollectionCache;
  if (combinedCollectionPromise) return combinedCollectionPromise;

  combinedCollectionPromise = Promise.all([
    loadBoundaryCollection('country'),
    loadBoundaryCollection('province'),
  ])
    .then(([country, provinces]) => {
      combinedCollectionCache = {
        type: 'FeatureCollection',
        features: [...country.features, ...provinces.features],
      };
      return combinedCollectionCache;
    })
    .finally(() => {
      combinedCollectionPromise = null;
    });

  return combinedCollectionPromise;
}

/**
 * Fetches the lightweight geometry-free 3,356-unit search index metadata.
 */
export async function loadSearchIndexMetadata(): Promise<RegionSearchEntry[]> {
  if (searchIndexMetadataCache) return searchIndexMetadataCache;
  if (searchIndexMetadataPromise) return searchIndexMetadataPromise;

  searchIndexMetadataPromise = fetch(SEARCH_INDEX_URL)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to fetch ${SEARCH_INDEX_URL}: ${res.status}`);
      }
      return res.json() as Promise<RegionSearchEntry[]>;
    })
    .then((data) => {
      searchIndexMetadataCache = Array.isArray(data) ? data : [];
      return searchIndexMetadataCache;
    })
    .finally(() => {
      searchIndexMetadataPromise = null;
    });

  return searchIndexMetadataPromise;
}

/**
 * Builds an O(1) lookup of all 3,356 administrative units from lightweight `search_index.json`
 * so startup never downloads all 34 ward GeoJSON files.
 */
export async function loadAllRegionProperties(): Promise<Record<string, RegionProperties>> {
  if (regionPropsCache) return regionPropsCache;
  if (regionPropsPromise) return regionPropsPromise;

  regionPropsPromise = loadSearchIndexMetadata()
    .then((entries) => {
      const map: Record<string, RegionProperties> = {};
      for (const entry of entries) {
        if (!entry || typeof entry.code !== 'string' || !entry.code) continue;
        const level = parseAdminLevel(entry.level, inferAdminLevelFromCode(entry.code));
        const region: RegionProperties = {
          code: entry.code,
          name: entry.name,
          ...(entry.nameEn ? { nameEn: entry.nameEn } : {}),
          level,
          parentCode: entry.parentCode,
          center: parseCenter(entry.center),
          hasChildren: hasSubordinateBoundaries(entry.code, level),
        };
        if (entry.unitType) {
          region.unitType = entry.unitType;
        }
        if (entry.areaKm2 !== undefined) {
          region.areaKm2 = entry.areaKm2;
        }
        map[entry.code] = region;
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

interface MappingLookup {
  byNew34Code: Map<string, Province63To34Entry[]>;
  byNew34Name: Map<string, Province63To34Entry[]>;
  byLegacyCode: Map<string, Province63To34Entry>;
}

function buildMappingLookup(mapping63To34: Province63To34Entry[]): MappingLookup {
  const byNew34Code = new Map<string, Province63To34Entry[]>();
  const byNew34Name = new Map<string, Province63To34Entry[]>();
  const byLegacyCode = new Map<string, Province63To34Entry>();

  for (const m of mapping63To34) {
    if (!m) continue;
    if (m.code) byLegacyCode.set(m.code, m);
    if (m.new34Code) {
      const list = byNew34Code.get(m.new34Code) ?? [];
      list.push(m);
      byNew34Code.set(m.new34Code, list);
    }
    const normNewName = normalizeVietnameseText(m.new34NameVi);
    if (normNewName) {
      const list = byNew34Name.get(normNewName) ?? [];
      list.push(m);
      byNew34Name.set(normNewName, list);
    }
  }

  return { byNew34Code, byNew34Name, byLegacyCode };
}

function resolveMappingsForProvince(
  code: string,
  name: string,
  lookup: MappingLookup
): Province63To34Entry[] {
  const results = new Map<string, Province63To34Entry>();
  for (const m of lookup.byNew34Code.get(code) ?? []) {
    results.set(m.code, m);
  }
  const normName = normalizeVietnameseText(name);
  for (const m of lookup.byNew34Name.get(normName) ?? []) {
    results.set(m.code, m);
  }
  const legacy = lookup.byLegacyCode.get(code);
  if (legacy) {
    results.set(legacy.code, legacy);
  }
  return Array.from(results.values());
}

function buildAliasesAndMergedFrom(
  region: {
    code: string;
    name: string;
    nameEn?: string;
    level: AdminLevel;
    aliases?: string[];
  },
  matchedMappings: Province63To34Entry[]
): {
  aliases: string[];
  normalizedAliases: string[];
  mergedFrom?: string[];
  mergedFromEn?: string[];
} {
  const aliases = new Set<string>(region.aliases ?? []);
  if (region.nameEn) {
    aliases.add(region.nameEn);
  }
  const stripped = stripAdminPrefix(region.name);
  if (stripped && stripped !== region.name) {
    aliases.add(stripped);
  }

  if (region.level === 'country') {
    aliases.add('Vietnam');
    aliases.add('Việt Nam');
    aliases.add('VN');
    aliases.add('Toàn quốc');
  }

  const mergedFromSet = new Set<string>();
  const mergedFromEnSet = new Set<string>();
  const normCoreRegionName = normalizeVietnameseText(stripAdminPrefix(region.name));

  for (const m of matchedMappings) {
    if (m.nameVi) {
      aliases.add(m.nameVi);
      const strippedLegacy = stripAdminPrefix(m.nameVi);
      if (strippedLegacy) aliases.add(strippedLegacy);
      if (normalizeVietnameseText(strippedLegacy) !== normCoreRegionName) {
        mergedFromSet.add(m.nameVi);
        if (m.nameEn) mergedFromEnSet.add(m.nameEn);
      }
    }
    if (m.nameEn) aliases.add(m.nameEn);
    if (m.new34NameVi) aliases.add(m.new34NameVi);
    if (m.new34NameEn) aliases.add(m.new34NameEn);
    if (m.gsoCode) aliases.add(m.gsoCode);
    if (m.code) aliases.add(m.code);
    for (const a of m.aliases ?? []) {
      if (a) aliases.add(a);
    }
  }

  const aliasList = Array.from(aliases);
  const normalizedAliases = Array.from(
    new Set(aliasList.map((a) => normalizeVietnameseText(a)).filter(Boolean))
  );
  const mergedFrom = mergedFromSet.size > 0 ? Array.from(mergedFromSet) : undefined;
  const mergedFromEn = mergedFromEnSet.size > 0 ? Array.from(mergedFromEnSet) : undefined;

  return { aliases: aliasList, normalizedAliases, mergedFrom, mergedFromEn };
}

/**
 * Attaches legacy 63-to-34 province aliases and `mergedFrom` provenance onto pre-built
 * `search_index.json` entries without altering geometry-free metadata.
 */
export function enrichSearchIndexEntries(
  entries: RegionSearchEntry[],
  mapping63To34: Province63To34Entry[]
): RegionSearchEntry[] {
  const lookup = buildMappingLookup(mapping63To34);
  const nameEnByCode = new Map<string, string>();
  for (const entry of entries) {
    if (entry?.code && entry.nameEn) {
      nameEnByCode.set(entry.code, entry.nameEn);
    }
  }

  return entries.map((entry) => {
    const matchedMappings =
      entry.level === 'province'
        ? resolveMappingsForProvince(entry.code, entry.name, lookup)
        : [];
    const { aliases, normalizedAliases, mergedFrom, mergedFromEn } =
      buildAliasesAndMergedFrom(entry, matchedMappings);
    const mergedList = Array.from(new Set([...(entry.mergedFrom ?? []), ...(mergedFrom ?? [])]));
    const mergedEnList = Array.from(
      new Set([...(entry.mergedFromEn ?? []), ...(mergedFromEn ?? [])])
    );
    const parentNameEn =
      entry.parentNameEn ??
      (entry.parentCode ? nameEnByCode.get(entry.parentCode) : undefined);

    return {
      ...entry,
      ...(parentNameEn ? { parentNameEn } : {}),
      normalizedName: entry.normalizedName || normalizeVietnameseText(entry.name),
      aliases,
      normalizedAliases,
      ...(mergedList.length > 0 ? { mergedFrom: mergedList } : {}),
      ...(mergedEnList.length > 0 ? { mergedFromEn: mergedEnList } : {}),
    };
  });
}

/**
 * Pure builder for the fuzzy search index from GeoJSON feature collections.
 */
export function buildSearchIndexFromCollections(
  collections: GeoJSON.FeatureCollection[],
  mapping63To34: Province63To34Entry[]
): RegionSearchEntry[] {
  const lookup = buildMappingLookup(mapping63To34);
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
    const matchedMappings =
      region.level === 'province'
        ? resolveMappingsForProvince(region.code, region.name, lookup)
        : [];
    const { aliases, normalizedAliases, mergedFrom, mergedFromEn } =
      buildAliasesAndMergedFrom(region, matchedMappings);
    const hasChildren = hasSubordinateBoundaries(region.code, region.level);

    const entry: RegionSearchEntry = {
      code: region.code,
      name: region.name,
      ...(region.nameEn ? { nameEn: region.nameEn } : {}),
      normalizedName: normalizeVietnameseText(region.name),
      level: region.level,
      parentCode: region.parentCode,
      parentName: parent?.name,
      ...(parent?.nameEn ? { parentNameEn: parent.nameEn } : {}),
      aliases,
      normalizedAliases,
      center: region.center,
      zoom: getRecommendedZoom(region.level, hasChildren),
    };

    if (region.unitType) entry.unitType = region.unitType;
    if (region.areaKm2 !== undefined) entry.areaKm2 = region.areaKm2;
    if (mergedFrom && mergedFrom.length > 0) entry.mergedFrom = mergedFrom;
    if (mergedFromEn && mergedFromEn.length > 0) entry.mergedFromEn = mergedFromEn;

    return entry;
  });
}

export async function buildSearchIndex(): Promise<RegionSearchEntry[]> {
  if (searchIndexCache) return searchIndexCache;
  if (searchIndexPromise) return searchIndexPromise;

  searchIndexPromise = Promise.all([
    loadSearchIndexMetadata(),
    loadProvince63To34Mapping().catch(() => [] as Province63To34Entry[]),
  ])
    .then(([entries, mapping]) => {
      searchIndexCache = enrichSearchIndexEntries(entries, mapping);
      return searchIndexCache;
    })
    .finally(() => {
      searchIndexPromise = null;
    });

  return searchIndexPromise;
}

export const loadSearchIndex = buildSearchIndex;

export function createRegionSearchFuse(entries: RegionSearchEntry[]): Fuse<RegionSearchEntry> {
  return new Fuse(entries, {
    keys: [
      { name: 'name', weight: 0.35 },
      { name: 'nameEn', weight: 0.35 },
      { name: 'normalizedName', weight: 0.3 },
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

function computeRankScore(
  item: RegionSearchEntry,
  rawScore: number,
  trimmedQuery: string,
  normalizedQuery: string
): number {
  let adjustment = 0;

  if (item.code === trimmedQuery) {
    adjustment -= 0.45;
  } else {
    const strippedNorm = stripNormalizedAdminPrefix(item.normalizedName);
    const normEn = item.nameEn ? normalizeVietnameseText(item.nameEn) : '';
    if (
      item.normalizedName === normalizedQuery ||
      strippedNorm === normalizedQuery ||
      (normEn && normEn === normalizedQuery)
    ) {
      adjustment -= 0.4;
    } else if (item.normalizedAliases.includes(normalizedQuery)) {
      adjustment -= 0.25;
    } else if (
      strippedNorm.startsWith(normalizedQuery) ||
      (normEn && normEn.startsWith(normalizedQuery))
    ) {
      adjustment -= 0.1;
    }
  }

  if (item.level === 'country') {
    adjustment -= 0.12;
  } else if (item.level === 'province') {
    adjustment -= 0.1;
  }

  return rawScore + adjustment;
}

/**
 * Queries Fuse with both raw and Vietnamese-normalized text so accented queries match
 * unaccented aliases (and vice versa), prioritizing exact/strong country & province matches
 * over similarly named wards among 3,321 wards.
 */
export function searchRegions(
  fuse: Fuse<RegionSearchEntry>,
  rawQuery: string,
  limit = 8
): RegionSearchEntry[] {
  const trimmed = rawQuery.trim();
  if (!trimmed) return [];

  const candidateLimit = Math.max(limit * 6, 40);
  const normalized = normalizeVietnameseText(trimmed);
  const rawResults = fuse.search(trimmed, { limit: candidateLimit });
  const normResults =
    normalized && normalized !== trimmed.toLowerCase()
      ? fuse.search(normalized, { limit: candidateLimit })
      : [];

  const bestByCode = new Map<string, { item: RegionSearchEntry; score: number }>();
  for (const res of [...rawResults, ...normResults]) {
    const rawScore = res.score ?? 1;
    const rankScore = computeRankScore(res.item, rawScore, trimmed, normalized);
    const prev = bestByCode.get(res.item.code);
    if (!prev || rankScore < prev.score) {
      bestByCode.set(res.item.code, { item: res.item, score: rankScore });
    }
  }

  return Array.from(bestByCode.values())
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((r) => r.item);
}

/**
 * Resolves the full breadcrumb path and target drill-down tier for any selected region
 * in the 3-tier Country -> Province -> Ward hierarchy.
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
    nameEn: allRegions['VN']?.nameEn ?? 'Vietnam',
    level: 'country',
    center: [106.0, 16.0],
    zoom: 5.5,
  };

  if (region.level === 'country') {
    return { nextLevel: 'province', trail: [vnRoot], zoom: 5.5 };
  }

  if (region.level === 'province') {
    const zoom = getRecommendedZoom('province', true, region.areaKm2);
    return {
      nextLevel: 'ward',
      trail: [
        vnRoot,
        {
          code: region.code,
          name: region.name,
          ...(region.nameEn ? { nameEn: region.nameEn } : {}),
          level: 'province',
          center: region.center,
          zoom,
          ...(region.bbox ? { bbox: region.bbox } : {}),
        },
      ],
      zoom,
    };
  }

  // Ward level: trail is [VN, ParentProvince] so AdminBreadcrumb displays parent hierarchy
  const parentProv = region.parentCode ? allRegions[region.parentCode] : undefined;
  const trail: BreadcrumbItem[] = [vnRoot];
  if (parentProv) {
    trail.push({
      code: parentProv.code,
      name: parentProv.name,
      ...(parentProv.nameEn ? { nameEn: parentProv.nameEn } : {}),
      level: 'province',
      center: parentProv.center,
      zoom: getRecommendedZoom('province', true, parentProv.areaKm2),
      ...(parentProv.bbox ? { bbox: parentProv.bbox } : {}),
    });
  }

  return {
    nextLevel: 'ward',
    trail,
    zoom: getRecommendedZoom('ward', false, region.areaKm2),
  };
}
