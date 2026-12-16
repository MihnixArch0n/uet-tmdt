import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  POI_CLUSTER_LAYER_ID,
  POI_LOGISTICS_LAYER_ID,
  findClickedSpecialZone,
  isPoiClickTarget,
  type MapLayerQueryDriver,
} from '@/lib/mapInteractions';

function loadHaiPhongWards(): GeoJSON.FeatureCollection {
  const filePath = path.resolve(
    process.cwd(),
    'public/data/boundaries/wards/31.geojson'
  );
  return JSON.parse(fs.readFileSync(filePath, 'utf8')) as GeoJSON.FeatureCollection;
}

describe('Map interaction utilities', () => {
  it('detects POI cluster and icon clicks without failing when POI layers are absent', () => {
    const mapWithoutPois: MapLayerQueryDriver = {
      getLayer: () => undefined,
      queryRenderedFeatures: () => {
        throw new Error('should not query when no POI layers exist');
      },
    };
    assert.equal(isPoiClickTarget(mapWithoutPois, { x: 100, y: 100 }), false);

    let queriedLayers: string[] | undefined;
    const mapWithClusterHit: MapLayerQueryDriver = {
      getLayer: (id) =>
        id === POI_CLUSTER_LAYER_ID || id === POI_LOGISTICS_LAYER_ID ? { id } : undefined,
      queryRenderedFeatures: (_pt, opts) => {
        queriedLayers = opts?.layers;
        return [{ id: 'cluster-13' }];
      },
    };
    assert.equal(isPoiClickTarget(mapWithClusterHit, { x: 250, y: 300 }), true);
    assert.deepEqual(queriedLayers, [POI_CLUSTER_LAYER_ID, POI_LOGISTICS_LAYER_ID]);

    const mapWithNoHit: MapLayerQueryDriver = {
      getLayer: (id) => (id === POI_CLUSTER_LAYER_ID ? { id } : undefined),
      queryRenderedFeatures: () => [],
    };
    assert.equal(isPoiClickTarget(mapWithNoHit, { x: 10, y: 10 }), false);
  });

  it('resolves Đặc khu Bạch Long Vĩ when clicking inside the island in Hải Phòng wards', () => {
    const haiPhongWards = loadHaiPhongWards();

    // Center of Đặc khu Bạch Long Vĩ (11948)
    const islandHit = findClickedSpecialZone([107.73169, 20.13332], haiPhongWards);
    assert.ok(islandHit);
    assert.equal(islandHit.code, '11948');
    assert.equal(islandHit.name, 'Đặc khu Bạch Long Vĩ');
    assert.equal(islandHit.unitType, 'Đặc khu');
    assert.equal(islandHit.parentCode, '31');

    // Slight coastline edge click within padded bbox tolerance
    const edgeHit = findClickedSpecialZone([107.744, 20.1465], haiPhongWards);
    assert.ok(edgeHit);
    assert.equal(edgeHit.code, '11948');
  });

  it('returns null when clicking mainland Hải Phòng', () => {
    const haiPhongWards = loadHaiPhongWards();

    // Central mainland Hải Phòng (Hồng Bàng / Ngô Quyền area)
    const mainlandHit = findClickedSpecialZone([106.68, 20.86], haiPhongWards);
    assert.equal(mainlandHit, null);
  });
});
