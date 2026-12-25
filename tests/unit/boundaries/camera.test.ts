import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_PROVINCE } from '@/config/province';
import {
  DRAWER_WIDTH_DESKTOP_PX,
  bboxToLngLatBounds,
  fitToBbox,
  flyToPoint,
  getCameraPadding,
  isValidBbox,
  resetToProvince,
  type CameraPadding,
  type MapCameraLike,
} from '@/lib/camera';

function createMockMapCamera(pitch = 0, bearing = 0, zoom = 10) {
  const flyCalls: Array<Parameters<MapCameraLike['flyTo']>[0]> = [];
  const easeCalls: Array<Parameters<MapCameraLike['easeTo']>[0]> = [];
  const boundsCalls: Array<{
    bounds: [[number, number], [number, number]];
    options?: Parameters<MapCameraLike['fitBounds']>[1];
  }> = [];

  const map: MapCameraLike = {
    getPitch: () => pitch,
    getBearing: () => bearing,
    getZoom: () => zoom,
    flyTo: (opts) => {
      flyCalls.push(opts);
    },
    easeTo: (opts) => {
      easeCalls.push(opts);
    },
    fitBounds: (bounds, options) => {
      boundsCalls.push({ bounds, options });
    },
  };

  return { map, flyCalls, easeCalls, boundsCalls };
}

describe('camera.ts — WeMap camera helpers', () => {
  it('reserves right padding for desktop DetailDrawer and keeps compact padding on mobile', () => {
    const desktopOpen = getCameraPadding(true, 1440);
    assert.equal(desktopOpen.right, DRAWER_WIDTH_DESKTOP_PX + 32);
    assert.equal(desktopOpen.left, 48);

    const desktopClosed = getCameraPadding(false, 1440);
    assert.equal(desktopClosed.right, 48);

    const mobileOpen = getCameraPadding(true, 768);
    assert.equal(mobileOpen.right, 48);
  });

  it('validates and converts bounding boxes cleanly', () => {
    assert.equal(isValidBbox([106.4, 20.7, 108.1, 21.7]), true);
    assert.equal(isValidBbox([108.1, 20.7, 106.4, 21.7]), false);
    assert.equal(isValidBbox([106.4, Number.NaN, 108.1, 21.7]), false);
    assert.equal(isValidBbox(null), false);

    assert.deepEqual(bboxToLngLatBounds([106.4, 20.7, 108.1, 21.7]), [
      [106.4, 20.7],
      [108.1, 21.7],
    ]);
  });

  it('flyToPoint preserves current pitch/bearing when omitted and forwards drawer padding', () => {
    const { map, flyCalls } = createMockMapCamera(35, 15, 11);
    const padding: CameraPadding = getCameraPadding(true, 1440);

    flyToPoint(map, [107.08, 20.95], 14, { padding });
    assert.equal(flyCalls.length, 1);
    assert.deepEqual(flyCalls[0].center, [107.08, 20.95]);
    assert.equal(flyCalls[0].zoom, 14);
    assert.equal(flyCalls[0].pitch, 35);
    assert.equal(flyCalls[0].bearing, 15);
    assert.deepEqual(flyCalls[0].padding, padding);
    assert.equal(flyCalls[0].essential, true);
  });

  it('fitToBbox skips invalid bboxes and fits valid ones', () => {
    const { map, boundsCalls } = createMockMapCamera();
    fitToBbox(map, [108, 21, 106, 20]);
    assert.equal(boundsCalls.length, 0);

    fitToBbox(map, [106.8, 20.9, 107.2, 21.1], { maxZoom: 13, duration: 500 });
    assert.equal(boundsCalls.length, 1);
    assert.deepEqual(boundsCalls[0].bounds, [
      [106.8, 20.9],
      [107.2, 21.1],
    ]);
    assert.equal(boundsCalls[0].options?.maxZoom, 13);
    assert.equal(boundsCalls[0].options?.duration, 500);
    assert.equal('pitch' in (boundsCalls[0].options ?? {}), false);
    assert.equal('bearing' in (boundsCalls[0].options ?? {}), false);
  });

  it('resetToProvince fits ACTIVE_PROVINCE.bbox with flattened pitch and bearing', () => {
    const { map, boundsCalls } = createMockMapCamera(48, 20, 12);
    resetToProvince(map, { duration: 700 });
    assert.equal(boundsCalls.length, 1);
    assert.deepEqual(boundsCalls[0].bounds, bboxToLngLatBounds(ACTIVE_PROVINCE.bbox));
    assert.equal(boundsCalls[0].options?.pitch, 0);
    assert.equal(boundsCalls[0].options?.bearing, 0);
    assert.equal(boundsCalls[0].options?.duration, 700);
  });
});
