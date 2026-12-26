import { expect, test } from '../fixtures/app.fixture';
import { DashboardPage } from '../pages/DashboardPage';
import { SiteAiPage } from '../pages/SiteAiPage';

const MOCK_ADDRESSES = [
  {
    name: '25 Lê Lợi',
    display_name: '25 Lê Lợi, Vĩnh Ninh, Huế, Việt Nam',
    expected: '25 Lê Lợi, Vĩnh Ninh, Huế',
    address: {
      house_number: '25',
      road: 'Lê Lợi',
      suburb: 'Vĩnh Ninh',
      city: 'Huế',
      country: 'Việt Nam',
    },
  },
  {
    name: '120 Hùng Vương',
    display_name: '120 Hùng Vương, Phú Nhuận, Huế, Việt Nam',
    expected: '120 Hùng Vương, Phú Nhuận, Huế',
    address: {
      house_number: '120',
      road: 'Hùng Vương',
      suburb: 'Phú Nhuận',
      city: 'Huế',
      country: 'Việt Nam',
    },
  },
];

function buildMockOsrmResponse(coords: [number, number][]) {
  const start = coords[0] ?? [107.5909, 16.4637];
  const end = coords[1] ?? [107.6012, 16.4561];
  const mid: [number, number] = [
    (start[0] + end[0]) / 2,
    (start[1] + end[1]) / 2,
  ];
  return {
    code: 'Ok',
    routes: [
      {
        distance: 2450,
        duration: 420,
        geometry: {
          type: 'LineString',
          coordinates: [start, mid, end],
        },
        legs: [
          {
            distance: 2450,
            duration: 420,
            steps: [
              {
                name: 'Lê Lợi',
                distance: 1100,
                duration: 190,
                maneuver: {
                  type: 'depart',
                  bearing_after: 120,
                },
                geometry: {
                  type: 'LineString',
                  coordinates: [start, mid],
                },
              },
              {
                name: 'Hùng Vương',
                distance: 1350,
                duration: 230,
                maneuver: {
                  type: 'turn',
                  modifier: 'right',
                  bearing_after: 185,
                },
                geometry: {
                  type: 'LineString',
                  coordinates: [mid, end],
                },
              },
              {
                name: 'Hùng Vương',
                distance: 0,
                duration: 0,
                maneuver: {
                  type: 'arrive',
                  bearing_after: 185,
                },
                geometry: {
                  type: 'LineString',
                  coordinates: [end, end],
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

test.describe('E2E WeMap Routing, Reverse Geocoding & Site A vs B Compare', () => {
  test('tokenless routing, geolocate, reverse geocode, dual-site A/B compare, theme persistence & AI comparison', async ({
    page,
    gotoApp,
  }) => {
    const wemapApiRequests: string[] = [];
    const unauthorizedResponses: string[] = [];
    const consoleErrors: string[] = [];
    const reverseAddressByCoord = new Map<string, (typeof MOCK_ADDRESSES)[number]>();
    let reverseOrder = 0;
    let osrmRequestCount = 0;
    let lastOsrmUrl = '';

    page.on('request', (req) => {
      const url = req.url();
      if (url.includes('apis.wemap.asia')) {
        wemapApiRequests.push(url);
      }
    });

    page.on('response', (res) => {
      if (res.status() === 401) {
        unauthorizedResponses.push(`${res.status()} ${res.url()}`);
      }
    });

    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      const text = msg.text();
      if (msg.args().length > 0) {
        void Promise.all(
          msg.args().map((a) =>
            a
              .evaluate((v) =>
                v instanceof Error ? `${v.name}: ${v.message}` : String(v),
              )
              .catch(() => ''),
          ),
        ).then((parts) => {
          const detail = parts.filter(Boolean).join(' ') || text;
          // Ignore MapLibre font parser error caused by app.fixture.ts's offline empty PBF stub
          if (/glyphs is not iterable/i.test(detail)) return;
          consoleErrors.push(detail);
        });
        return;
      }
      if (/glyphs is not iterable/i.test(text)) return;
      consoleErrors.push(text);
    });

    // Deterministic public Nominatim mock
    await page.route('https://nominatim.openstreetmap.org/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/reverse')) {
        const lat = Number(url.searchParams.get('lat') ?? '16.4637');
        const lon = Number(url.searchParams.get('lon') ?? '107.5909');
        const key = `${lon.toFixed(4)},${lat.toFixed(4)}`;
        let match = reverseAddressByCoord.get(key);
        if (!match) {
          match = MOCK_ADDRESSES[Math.min(reverseOrder, MOCK_ADDRESSES.length - 1)];
          reverseOrder += 1;
          reverseAddressByCoord.set(key, match);
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            place_id: 9000 + reverseOrder,
            lat: String(lat),
            lon: String(lon),
            name: match.name,
            display_name: match.display_name,
            address: match.address,
            type: 'house',
          }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify([]),
      });
    });

    // Deterministic public OSRM v1 Route mock
    await page.route('https://router.project-osrm.org/**', async (route) => {
      osrmRequestCount += 1;
      lastOsrmUrl = route.request().url();
      const match = lastOsrmUrl.match(/\/route\/v1\/[^/]+\/([^?]+)/);
      const parsedCoords: [number, number][] = match
        ? match[1].split(';').map((pair) => {
            const [lng, lat] = pair.split(',').map(Number);
            return [lng, lat];
          })
        : [];

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(buildMockOsrmResponse(parsedCoords)),
      });
    });

    const dashboard = new DashboardPage(page);
    const siteAi = new SiteAiPage(page);
    await gotoApp('/');

    // (a) GeolocateControl button renders on map
    const geolocateBtn = page
      .locator('.maplibregl-ctrl-geolocate, .mapboxgl-ctrl-geolocate')
      .first();
    await expect(geolocateBtn).toBeVisible({ timeout: 10_000 });

    // (b) Navbar routing-toggle-btn opens and closes WeRouting panel
    const routingToggleBtn = page.getByTestId('routing-toggle-btn');
    const routingWrapper = page.locator('.we-routing-wrapper').first();
    await expect(routingToggleBtn).toBeVisible();
    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(routingWrapper).toBeHidden();

    await routingToggleBtn.click();
    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(routingWrapper).toBeVisible();

    await routingToggleBtn.click();
    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(routingWrapper).toBeHidden();

    // Zoom to urban Hue area via official POI search so both clicks hit high-density urban Hue
    await dashboard.searchEntity('AEON Mall Huế');
    await expect(dashboard.searchListbox).toBeVisible({ timeout: 10_000 });
    await expect(dashboard.searchListbox.getByRole('option').first()).toContainText(
      /AEON Mall Huế/i,
      { timeout: 10_000 },
    );
    await dashboard.selectSearchOption(/AEON Mall Huế/i);
    await expect(dashboard.detailDrawer).toBeVisible({ timeout: 10_000 });

    // Entity "Route here" with no origin set opens WeRouting and shows no-origin hint
    const noOriginHint = page.getByTestId('routing-no-origin-hint');
    await page.getByTestId('entity-route-here-btn').click();
    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(routingWrapper).toBeVisible();
    await expect(noOriginHint).toBeVisible();

    await routingToggleBtn.click();
    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(routingWrapper).toBeHidden();
    await expect(noOriginHint).toBeHidden();

    await dashboard.closeDetailDrawer();
    await expect(dashboard.detailDrawer).toBeHidden();
    await page.waitForTimeout(900);
    await siteAi.waitForMapPaint();

    // (c) Activate Site Selection -> click map at Site A (urban Hue area, clear of right panel & top-left controls)
    await siteAi.toggleSiteSelectionMode();
    await siteAi.clickMapAtRatio(0.4, 0.52);

    await expect(siteAi.sitePanel).toBeVisible({ timeout: 15_000 });
    await expect(siteAi.siteScoreBadge).toBeVisible({ timeout: 15_000 });

    const addressA = page.getByTestId('site-address-a');
    await expect(addressA).toBeVisible({ timeout: 10_000 });
    await expect(addressA).toContainText(MOCK_ADDRESSES[0].expected, {
      timeout: 10_000,
    });
    await expect(addressA).not.toContainText(/Đang tải|Loading/i);

    // Nearest Logistics / Competitor shortcut buttons (present for urban Hue 3km ring)
    const logisticsBtn = page.getByTestId('route-nearest-logistics-btn');
    const competitorBtn = page.getByTestId('route-nearest-competitor-btn');
    const hasLogistics = await logisticsBtn.isVisible().catch(() => false);
    const hasCompetitor = await competitorBtn.isVisible().catch(() => false);
    if (hasLogistics) {
      await expect(logisticsBtn).toContainText(/km/i);
    }
    if (hasCompetitor) {
      await expect(competitorBtn).toContainText(/km/i);
    }

    const singlePanelBox = await siteAi.sitePanel.boundingBox();
    expect(singlePanelBox).not.toBeNull();

    // (d) Start Compare Mode -> click map at Site B (second urban Hue location)
    const startCompareBtn = page.getByTestId('start-compare-btn');
    await expect(startCompareBtn).toBeVisible();
    await startCompareBtn.click();

    const comparePanel = page.getByTestId('site-compare-panel');
    await expect(comparePanel).toBeVisible({ timeout: 10_000 });
    await expect
      .poll(async () => (await comparePanel.boundingBox())?.width ?? 0, {
        timeout: 5_000,
      })
      .toBeGreaterThan(singlePanelBox!.width);

    await siteAi.clickMapAtRatio(0.18, 0.50);

    // A/B badges, winner banner, addresses, delta table cells
    const badgeA = page.getByTestId('site-pin-badge-a');
    const badgeB = page.getByTestId('site-pin-badge-b');
    await expect(badgeA).toBeVisible({ timeout: 10_000 });
    await expect(badgeB).toBeVisible({ timeout: 10_000 });

    const winnerBanner = page.getByTestId('compare-winner-banner');
    await expect(winnerBanner).toBeVisible({ timeout: 10_000 });
    await expect(comparePanel.getByTestId('compare-address-a')).toContainText(
      MOCK_ADDRESSES[0].expected,
      { timeout: 10_000 },
    );
    await expect(comparePanel.getByTestId('compare-address-b')).toContainText(
      MOCK_ADDRESSES[1].expected,
      { timeout: 10_000 },
    );
    await expect(comparePanel.locator('table')).toContainText('Δ (A−B)');
    await expect(comparePanel.locator('table tbody tr')).toHaveCount(7);

    // Switch weight preset & adjust slider -> scores recompute without crash
    await siteAi.selectPreset('last_mile_logistics');
    await expect(winnerBanner).toBeVisible();
    const firstSlider = siteAi.siteWeightSliders.first();
    await firstSlider.fill('0.85');
    await firstSlider.dispatchEvent('change');
    await expect(comparePanel.locator('table tbody tr')).toHaveCount(7);

    // Route A -> B opens WeRouting and triggers mocked OSRM request
    const osrmResponsePromise = page.waitForResponse((res) =>
      res.url().startsWith('https://router.project-osrm.org/'),
    );
    await page.getByTestId('route-a-to-b-btn').click();
    await osrmResponsePromise;

    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(routingWrapper).toBeVisible();
    expect(osrmRequestCount).toBeGreaterThanOrEqual(1);
    expect(lastOsrmUrl).toContain('/route/v1/');

    // (e) Toggle Dark/Light theme while route & A/B compare pins are active
    await dashboard.toggleTheme();
    await page.waitForTimeout(900);
    await siteAi.waitForMapPaint();

    await expect(routingToggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(routingWrapper).toBeVisible();
    await expect(badgeA).toBeVisible();
    await expect(badgeB).toBeVisible();
    await expect(comparePanel).toBeVisible();

    // Toggle back to verify reverse switch is equally clean
    await dashboard.toggleTheme();
    await page.waitForTimeout(600);
    await expect(badgeA).toBeVisible();
    await expect(badgeB).toBeVisible();

    // Exit compare mode hides compare panel & Site B badge; re-entering restores Site B immediately
    const exitCompareBtn = page.getByTestId('exit-compare-btn');
    await expect(exitCompareBtn).toBeVisible();
    await exitCompareBtn.click();
    await expect(comparePanel).toBeHidden();
    await expect(badgeB).toBeHidden();

    await startCompareBtn.click();
    await expect(comparePanel).toBeVisible({ timeout: 10_000 });
    await expect(badgeB).toBeVisible({ timeout: 10_000 });
    await expect(comparePanel.getByTestId('compare-address-b')).toContainText(
      MOCK_ADDRESSES[1].expected,
      { timeout: 10_000 },
    );

    // (f) Open AI Consultant from Compare Mode -> verify context summary & comparative Mock AI report
    await siteAi.siteAnalyzeWithAiButton.click();
    await expect(siteAi.aiDialog).toBeVisible({ timeout: 10_000 });
    await expect(siteAi.aiDialog).toContainText(/Vị trí A/i);
    await expect(siteAi.aiDialog).toContainText(/Vị trí B/i);
    await expect(siteAi.aiDialog).toContainText(MOCK_ADDRESSES[0].expected);
    await expect(siteAi.aiDialog).toContainText(MOCK_ADDRESSES[1].expected);

    await siteAi.generateReport();
    await expect(siteAi.aiDialog).toContainText(/Tóm tắt điều hành/i, {
      timeout: 20_000,
    });
    await expect(siteAi.aiDialog).toContainText(
      /So sánh.*Vị trí A.*Vị trí B|Vị trí A vs Vị trí B/i,
      { timeout: 20_000 },
    );

    await siteAi.closeAiDialog();
    await expect(siteAi.aiDialog).toBeHidden();

    // Zero apis.wemap.asia calls, zero HTTP 401s, zero console errors in tokenless mode
    expect(
      wemapApiRequests,
      `Expected zero apis.wemap.asia requests in tokenless mode, got: ${wemapApiRequests.join(', ')}`,
    ).toHaveLength(0);
    expect(
      unauthorizedResponses,
      `Expected zero HTTP 401 responses, got: ${unauthorizedResponses.join(', ')}`,
    ).toHaveLength(0);
    await page.waitForTimeout(200);
    expect(
      consoleErrors,
      `Expected zero console errors, got: ${[...new Set(consoleErrors)].join(' | ')}`,
    ).toHaveLength(0);
  });
});
