import wemapgl from 'wemap-gl-js';
import { getWeMapAccessToken } from '@/lib/wemap/config';
import type { LanguageCode } from '@/store/useMapStore';

export type RoutingProvider = ReturnType<typeof wemapgl.weRoutingProvider>;
export type Route = Awaited<ReturnType<RoutingProvider['getRoute']>>[number];
export type RouteLeg = Route['legs'][number];
export type RouteStep = RouteLeg['steps'][number];
export type OsrmProfile = 'driving' | 'bike' | 'foot';

export const DEFAULT_OSRM_API_URL = 'https://router.project-osrm.org';
export const DEFAULT_OSRM_TIMEOUT_MS = 8000;

export interface OsrmManeuver {
  type?: string;
  modifier?: string;
  bearing_after?: number;
  exit?: number;
}

export interface OsrmStep {
  name?: string;
  distance?: number;
  duration?: number;
  maneuver?: OsrmManeuver;
  geometry?: GeoJSON.LineString;
}

export interface OsrmLeg {
  distance?: number;
  duration?: number;
  steps?: OsrmStep[];
}

export interface OsrmRoute {
  distance?: number;
  duration?: number;
  geometry?: GeoJSON.LineString;
  legs?: OsrmLeg[];
}

export interface OsrmRouteResponse {
  code?: string;
  message?: string;
  routes?: OsrmRoute[];
}

/**
 * Maps all 6 WeRouting UI vehicle buttons (and aliases) onto public OSRM profiles.
 */
export function mapProfileToOsrm(profile?: string): OsrmProfile {
  switch (profile) {
    case 'walking':
      return 'foot';
    case 'cycling':
      return 'bike';
    case 'driving':
    case 'motorcycle':
    case 'motorbike':
    case 'bus':
    case 'subway':
    default:
      return 'driving';
  }
}

const MODIFIER_VI: Record<string, string> = {
  left: 'rẽ trái',
  right: 'rẽ phải',
  'sharp left': 'rẽ gắt sang trái',
  'sharp right': 'rẽ gắt sang phải',
  'slight left': 'chếch trái',
  'slight right': 'chếch phải',
  straight: 'đi thẳng',
  uturn: 'quay đầu',
};

const MODIFIER_EN: Record<string, string> = {
  left: 'turn left',
  right: 'turn right',
  'sharp left': 'turn sharp left',
  'sharp right': 'turn sharp right',
  'slight left': 'turn slight left',
  'slight right': 'turn slight right',
  straight: 'continue straight',
  uturn: 'make a U-turn',
};

function capitalize(text: string): string {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Formats an OSRM step maneuver into a readable Vietnamese or English turn instruction.
 */
export function formatOsrmManeuverInstruction(
  step: OsrmStep,
  language: LanguageCode = 'vi',
): string {
  const type = step.maneuver?.type ?? 'continue';
  const modifier = step.maneuver?.modifier?.toLowerCase();
  const street = step.name?.trim() ?? '';
  const exit = step.maneuver?.exit;

  if (language === 'vi') {
    const modPhrase = modifier ? MODIFIER_VI[modifier] : undefined;
    switch (type) {
      case 'depart':
        return street ? `Xuất phát trên ${street}` : 'Xuất phát';
      case 'arrive':
        return street ? `Đến nơi tại ${street}` : 'Đã đến nơi';
      case 'roundabout':
      case 'rotary':
      case 'roundabout turn': {
        const exitText =
          typeof exit === 'number' && Number.isFinite(exit)
            ? ` và đi theo lối ra thứ ${exit}`
            : '';
        return street
          ? `Vào vòng xuyến${exitText} vào ${street}`
          : `Vào vòng xuyến${exitText}`;
      }
      case 'merge':
        return street ? `Nhập làn vào ${street}` : 'Nhập làn';
      case 'on ramp':
        return street ? `Đi vào nhánh dẫn ${street}` : 'Đi vào nhánh dẫn';
      case 'off ramp':
        return street ? `Rẽ ra nhánh ${street}` : 'Rẽ ra lối thoát';
      case 'fork':
        return modPhrase
          ? street
            ? `Tại ngã rẽ, ${modPhrase} vào ${street}`
            : `Tại ngã rẽ, ${modPhrase}`
          : street
            ? `Tiếp tục theo nhánh ${street}`
            : 'Tiếp tục theo ngã rẽ';
      case 'end of road':
        return modPhrase
          ? street
            ? `Cuối đường, ${modPhrase} vào ${street}`
            : `Cuối đường, ${modPhrase}`
          : street
            ? `Cuối đường rẽ vào ${street}`
            : 'Đến cuối đường';
      case 'new name':
      case 'continue':
        return street ? `Đi tiếp vào ${street}` : 'Đi thẳng tiếp';
      case 'turn':
        if (modPhrase) {
          return street
            ? `${capitalize(modPhrase)} vào ${street}`
            : capitalize(modPhrase);
        }
        return street ? `Rẽ vào ${street}` : 'Rẽ';
      default:
        if (modPhrase) {
          return street
            ? `${capitalize(modPhrase)} vào ${street}`
            : capitalize(modPhrase);
        }
        return street ? `Tiếp tục theo ${street}` : 'Tiếp tục hành trình';
    }
  }

  const modPhrase = modifier ? MODIFIER_EN[modifier] : undefined;
  switch (type) {
    case 'depart':
      return street ? `Head out on ${street}` : 'Depart';
    case 'arrive':
      return street ? `Arrive at ${street}` : 'Arrive at destination';
    case 'roundabout':
    case 'rotary':
    case 'roundabout turn': {
      const exitText =
        typeof exit === 'number' && Number.isFinite(exit)
          ? ` and take exit ${exit}`
          : '';
      return street
        ? `Enter roundabout${exitText} onto ${street}`
        : `Enter roundabout${exitText}`;
    }
    case 'merge':
      return street ? `Merge onto ${street}` : 'Merge';
    case 'on ramp':
      return street ? `Take ramp onto ${street}` : 'Take ramp';
    case 'off ramp':
      return street ? `Take exit onto ${street}` : 'Take exit';
    case 'fork':
      return modPhrase
        ? street
          ? `At fork, ${modPhrase} onto ${street}`
          : `At fork, ${modPhrase}`
        : street
          ? `Keep on ${street}`
          : 'Continue at fork';
    case 'end of road':
      return modPhrase
        ? street
          ? `At end of road, ${modPhrase} onto ${street}`
          : `At end of road, ${modPhrase}`
        : street
          ? `Turn onto ${street} at end of road`
          : 'Reach end of road';
    case 'new name':
    case 'continue':
      return street ? `Continue onto ${street}` : 'Continue straight';
    case 'turn':
      if (modPhrase) {
        return street
          ? `${capitalize(modPhrase)} onto ${street}`
          : capitalize(modPhrase);
      }
      return street ? `Turn onto ${street}` : 'Turn';
    default:
      if (modPhrase) {
        return street
          ? `${capitalize(modPhrase)} onto ${street}`
          : capitalize(modPhrase);
      }
      return street ? `Continue along ${street}` : 'Continue';
  }
}

/**
 * Converts a raw OSRM `/route/v1` JSON payload into WeMap's `Route[]` format.
 */
export function mapOsrmResponseToRoutes(
  data: OsrmRouteResponse,
  language: LanguageCode = 'vi',
): Route[] {
  const routes = data?.routes;
  if (!Array.isArray(routes) || routes.length === 0) {
    return [];
  }

  return routes.map((route) => {
    const legs: RouteLeg[] = (route.legs ?? []).map((leg) => {
      const steps: RouteStep[] = (leg.steps ?? []).map((step) => ({
        instruction: formatOsrmManeuverInstruction(step, language),
        distance: Number.isFinite(step.distance) ? (step.distance as number) : 0,
        duration: Number.isFinite(step.duration) ? (step.duration as number) : 0,
        maneuver: {
          type: step.maneuver?.type ?? 'continue',
          bearing_after: Number.isFinite(step.maneuver?.bearing_after)
            ? (step.maneuver?.bearing_after as number)
            : 0,
        },
        streetName: step.name ?? '',
        geometry: step.geometry ?? { type: 'LineString', coordinates: [] },
      }));

      return {
        distance: Number.isFinite(leg.distance) ? (leg.distance as number) : 0,
        duration: Number.isFinite(leg.duration) ? (leg.duration as number) : 0,
        steps,
      };
    });

    const allSteps = legs.flatMap((leg) => leg.steps);

    return {
      distance: Number.isFinite(route.distance) ? (route.distance as number) : 0,
      duration: Number.isFinite(route.duration) ? (route.duration as number) : 0,
      geometry: route.geometry ?? { type: 'LineString', coordinates: [] },
      steps: allSteps,
      legs,
      provider: 'osrm',
      raw: route,
    };
  });
}

function isValidWaypoint(point: unknown): point is [number, number] {
  return (
    Array.isArray(point) &&
    point.length >= 2 &&
    Number.isFinite(point[0]) &&
    Number.isFinite(point[1]) &&
    point[0] >= -180 &&
    point[0] <= 180 &&
    point[1] >= -90 &&
    point[1] <= 90
  );
}

/**
 * Tokenless public OSRM routing provider compatible with `WeRouting`.
 */
export function createOsrmRoutingProvider(
  defaultLanguage: LanguageCode | (() => LanguageCode) = 'vi',
  options?: {
    apiUrl?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
  },
): RoutingProvider {
  const baseUrl = (options?.apiUrl ?? DEFAULT_OSRM_API_URL).replace(/\/+$/, '');
  const timeoutMs = options?.timeoutMs ?? DEFAULT_OSRM_TIMEOUT_MS;
  const fetchFn = options?.fetchImpl ?? fetch;

  return {
    async getRoute(waypoints, routeOpts) {
      if (!Array.isArray(waypoints) || waypoints.length < 2) {
        throw new Error('OSRM routing requires at least 2 valid waypoints.');
      }
      if (!waypoints.every(isValidWaypoint)) {
        throw new Error('OSRM routing received invalid waypoint coordinates.');
      }

      const osrmProfile = mapProfileToOsrm(routeOpts?.profile);
      const resolvedDefault: LanguageCode =
        typeof defaultLanguage === 'function'
          ? defaultLanguage()
          : defaultLanguage;
      const language: LanguageCode =
        routeOpts?.language === 'en' || routeOpts?.language === 'vi'
          ? routeOpts.language
          : resolvedDefault;
      const alternatives =
        Boolean(routeOpts?.alternatives) && waypoints.length <= 2
          ? 'true'
          : 'false';
      const coordsPath = waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';');
      const url = `${baseUrl}/route/v1/${osrmProfile}/${coordsPath}?overview=full&geometries=geojson&steps=true&alternatives=${alternatives}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await fetchFn(url, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`OSRM routing failed with HTTP ${res.status}`);
        }
        const data = (await res.json()) as OsrmRouteResponse;
        if (data?.code !== 'Ok') {
          const detail = data?.message ? ` — ${data.message}` : '';
          throw new Error(
            `OSRM routing error: ${data?.code ?? 'Unknown'}${detail}`,
          );
        }
        const routes = mapOsrmResponseToRoutes(data, language);
        if (routes.length === 0) {
          throw new Error('OSRM routing returned no routes.');
        }
        return routes;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new Error(`OSRM routing timed out after ${timeoutMs}ms`);
        }
        throw err;
      } finally {
        clearTimeout(timeoutId);
      }
    },
  };
}

/**
 * Returns authenticated WeMap v2 routing provider when a token is configured,
 * otherwise falls back to public OSRM with zero `apis.wemap.asia` calls.
 */
export function createRoutingProvider(
  language: LanguageCode | (() => LanguageCode),
): RoutingProvider {
  const token = getWeMapAccessToken();
  if (token) {
    return wemapgl.weRoutingProvider({
      version: 2,
      apiKey: token,
    });
  }
  return createOsrmRoutingProvider(language);
}
