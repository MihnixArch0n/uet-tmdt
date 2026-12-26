import { beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { useMapStore } from '@/store/useMapStore';
import type { SelectedEntity } from '@/types/market';

const SAMPLE_ENTITY: SelectedEntity = {
  type: 'ward',
  code: '19750',
  name: 'Phường Phú Xuân',
  unitType: 'Phường',
  areaKm2: 10.2,
};

function resetDockState() {
  useMapStore.setState({
    selectedEntity: null,
    activeRightPanel: 'none',
    activeNavbarPopover: 'none',
    isMobileSearchOpen: false,
    isLayerControlCollapsed: false,
    isMapLegendCollapsed: false,
  });
}

describe('useMapStore — RightWorkspaceDock mutual exclusion & overlay toggles', () => {
  beforeEach(resetDockState);

  it('setSelectedEntity opens detail panel, clears navbar popover, and closes mobile search', () => {
    useMapStore.setState({
      activeNavbarPopover: 'filter',
      activeRightPanel: 'filter',
      isMobileSearchOpen: true,
    });

    useMapStore.getState().setSelectedEntity(SAMPLE_ENTITY);
    const s = useMapStore.getState();
    assert.deepEqual(s.selectedEntity, SAMPLE_ENTITY);
    assert.equal(s.activeRightPanel, 'detail');
    assert.equal(s.activeNavbarPopover, 'none');
    assert.equal(s.isMobileSearchOpen, false);
  });

  it('setActiveRightPanel("filter") sets navbar popover to "filter" and replaces "detail"', () => {
    useMapStore.getState().setSelectedEntity(SAMPLE_ENTITY);
    useMapStore.getState().setActiveRightPanel('filter');
    const s = useMapStore.getState();
    assert.equal(s.activeRightPanel, 'filter');
    assert.equal(s.activeNavbarPopover, 'filter');
  });

  it('setActiveRightPanel("site") sets navbar popover to "site" and replaces "filter"', () => {
    useMapStore.getState().setActiveRightPanel('filter');
    useMapStore.getState().setActiveRightPanel('site');
    const s = useMapStore.getState();
    assert.equal(s.activeRightPanel, 'site');
    assert.equal(s.activeNavbarPopover, 'site');
  });

  it('setActiveNavbarPopover("none") closes filter/site but preserves detail', () => {
    useMapStore.getState().setActiveRightPanel('site');
    useMapStore.getState().setActiveNavbarPopover('none');
    assert.equal(useMapStore.getState().activeRightPanel, 'none');
    assert.equal(useMapStore.getState().activeNavbarPopover, 'none');

    useMapStore.getState().setActiveRightPanel('filter');
    useMapStore.getState().setActiveNavbarPopover('none');
    assert.equal(useMapStore.getState().activeRightPanel, 'none');
    assert.equal(useMapStore.getState().activeNavbarPopover, 'none');

    useMapStore.getState().setSelectedEntity(SAMPLE_ENTITY);
    useMapStore.getState().setActiveNavbarPopover('none');
    assert.equal(useMapStore.getState().activeRightPanel, 'detail');
  });

  it('clearSelectedEntity closes detail panel but leaves filter/site active', () => {
    useMapStore.getState().setSelectedEntity(SAMPLE_ENTITY);
    useMapStore.getState().clearSelectedEntity();
    assert.equal(useMapStore.getState().selectedEntity, null);
    assert.equal(useMapStore.getState().activeRightPanel, 'none');

    useMapStore.getState().setSelectedEntity(SAMPLE_ENTITY);
    useMapStore.getState().setActiveRightPanel('filter');
    useMapStore.getState().clearSelectedEntity();
    assert.equal(useMapStore.getState().selectedEntity, null);
    assert.equal(useMapStore.getState().activeRightPanel, 'filter');
    assert.equal(useMapStore.getState().activeNavbarPopover, 'filter');
  });

  it('setMobileSearchOpen(true) closes activeRightPanel and activeNavbarPopover', () => {
    useMapStore.getState().setActiveRightPanel('site');
    useMapStore.getState().setMobileSearchOpen(true);
    const s = useMapStore.getState();
    assert.equal(s.isMobileSearchOpen, true);
    assert.equal(s.activeRightPanel, 'none');
    assert.equal(s.activeNavbarPopover, 'none');
  });

  it('toggles isLayerControlCollapsed and isMapLegendCollapsed cleanly', () => {
    assert.equal(useMapStore.getState().isLayerControlCollapsed, false);
    assert.equal(useMapStore.getState().isMapLegendCollapsed, false);

    useMapStore.getState().setLayerControlCollapsed(true);
    assert.equal(useMapStore.getState().isLayerControlCollapsed, true);
    assert.equal(useMapStore.getState().isMapLegendCollapsed, false);

    useMapStore.getState().setMapLegendCollapsed(true);
    assert.equal(useMapStore.getState().isMapLegendCollapsed, true);

    useMapStore.getState().setLayerControlCollapsed(false);
    useMapStore.getState().setMapLegendCollapsed(false);
    assert.equal(useMapStore.getState().isLayerControlCollapsed, false);
    assert.equal(useMapStore.getState().isMapLegendCollapsed, false);
  });
});
