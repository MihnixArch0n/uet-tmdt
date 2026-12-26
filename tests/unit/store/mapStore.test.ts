import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PROVINCE } from '@/config/province';
import { useMapStore } from '@/store/useMapStore';
import {
  DEFAULT_LAYER_VISIBILITY,
  DEFAULT_MARKET_FILTERS,
  type LayerKey,
  type SelectedEntity,
} from '@/types/market';

const ALL_LAYERS: LayerKey[] = [
  'provinceBoundary',
  'wardBoundaries',
  'roads',
  'pois',
  'wardPopulation',
  'companies',
];

function resetStore() {
  useMapStore.setState({
    theme: 'light',
    language: 'vi',
    layers: { ...DEFAULT_LAYER_VISIBILITY },
    populationRenderMode: '2d',
    populationMetricMode: 'density',
    layerCounts: {},
    selectedEntity: null,
    filters: { ...DEFAULT_MARKET_FILTERS },
    cameraCommand: null,
    isSiteSelectionActive: false,
    siteRadiusKm: 3,
    siteAnalysisResult: null,
    isAiModalOpen: false,
    activeNavbarPopover: 'none',
  });
}

describe('useMapStore — 6-layer independent visibility & state', () => {
  beforeEach(resetStore);

  it('defaults to wardPopulation OFF and the other 5 layers ON', () => {
    const { layers } = useMapStore.getState();
    assert.equal(layers.provinceBoundary, true);
    assert.equal(layers.wardBoundaries, true);
    assert.equal(layers.roads, true);
    assert.equal(layers.pois, true);
    assert.equal(layers.wardPopulation, false);
    assert.equal(layers.companies, true);
  });

  it('toggles all 6 layers independently without affecting other layers', () => {
    for (const key of ALL_LAYERS) {
      const before = { ...useMapStore.getState().layers };
      useMapStore.getState().toggleLayer(key);
      const after = useMapStore.getState().layers;
      assert.equal(after[key], !before[key]);
      for (const other of ALL_LAYERS) {
        if (other !== key) {
          assert.equal(after[other], before[other], `Toggling ${key} mutated ${other}`);
        }
      }
    }

    useMapStore.getState().setLayer('wardPopulation', true);
    assert.equal(useMapStore.getState().layers.wardPopulation, true);
    useMapStore.getState().setLayer('roads', false);
    assert.equal(useMapStore.getState().layers.roads, false);
  });

  it('updates populationRenderMode and populationMetricMode independently', () => {
    useMapStore.getState().setPopulationRenderMode('3d');
    useMapStore.getState().setPopulationMetricMode('population');
    assert.equal(useMapStore.getState().populationRenderMode, '3d');
    assert.equal(useMapStore.getState().populationMetricMode, 'population');
  });

  it('merges partial filters and resets back to DEFAULT_MARKET_FILTERS', () => {
    useMapStore.getState().setFilters({
      wardCode: '06673',
      poiCategories: ['logistics', 'retail'],
      minDensity: 1500,
      dataSourceFilter: 'official',
    });

    const filtered = useMapStore.getState().filters;
    assert.equal(filtered.wardCode, '06673');
    assert.deepEqual(filtered.poiCategories, ['logistics', 'retail']);
    assert.equal(filtered.minDensity, 1500);
    assert.equal(filtered.dataSourceFilter, 'official');
    assert.deepEqual(filtered.companyIndustries, []);

    useMapStore.getState().resetFilters();
    assert.deepEqual(useMapStore.getState().filters, DEFAULT_MARKET_FILTERS);
  });

  it('supports all 5 SelectedEntity variants and clears cleanly', () => {
    const variants: SelectedEntity[] = [
      { type: 'province', code: '22', name: 'Thành phố Quảng Ninh' },
      { type: 'ward', code: '06673', name: 'Phường Hạ Long', unitType: 'Phường', areaKm2: 12.3 },
      {
        type: 'company',
        id: 'c1',
        name: 'Công ty ABC',
        coordinates: [107.08, 20.95],
        properties: {
          id: 'c1',
          name: 'Công ty ABC',
          taxCode: '5701234567',
          industry: 'tech_services',
          employeeBand: 'medium',
          revenueBand: '50-100 tỷ',
          foundedYear: 2018,
          address: 'Hạ Long',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          provinceCode: '22',
          status: 'active',
          dataSource: 'mock',
        },
      },
      {
        type: 'poi',
        id: 'p1',
        name: 'Bưu cục ViettelPost',
        coordinates: [107.09, 20.96],
        properties: {
          id: 'p1',
          name: 'Bưu cục ViettelPost',
          category: 'logistics',
          subCategory: 'post_office',
          address: 'Hạ Long',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          regionCode: '22',
          dataSource: 'official',
        },
      },
      {
        type: 'road',
        id: 'r1',
        name: 'Đường Trần Quốc Nghiễn',
        center: [107.1, 20.95],
        properties: {
          id: 'r1',
          name: 'Đường Trần Quốc Nghiễn',
          roadClass: 'arterial',
          wardCode: '06673',
          wardName: 'Phường Hạ Long',
          lengthKm: 3.2,
          lanes: 4,
          surface: 'asphalt',
          dataSource: 'mock',
        },
      },
    ];

    for (const entity of variants) {
      useMapStore.getState().setSelectedEntity(entity);
      assert.deepEqual(useMapStore.getState().selectedEntity, entity);
    }

    useMapStore.getState().clearSelectedEntity();
    assert.equal(useMapStore.getState().selectedEntity, null);
  });

  it('queues monotonic camera commands for flyTo, fitBounds, and resetProvinceView', () => {
    useMapStore.getState().flyTo([107.1, 20.95], 14, { pitch: 30 });
    const cmd1 = useMapStore.getState().cameraCommand;
    assert.ok(cmd1);
    assert.equal(cmd1.type, 'flyTo');
    assert.deepEqual(cmd1.center, [107.1, 20.95]);
    assert.equal(cmd1.zoom, 14);
    assert.equal(cmd1.pitch, 30);

    useMapStore.getState().fitBounds([107.0, 20.9, 107.2, 21.0]);
    const cmd2 = useMapStore.getState().cameraCommand;
    assert.ok(cmd2 && cmd2.id > cmd1.id);
    assert.equal(cmd2.type, 'fitBounds');
    assert.deepEqual(cmd2.bbox, [107.0, 20.9, 107.2, 21.0]);

    useMapStore.getState().resetProvinceView();
    const cmd3 = useMapStore.getState().cameraCommand;
    assert.ok(cmd3 && cmd3.id > cmd2.id);
    assert.equal(cmd3.type, 'resetProvince');
    assert.deepEqual(cmd3.bbox, ACTIVE_PROVINCE.bbox);
    assert.equal(cmd3.pitch, 0);

    useMapStore.getState().clearCameraCommand();
    assert.equal(useMapStore.getState().cameraCommand, null);
  });

  it('updates layerCounts without unnecessary object churn when unchanged', () => {
    useMapStore.getState().setLayerCount('companies', 300);
    const ref1 = useMapStore.getState().layerCounts;
    assert.equal(ref1.companies, 300);
    useMapStore.getState().setLayerCount('companies', 300);
    assert.equal(useMapStore.getState().layerCounts, ref1);
    useMapStore.getState().setLayerCount('pois', 220);
    assert.equal(useMapStore.getState().layerCounts.pois, 220);
  });

  it('tracks mutually exclusive activeNavbarPopover state', () => {
    assert.equal(useMapStore.getState().activeNavbarPopover, 'none');
    useMapStore.getState().setActiveNavbarPopover('filter');
    assert.equal(useMapStore.getState().activeNavbarPopover, 'filter');
    useMapStore.getState().setActiveNavbarPopover('site');
    assert.equal(useMapStore.getState().activeNavbarPopover, 'site');
    useMapStore.getState().setActiveNavbarPopover('none');
    assert.equal(useMapStore.getState().activeNavbarPopover, 'none');
  });
});
