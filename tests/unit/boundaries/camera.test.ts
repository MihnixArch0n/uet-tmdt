import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DRAWER_WIDTH_DESKTOP_PX,
  ISLAND_SPECIAL_ZONE_MAX_ZOOM,
  MAX_ZOOM_BY_LEVEL,
  ZERO_PADDING,
  estimateZoomFromArea,
  executeRegionCamera,
  getCameraPadding,
  getMaxZoomForRegion,
  type CameraPadding,
  type MapCameraDriver,
} from '@/lib/camera';

function createMockMapDriver(
  currentZoom: number,
  cameraForBoundsResult?: { center: [number, number]; zoom: number }
) {
  const flyCalls: Array<{
    center: [number, number];
    zoom: number;
    padding?: CameraPadding;
    pitch?: number;
    bearing?: number;
  }> = [];
  const easeCalls: Array<{
    center: [number, number];
    zoom: number;
    padding?: CameraPadding;
    pitch?: number;
    bearing?: number;
  }> = [];
  const boundsCalls: Array<{
    bounds: [[number, number], [number, number]];
    options?: { padding?: CameraPadding; maxZoom?: number };
  }> = [];

  const driver: MapCameraDriver = {
    getZoom: () => currentZoom,
    cameraForBounds: (bounds, options) => {
      boundsCalls.push({ bounds, options });
      return cameraForBoundsResult;
    },
    flyTo: (opts) => {
      flyCalls.push({
        center: opts.center,
        zoom: opts.zoom,
        padding: opts.padding,
        ...(opts.pitch !== undefined ? { pitch: opts.pitch } : {}),
        ...(opts.bearing !== undefined ? { bearing: opts.bearing } : {}),
      });
    },
    easeTo: (opts) => {
      easeCalls.push({
        center: opts.center,
        zoom: opts.zoom,
        padding: opts.padding,
        ...(opts.pitch !== undefined ? { pitch: opts.pitch } : {}),
        ...(opts.bearing !== undefined ? { bearing: opts.bearing } : {}),
      });
    },
  };

  return { driver, flyCalls, easeCalls, boundsCalls };
}

describe('Camera framing utilities', () => {
  it('reserves left padding for the desktop DetailDrawer and falls back on mobile', () => {
    const desktopWithDrawer = getCameraPadding(true, 1440);
    assert.equal(desktopWithDrawer.left, DRAWER_WIDTH_DESKTOP_PX + 48);

    const desktopWithoutDrawer = getCameraPadding(false, 1440);
    assert.equal(desktopWithoutDrawer.left, 48);

    const mobileWithDrawer = getCameraPadding(true, 768);
    assert.equal(mobileWithDrawer.left, 48);
  });

  it('estimates area-aware zoom levels strictly capped at per-tier maxZoom', () => {
    const largeProvince = estimateZoomFromArea('province', 20000);
    const mediumProvince = estimateZoomFromArea('province', 3360);
    const smallProvince = estimateZoomFromArea('province', 800);

    assert.ok(largeProvince < mediumProvince);
    assert.ok(mediumProvince <= smallProvince);
    assert.ok(smallProvince <= MAX_ZOOM_BY_LEVEL.province);

    const largeCommune = estimateZoomFromArea('ward', 250);
    const smallUrbanWard = estimateZoomFromArea('ward', 2.5);

    assert.ok(largeCommune < smallUrbanWard);
    assert.equal(smallUrbanWard, MAX_ZOOM_BY_LEVEL.ward);
  });

  it('fits province bbox using cameraForBounds capped at maxZoom 8.5 without double padding', () => {
    const padding = getCameraPadding(true, 1440);
    const { driver, flyCalls, easeCalls, boundsCalls } = createMockMapDriver(5.5, {
      center: [105.5, 21.0],
      zoom: 8.1,
    });

    const res = executeRegionCamera(
      driver,
      {
        level: 'province',
        center: [105.7, 21.0],
        bbox: [105.28, 20.56, 106.02, 21.38],
        preserveCloserZoom: false,
      },
      padding
    );

    assert.equal(boundsCalls.length, 1);
    assert.equal(boundsCalls[0]?.options?.maxZoom, 8.5);
    assert.deepEqual(boundsCalls[0]?.options?.padding, padding);
    assert.equal(easeCalls.length, 0);
    assert.equal(flyCalls.length, 1);
    assert.equal(flyCalls[0]?.zoom, 8.1);
    assert.deepEqual(flyCalls[0]?.padding, ZERO_PADDING);
    assert.equal(res.mode, 'fly');
  });

  it('pans gently without zooming out when clicking a ward while already zoomed closer', () => {
    const padding = getCameraPadding(true, 1440);
    const { driver, flyCalls, easeCalls } = createMockMapDriver(13.4, {
      center: [105.84, 21.04],
      zoom: 11.5,
    });

    const res = executeRegionCamera(
      driver,
      {
        level: 'ward',
        center: [105.838, 21.038],
        bbox: [105.826, 21.028, 105.85, 21.05],
        preserveCloserZoom: true,
      },
      padding
    );

    assert.equal(flyCalls.length, 0);
    assert.equal(easeCalls.length, 1);
    assert.equal(easeCalls[0]?.zoom, 13.4);
    assert.deepEqual(easeCalls[0]?.center, [105.838, 21.038]);
    assert.deepEqual(easeCalls[0]?.padding, padding);
    assert.equal(res.mode, 'pan');
  });

  it('fits ward up to maxZoom 11.5 when currently zoomed out farther', () => {
    const padding = getCameraPadding(true, 1440);
    const { driver, flyCalls, easeCalls } = createMockMapDriver(8.2, {
      center: [105.84, 21.04],
      zoom: 11.5,
    });

    const res = executeRegionCamera(
      driver,
      {
        level: 'ward',
        center: [105.838, 21.038],
        bbox: [105.826, 21.028, 105.85, 21.05],
        preserveCloserZoom: true,
      },
      padding
    );

    assert.equal(easeCalls.length, 0);
    assert.equal(flyCalls.length, 1);
    assert.equal(flyCalls[0]?.zoom, 11.5);
    assert.equal(res.mode, 'fly');
  });

  it('allows island Đặc khu to zoom up to 13.5 while keeping mainland wards capped at 11.5', () => {
    assert.equal(getMaxZoomForRegion('ward', 'Đặc khu'), ISLAND_SPECIAL_ZONE_MAX_ZOOM);
    assert.equal(getMaxZoomForRegion('ward', 'Phường'), MAX_ZOOM_BY_LEVEL.ward);
    assert.equal(getMaxZoomForRegion('ward', 'Xã'), MAX_ZOOM_BY_LEVEL.ward);
    assert.equal(getMaxZoomForRegion('province'), MAX_ZOOM_BY_LEVEL.province);

    const padding = getCameraPadding(true, 1440);
    const { driver, flyCalls, boundsCalls } = createMockMapDriver(7.2, {
      center: [107.73169, 20.13332],
      zoom: 13.5,
    });

    const res = executeRegionCamera(
      driver,
      {
        level: 'ward',
        center: [107.73169, 20.13332],
        bbox: [107.71693, 20.12308, 107.7431, 20.14605],
        areaKm2: 3.07,
        maxZoom: getMaxZoomForRegion('ward', 'Đặc khu'),
        preserveCloserZoom: true,
      },
      padding
    );

    assert.equal(boundsCalls[0]?.options?.maxZoom, ISLAND_SPECIAL_ZONE_MAX_ZOOM);
    assert.equal(flyCalls.length, 1);
    assert.equal(flyCalls[0]?.zoom, ISLAND_SPECIAL_ZONE_MAX_ZOOM);
    assert.equal(res.mode, 'fly');
  });

  it('resets pitch and bearing to 0 in both fly and pan modes when flatten3d is true', () => {
    const padding = getCameraPadding(true, 1440);
    const flyMock = createMockMapDriver(6.5, {
      center: [106.7, 10.8],
      zoom: 8.3,
    });

    executeRegionCamera(
      flyMock.driver,
      {
        level: 'province',
        center: [106.7, 10.8],
        bbox: [106.3, 10.4, 107.1, 11.2],
        preserveCloserZoom: false,
        flatten3d: true,
      },
      padding
    );

    assert.equal(flyMock.flyCalls[0]?.pitch, 0);
    assert.equal(flyMock.flyCalls[0]?.bearing, 0);

    const panMock = createMockMapDriver(13.0, {
      center: [105.84, 21.04],
      zoom: 11.5,
    });

    executeRegionCamera(
      panMock.driver,
      {
        level: 'ward',
        center: [105.84, 21.04],
        bbox: [105.82, 21.02, 105.85, 21.05],
        preserveCloserZoom: true,
        flatten3d: true,
      },
      padding
    );

    assert.equal(panMock.easeCalls[0]?.pitch, 0);
    assert.equal(panMock.easeCalls[0]?.bearing, 0);
  });
});
