import Fuse, { type IFuseOptions } from 'fuse.js';
import type { MarketSearchEntry, SearchEntityType } from '@/types/boundaries';
import type { WardBoundaryCollection, WardBoundaryFeature } from '@/types/market';
import { loadSearchIndex, loadWardBoundaries, normalizeQuery } from './marketData';

const FUSE_OPTIONS: IFuseOptions<MarketSearchEntry> = {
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

let fusePromise: Promise<Fuse<MarketSearchEntry>> | null = null;

export function clearSearchIndexCache(): void {
  fusePromise = null;
}

export async function getSearchFuse(): Promise<Fuse<MarketSearchEntry>> {
  if (!fusePromise) {
    fusePromise = loadSearchIndex().then((entries) => new Fuse(entries, FUSE_OPTIONS));
  }
  return fusePromise;
}

export async function searchMarketEntities(
  query: string,
  options?: { limit?: number; entityTypes?: SearchEntityType[] },
): Promise<MarketSearchEntry[]> {
  const limit = options?.limit ?? 12;
  const trimmed = query.trim();

  if (!trimmed) {
    const entries = await loadSearchIndex();
    const allowed = options?.entityTypes ? new Set(options.entityTypes) : null;
    return entries
      .filter((e) => (e.entityType === 'province' || e.entityType === 'ward') && (!allowed || allowed.has(e.entityType)))
      .slice(0, limit);
  }

  const fuse = await getSearchFuse();
  const normalized = normalizeQuery(trimmed);
  const rawResults = fuse.search(normalized || trimmed);
  const allowed = options?.entityTypes ? new Set(options.entityTypes) : null;

  const filtered = rawResults
    .map((r) => r.item)
    .filter((item) => !allowed || allowed.has(item.entityType));

  return filtered.slice(0, limit);
}

export async function findWardByCode(code: string): Promise<WardBoundaryFeature | null> {
  const wards: WardBoundaryCollection = await loadWardBoundaries();
  return wards.features.find((w) => w.properties.code === code) ?? null;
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
