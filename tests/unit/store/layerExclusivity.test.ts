import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyExclusiveLayerVisibility,
  EXCLUSIVE_BASE_LAYERS,
  useMapStore,
} from '@/store/useMapStore';
import type { RegionProperties } from '@/types/market';

const HANOI_PROVINCE: RegionProperties = {
  code: '01',
  name: 'Thành phố Hà Nội',
  level: 'province',
  parentCode: 'VN',
  center: [105.8342, 21.0278],
};

const BA_DINH_WARD: RegionProperties = {
  code: '00004',
  name: 'Phường Ba Đình',
  level: 'ward',
  parentCode: '01',
  center: [105.8266, 21.0338],
};

function resetStoreToDefaults(): void {
  useMapStore.setState({
    layers: {
      boundary: true,
      demographics: false,
      ecommerce: false,
      pois: true,
    },
    populationRenderMode: '2d',
    populationMetricMode: 'density',
    isCompareMode: false,
    compareFeedback: null,
    selectedRegion: null,
    selectedDemographics: null,
    selectedEcommerce: null,
    activeAdminLevel: 'province',
    drillParentCode: null,
    breadcrumbTrail: [
      {
        code: 'VN',
        name: 'Việt Nam',
        level: 'country',
        center: [106.0, 16.0],
        zoom: 5.5,
      },
    ],
    viewState: {
      longitude: 106.0,
      latitude: 16.0,
      zoom: 5.5,
      pitch: 0,
      bearing: 0,
    },
  });
}

describe('applyExclusiveLayerVisibility pure helper', () => {
  it('enforces mutual exclusivity among boundary, demographics, and ecommerce while keeping pois independent', () => {
    assert.deepEqual(EXCLUSIVE_BASE_LAYERS, ['boundary', 'demographics', 'ecommerce']);

    const initial = { boundary: true, demographics: false, ecommerce: false, pois: true };

    const withDemo = applyExclusiveLayerVisibility(initial, 'demographics', true);
    assert.deepEqual(withDemo, {
      boundary: false,
      demographics: true,
      ecommerce: false,
      pois: true,
    });

    const withEcom = applyExclusiveLayerVisibility(withDemo, 'ecommerce', true);
    assert.deepEqual(withEcom, {
      boundary: false,
      demographics: false,
      ecommerce: true,
      pois: true,
    });

    const allPolygonsOff = applyExclusiveLayerVisibility(withEcom, 'ecommerce', false);
    assert.deepEqual(allPolygonsOff, {
      boundary: false,
      demographics: false,
      ecommerce: false,
      pois: true,
    });

    const poisOff = applyExclusiveLayerVisibility(withEcom, 'pois', false);
    assert.deepEqual(poisOff, {
      boundary: false,
      demographics: false,
      ecommerce: true,
      pois: false,
    });
  });
});

describe('useMapStore single-active polygon layer transitions', () => {
  beforeEach(() => {
    resetStoreToDefaults();
  });

  it('defaults to boundary + pois enabled and thematic layers disabled', () => {
    const { layers } = useMapStore.getState();
    assert.deepEqual(layers, {
      boundary: true,
      demographics: false,
      ecommerce: false,
      pois: true,
    });
  });

  it('toggles exclusively between polygon layers and allows deselecting all three', () => {
    const store = useMapStore.getState();

    store.toggleLayer('demographics');
    assert.deepEqual(useMapStore.getState().layers, {
      boundary: false,
      demographics: true,
      ecommerce: false,
      pois: true,
    });

    store.toggleLayer('ecommerce');
    assert.deepEqual(useMapStore.getState().layers, {
      boundary: false,
      demographics: false,
      ecommerce: true,
      pois: true,
    });

    // Clicking active polygon layer turns it off (0 polygon layers active)
    store.toggleLayer('ecommerce');
    assert.deepEqual(useMapStore.getState().layers, {
      boundary: false,
      demographics: false,
      ecommerce: false,
      pois: true,
    });

    // POIs toggle independently without activating any polygon layer
    store.toggleLayer('pois');
    assert.deepEqual(useMapStore.getState().layers, {
      boundary: false,
      demographics: false,
      ecommerce: false,
      pois: false,
    });
  });

  it('resets populationRenderMode to 2d when leaving demographics', () => {
    const store = useMapStore.getState();

    store.setLayer('demographics', true);
    store.setPopulationRenderMode('3d');
    assert.equal(useMapStore.getState().populationRenderMode, '3d');

    store.setLayer('ecommerce', true);
    assert.equal(useMapStore.getState().populationRenderMode, '2d');
    assert.equal(useMapStore.getState().layers.demographics, false);
    assert.equal(useMapStore.getState().layers.ecommerce, true);

    // Also resets when toggling demographics off directly
    store.setLayer('demographics', true);
    store.setPopulationRenderMode('3d');
    store.toggleLayer('demographics');
    assert.equal(useMapStore.getState().populationRenderMode, '2d');
    assert.equal(useMapStore.getState().layers.demographics, false);
  });

  it('steps back from ward to province when switching to demographics or ecommerce and clears ward selection', () => {
    const store = useMapStore.getState();

    // Drill down to ward under boundary layer
    store.drillDownTo(HANOI_PROVINCE, 'ward', 9.2);
    store.setSelectedRegion(BA_DINH_WARD, null, null);
    assert.equal(useMapStore.getState().activeAdminLevel, 'ward');
    assert.equal(useMapStore.getState().drillParentCode, '01');
    assert.equal(useMapStore.getState().selectedRegion?.code, '00004');

    // Switch to ecommerce -> returns to province view and clears ward selectedRegion
    store.setLayer('ecommerce', true);
    let next = useMapStore.getState();
    assert.equal(next.activeAdminLevel, 'province');
    assert.equal(next.drillParentCode, null);
    assert.equal(next.breadcrumbTrail.length, 1);
    assert.equal(next.selectedRegion, null);

    // If a province is selected while drilled into its wards, switching to demographics preserves province selection
    store.setLayer('boundary', true);
    store.drillDownTo(HANOI_PROVINCE, 'ward', 9.2);
    store.setSelectedRegion(HANOI_PROVINCE, null, null);
    store.setLayer('demographics', true);

    next = useMapStore.getState();
    assert.equal(next.activeAdminLevel, 'province');
    assert.equal(next.drillParentCode, null);
    assert.equal(next.selectedRegion?.code, '01');
  });

  it('activates ecommerce exclusively when entering Compare Mode', () => {
    const store = useMapStore.getState();
    store.setLayer('demographics', true);
    store.setPopulationRenderMode('3d');

    store.setCompareMode(true);
    const next = useMapStore.getState();
    assert.equal(next.isCompareMode, true);
    assert.equal(next.populationRenderMode, '2d');
    assert.deepEqual(next.layers, {
      boundary: false,
      demographics: false,
      ecommerce: true,
      pois: true,
    });
  });
});
