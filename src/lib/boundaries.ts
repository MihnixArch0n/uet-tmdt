import { booleanPointInPolygon, point } from '@turf/turf';
import Fuse, { type IFuseOptions } from 'fuse.js';
import type { MarketSearchEntry, SearchEntityType } from '@/types/boundaries';
import type {
  ProvinceBoundaryCollection,
  WardBoundaryCollection,
  WardBoundaryFeature,
} from '@/types/market';
import {
  loadProvinceBoundary,
  loadSearchIndex,
  loadWardBoundaries,
  normalizeQuery,
} from './marketData';

const ENTITY_PRIORITY: Record<SearchEntityType, number> = {
  province: 0,
  ward: 1,
  poi: 2,
  company: 3,
  road: 4,
};

const ADMIN_PREFIXES = [
  'thanh pho ',
  'dac khu ',
  'phuong ',
  'tinh ',
  'xa ',
];

const FUSE_LEGACY_OPTIONS: IFuseOptions<MarketSearchEntry> = {
  includeScore: true,
  threshold: 0.35,
  ignoreLocation: true,
  minMatchCharLength: 1,
  keys: [
    { name: 'name', weight: 0.55 },
    { name: 'normalizedName', weight: 0.35 },
    { name: 'subtitle', weight: 0.1 },
  ],
};

interface IndexedSearchEntry {
  entry: MarketSearchEntry;
  key: string;
  nameAscii: string;
  bareNameAscii: string;
  nameEnAscii: string;
  subtitleAscii: string;
  aliasAscii: string;
  nameCombinedAscii: string;
  combinedAscii: string;
  priority: number;
}

const FUSE_FALLBACK_OPTIONS: IFuseOptions<IndexedSearchEntry> = {
  includeScore: true,
  threshold: 0.28,
  ignoreLocation: true,
  minMatchCharLength: 2,
  keys: [{ name: 'nameAscii', weight: 1 }],
};

interface SearchIndexCache {
  entries: MarketSearchEntry[];
  indexed: IndexedSearchEntry[];
  fallbackFuse: Fuse<IndexedSearchEntry>;
  legacyFuse: Fuse<MarketSearchEntry>;
}

const CATEGORY_SYNONYMS: Array<{ triggers: string[]; alias: string }> = [
  {
    triggers: ['cafe', 'coffee', 'ca phe', 'coffee shop', 'tra sua'],
    alias: 'cafe coffee ca phe',
  },
  {
    triggers: ['hospital', 'clinic', 'benh vien', 'phong kham'],
    alias: 'hospital clinic benh vien phong kham',
  },
  {
    triggers: ['pharmacy', 'nha thuoc', 'hieu thuoc'],
    alias: 'pharmacy nha thuoc',
  },
  {
    triggers: ['hotel', 'resort', 'guest house', 'guesthouse', 'hostel', 'homestay', 'khach san', 'luu tru'],
    alias: 'hotel resort guest house khach san luu tru',
  },
  {
    triggers: ['supermarket', 'convenience', 'mall', 'sieu thi', 'mua sam', 'cua hang tien loi'],
    alias: 'supermarket convenience mall sieu thi mua sam',
  },
  {
    triggers: ['school', 'university', 'college', 'kindergarten', 'truong hoc', 'dai hoc', 'tieu hoc', 'thcs', 'thpt'],
    alias: 'school university college truong hoc dai hoc',
  },
  {
    triggers: ['restaurant', 'fast food', 'food court', 'nha hang', 'an uong', 'quan an'],
    alias: 'restaurant fast food nha hang an uong',
  },
  {
    triggers: ['post office', 'logistics', 'warehouse', 'courier', 'buu cuc', 'kho van', 'giao hang', 'van tai'],
    alias: 'post office logistics warehouse courier buu cuc kho van',
  },
  {
    triggers: ['bank', 'atm', 'ngan hang'],
    alias: 'bank atm ngan hang',
  },
];

function stripAdminPrefix(nameAscii: string): string {
  for (const prefix of ADMIN_PREFIXES) {
    if (nameAscii.startsWith(prefix)) {
      return nameAscii.slice(prefix.length).trim();
    }
  }
  return nameAscii;
}

function containsWholePhrase(haystack: string, phrase: string): boolean {
  if (!haystack || !phrase) return false;
  const paddedHaystack = ` ${haystack.replace(/[^a-z0-9]+/g, ' ')} `;
  return paddedHaystack.includes(` ${phrase} `);
}

function buildAliases(
  entry: MarketSearchEntry,
  nameAscii: string,
  subtitleAscii: string,
): string {
  const aliases = new Set<string>();
  const normalizedSubtitle = subtitleAscii.replace(/_/g, ' ');
  const combined = `${nameAscii} ${normalizedSubtitle}`;

  // Curated Hue landmark aliases (scoped to POIs/roads to avoid false company hits)
  if (entry.entityType === 'poi' || entry.entityType === 'road') {
    if (
      entry.entityType === 'poi' &&
      (containsWholePhrase(nameAscii, 'hoang thanh') ||
        containsWholePhrase(nameAscii, 'kinh thanh'))
    ) {
      aliases.add('dai noi co do imperial city citadel hue');
    }
    if (containsWholePhrase(nameAscii, 'dai noi')) {
      aliases.add('hoang thanh kinh thanh imperial city citadel');
    }
    if (
      nameAscii.includes('phu bai') &&
      (nameAscii.includes('san bay') || nameAscii.includes('cang hang khong'))
    ) {
      aliases.add('airport san bay quoc te phu bai international airport');
    }
    if (containsWholePhrase(nameAscii, 'cho dong ba')) {
      aliases.add('dong ba market');
    }
    if (
      containsWholePhrase(nameAscii, 'cau truong tien') ||
      containsWholePhrase(nameAscii, 'cau trang tien')
    ) {
      aliases.add('trang tien bridge truong tien bridge');
    }
    if (containsWholePhrase(nameAscii, 'chua thien mu')) {
      aliases.add('thien mu pagoda');
    }
    if (containsWholePhrase(nameAscii, 'song huong')) {
      aliases.add('perfume river huong river');
    }
    if (containsWholePhrase(nameAscii, 'ga hue')) {
      aliases.add('hue railway station train station');
    }
  }

  // Bidirectional VI/EN category synonyms
  if (entry.entityType === 'poi' || entry.entityType === 'company') {
    for (const group of CATEGORY_SYNONYMS) {
      if (group.triggers.some((t) => containsWholePhrase(combined, t))) {
        aliases.add(group.alias);
      }
    }
  }

  return Array.from(aliases).join(' ');
}

function buildIndexedEntries(entries: MarketSearchEntry[]): IndexedSearchEntry[] {
  return entries.map((entry) => {
    const nameAscii = normalizeQuery(entry.name);
    const bareNameAscii = stripAdminPrefix(nameAscii);
    const nameEnAscii = entry.nameEn ? normalizeQuery(entry.nameEn) : '';
    const subtitleAscii = entry.subtitle ? normalizeQuery(entry.subtitle) : '';
    const aliasAscii = buildAliases(entry, nameAscii, subtitleAscii);
    const nameCombinedAscii = `${nameAscii} ${nameEnAscii}`.trim();
    const combinedAscii = `${nameCombinedAscii} ${subtitleAscii} ${aliasAscii}`.trim();

    return {
      entry,
      key: `${entry.entityType}-${entry.code}`,
      nameAscii,
      bareNameAscii,
      nameEnAscii,
      subtitleAscii,
      aliasAscii,
      nameCombinedAscii,
      combinedAscii,
      priority: ENTITY_PRIORITY[entry.entityType] ?? 9,
    };
  });
}

let cachePromise: Promise<SearchIndexCache> | null = null;

export function clearSearchIndexCache(): void {
  cachePromise = null;
}

async function getSearchIndexCache(): Promise<SearchIndexCache> {
  if (!cachePromise) {
    cachePromise = loadSearchIndex()
      .then((entries) => {
        const indexed = buildIndexedEntries(entries);
        return {
          entries,
          indexed,
          fallbackFuse: new Fuse(indexed, FUSE_FALLBACK_OPTIONS),
          legacyFuse: new Fuse(entries, FUSE_LEGACY_OPTIONS),
        };
      })
      .catch((err) => {
        cachePromise = null;
        throw err;
      });
  }
  return cachePromise;
}

export async function getSearchFuse(): Promise<Fuse<MarketSearchEntry>> {
  const cache = await getSearchIndexCache();
  return cache.legacyFuse;
}

function allTokensMatch(tokens: string[], target: string): boolean {
  if (!target || tokens.length === 0) return false;
  return tokens.every((token) => target.includes(token));
}

export async function searchMarketEntities(
  query: string,
  options?: { limit?: number; entityTypes?: SearchEntityType[] },
): Promise<MarketSearchEntry[]> {
  const limit = options?.limit ?? 12;
  const trimmed = query.trim();
  const allowed = options?.entityTypes ? new Set(options.entityTypes) : null;

  if (!trimmed) {
    const { entries } = await getSearchIndexCache();
    return entries
      .filter(
        (e) =>
          (e.entityType === 'province' || e.entityType === 'ward') &&
          (!allowed || allowed.has(e.entityType)),
      )
      .slice(0, limit);
  }

  const normalized = normalizeQuery(trimmed);
  if (!normalized) return [];

  const tokens = normalized.split(' ').filter(Boolean);
  const { indexed, fallbackFuse } = await getSearchIndexCache();

  const scored = new Map<string, { item: IndexedSearchEntry; score: number }>();

  const record = (item: IndexedSearchEntry, score: number) => {
    const existing = scored.get(item.key);
    if (!existing || score < existing.score) {
      scored.set(item.key, { item, score });
    }
  };

  for (const item of indexed) {
    if (allowed && !allowed.has(item.entry.entityType)) continue;
    const isAdminUnit =
      item.entry.entityType === 'province' || item.entry.entityType === 'ward';

    // Tier 0: Exact match on name, nameEn, or bare admin unit name
    if (
      item.nameAscii === normalized ||
      (item.nameEnAscii && item.nameEnAscii === normalized) ||
      (isAdminUnit && item.bareNameAscii === normalized)
    ) {
      record(item, item.priority);
      continue;
    }

    // Tier 1: Prefix match on name, bareName, or nameEn
    if (
      item.nameAscii.startsWith(normalized) ||
      item.bareNameAscii.startsWith(normalized) ||
      (item.nameEnAscii && item.nameEnAscii.startsWith(normalized))
    ) {
      record(item, 10 + item.priority);
      continue;
    }

    // Tier 2: All query tokens present inside name or nameEn
    if (
      allTokensMatch(tokens, item.nameAscii) ||
      (item.nameEnAscii && allTokensMatch(tokens, item.nameEnAscii)) ||
      allTokensMatch(tokens, item.nameCombinedAscii)
    ) {
      record(item, 20 + item.priority);
      continue;
    }

    // Tier 3: All query tokens matched across name + nameEn + subtitle + aliases
    if (allTokensMatch(tokens, item.combinedAscii)) {
      record(item, 30 + item.priority);
    }
  }

  // Tier 4: Tight Fuse.js fallback on nameAscii ONLY (prevents noisy false positives)
  if (scored.size < limit && normalized.length >= 2) {
    const fuzzyHits = fallbackFuse.search(normalized);
    for (const hit of fuzzyHits) {
      const fuseScore = hit.score ?? 1;
      if (fuseScore > 0.3) continue;
      if (allowed && !allowed.has(hit.item.entry.entityType)) continue;
      if (scored.has(hit.item.key)) continue;
      record(hit.item, 40 + fuseScore * 5 + hit.item.priority * 0.5);
    }
  }

  return Array.from(scored.values())
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      if (a.item.nameAscii.length !== b.item.nameAscii.length) {
        return a.item.nameAscii.length - b.item.nameAscii.length;
      }
      return a.item.priority - b.item.priority;
    })
    .slice(0, limit)
    .map((entry) => entry.item.entry);
}

export async function findWardByCode(code: string): Promise<WardBoundaryFeature | null> {
  const wards: WardBoundaryCollection = await loadWardBoundaries();
  return wards.features.find((w) => w.properties.code === code) ?? null;
}

export async function resolveWardForCoordinates(
  coords: [number, number],
): Promise<{ code: string; name: string } | null> {
  if (
    !Array.isArray(coords) ||
    coords.length < 2 ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return null;
  }

  try {
    const wards: WardBoundaryCollection = await loadWardBoundaries();
    const target = point([coords[0], coords[1]]);
    for (const feature of wards.features) {
      if (booleanPointInPolygon(target, feature as Parameters<typeof booleanPointInPolygon>[1])) {
        return {
          code: feature.properties.code,
          name: feature.properties.name,
        };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function isPointInProvincePolygon(
  coords: [number, number],
): Promise<boolean | null> {
  if (
    !Array.isArray(coords) ||
    coords.length < 2 ||
    !Number.isFinite(coords[0]) ||
    !Number.isFinite(coords[1])
  ) {
    return false;
  }

  try {
    const province: ProvinceBoundaryCollection = await loadProvinceBoundary();
    if (!province?.features || province.features.length === 0) {
      return null;
    }
    const target = point([coords[0], coords[1]]);
    for (const feature of province.features) {
      if (
        booleanPointInPolygon(
          target,
          feature as Parameters<typeof booleanPointInPolygon>[1],
        )
      ) {
        return true;
      }
    }
    return false;
  } catch {
    return null;
  }
}

export async function listWardsSorted(): Promise<Array<{ code: string; name: string; unitType: string }>> {
  const wards = await loadWardBoundaries();
  return wards.features
    .map((w) => ({
      code: w.properties.code,
      name: w.properties.name,
      unitType: w.properties.unitType,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
}
