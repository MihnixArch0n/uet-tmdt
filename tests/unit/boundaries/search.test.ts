import { after, before, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearSearchIndexCache,
  resolveWardForCoordinates,
  searchMarketEntities,
} from '@/lib/boundaries';
import { clearMarketDataCache } from '@/lib/marketData';

const DATA_DIR = path.join(process.cwd(), 'public', 'data');
const searchIndexJson = fs.readFileSync(
  path.join(DATA_DIR, 'search_index.json'),
  'utf8',
);
const wardsJson = fs.readFileSync(path.join(DATA_DIR, 'wards.geojson'), 'utf8');

const originalFetch = globalThis.fetch;

describe('boundaries.ts — multi-tier ASCII search & ward resolution', () => {
  before(() => {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/data/search_index.json')) {
        return new Response(searchIndexJson, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (url.endsWith('/data/wards.geojson')) {
        return new Response(wardsJson, {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch;
  });

  beforeEach(() => {
    clearMarketDataCache();
    clearSearchIndexCache();
  });

  after(() => {
    globalThis.fetch = originalFetch;
    clearMarketDataCache();
    clearSearchIndexCache();
  });

  it('ranks Phường Thuận Hoá #1 for "Thuận Hóa" above POIs in the ward', async () => {
    const results = await searchMarketEntities('Thuận Hóa', { limit: 10 });
    assert.ok(results.length > 0, 'Expected results for "Thuận Hóa"');
    assert.equal(results[0].entityType, 'ward');
    assert.match(results[0].name, /Phường Thuận Ho[áa]/i);
  });

  it('finds "Sân bay quốc tế Phú Bài" for "Sân bay Phú Bài"', async () => {
    const results = await searchMarketEntities('Sân bay Phú Bài', { limit: 10 });
    assert.ok(
      results.some((r) => /Sân bay quốc tế Phú Bài/i.test(r.name)),
      `Expected "Sân bay quốc tế Phú Bài" in: ${results.map((r) => r.name).join(', ')}`,
    );
  });

  it('finds "Hoàng Thành" for landmark alias "Đại Nội"', async () => {
    const results = await searchMarketEntities('Đại Nội', { limit: 10 });
    assert.ok(
      results.some((r) => /Hoàng Thành/i.test(r.name)),
      `Expected "Hoàng Thành" in: ${results.map((r) => r.name).join(', ')}`,
    );
  });

  it('finds "Cầu Trường Tiền" for alternate spelling "Cầu Tràng Tiền"', async () => {
    const results = await searchMarketEntities('Cầu Tràng Tiền', { limit: 10 });
    assert.ok(
      results.some((r) => /Cầu Trường Tiền/i.test(r.name)),
      `Expected "Cầu Trường Tiền" in: ${results.map((r) => r.name).join(', ')}`,
    );
  });

  it('finds "Phường Phú Xuân" for accent-insensitive query "phu xuan"', async () => {
    const results = await searchMarketEntities('phu xuan', { limit: 10 });
    assert.ok(results.length > 0, 'Expected results for "phu xuan"');
    assert.equal(results[0].entityType, 'ward');
    assert.match(results[0].name, /Phường Phú Xuân/i);
  });

  it('returns empty results for nonsense/garbage queries', async () => {
    const results = await searchMarketEntities('zxqv9876plmkjh', { limit: 10 });
    assert.deepEqual(results, []);
  });

  it('resolveWardForCoordinates maps Hoàng Thành to Phường Phú Xuân and Hanoi to null', async () => {
    const hueWard = await resolveWardForCoordinates([107.5781, 16.4697]);
    assert.ok(hueWard, 'Expected a ward for Hoàng Thành coordinates');
    assert.match(hueWard.name, /Phường Phú Xuân/i);

    const hanoiWard = await resolveWardForCoordinates([105.8342, 21.0278]);
    assert.equal(hanoiWard, null);
  });
});
