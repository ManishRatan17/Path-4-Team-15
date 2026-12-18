import { env } from '../../config/env.js';
import type { Purchase } from '../orders/orders.model.js';
import { roadPoint } from './gps.route.js';

export type Fix = {
  lat: number;
  lng: number;
  metres: number;
  drivingMs: number;
  simulatedAt: Date;
};
type Mode = 'route' | 'default' | 'recent' | 'stopped' | 'arrived';

export function plannedStops(order: Pick<Purchase, 'cities'>) {
  return (
    order.cities?.slice(1, -1).filter((c) => !c.distanceMarker).length ?? 0
  );
}

function baseline(metres: number, seconds?: number | null) {
  const roadKph = seconds && seconds > 0 ? (metres * 3.6) / seconds : 0;
  const valid = roadKph >= 1 && roadKph <= 120;
  const speed = valid
    ? Math.min(120, Math.max(1, roadKph * env.TRUCK_SPEED_FACTOR))
    : env.TRUCK_SPEED_KPH;
  return {
    speed,
    mode: valid ? ('route' as const) : ('default' as const),
  };
}

function estimate(
  totalMetres: number,
  coveredMetres: number,
  currentKph: number,
  estimatedKph: number,
  mode: Mode,
  at: Date,
  remainingStops = 0,
) {
  const remainingMetres = Math.max(0, totalMetres - coveredMetres);
  const stopMinutes =
    remainingMetres > 0
      ? Math.max(0, remainingStops) * env.ETA_STOP_MINUTES
      : 0;
  const remainingMs =
    remainingMetres === 0
      ? 0
      : (remainingMetres * 3600) / estimatedKph + stopMinutes * 60000;
  return {
    totalMetres,
    stopMinutes,
    coveredMetres,
    remainingMetres,
    currentKph,
    estimatedKph,
    mode,
    at,
    arrival: new Date(at.getTime() + Math.round(remainingMs)),
  };
}

export function initialEstimate(
  metres: number,
  at = new Date(),
  driveSeconds?: number | null,
  remainingStops = 0,
) {
  const base = baseline(metres, driveSeconds);
  return estimate(metres, 0, 0, base.speed, base.mode, at, remainingStops);
}

function offsetMetres(a: Fix, lat: number, lng: number) {
  return (
    111195 *
    Math.hypot(a.lat - lat, (a.lng - lng) * Math.cos((lat * Math.PI) / 180))
  );
}

// Distances are measured along OSRM geometry. Driving time excludes planned
// dwell so a stop is never charged both in the speed estimate and the allowance.
export function rollingSpeed(history: Fix[], total: number, road: string) {
  let last: Fix | undefined,
    distance = 0,
    duration = 0,
    current = 0;
  for (const fix of history.slice(-6)) {
    if (
      !Number.isFinite(fix.metres) ||
      fix.metres < 0 ||
      fix.metres > total ||
      !Number.isFinite(fix.drivingMs) ||
      fix.drivingMs < 0 ||
      !Number.isFinite(+fix.simulatedAt) ||
      !(Math.abs(fix.lat) <= 90 && Math.abs(fix.lng) <= 180)
    )
      continue;
    const [lat, lng] = roadPoint(road, fix.metres / total);
    if (offsetMetres(fix, lat, lng) > 35) continue;
    if (last) {
      const dt = fix.drivingMs - last.drivingMs,
        ds = fix.metres - last.metres;
      const elapsed = +fix.simulatedAt - +last.simulatedAt;
      if (
        elapsed <= 0 ||
        dt < 0 ||
        dt > elapsed + 1 ||
        ds < 0 ||
        ds * 3600 > 120.000001 * dt
      )
        continue;
      current = dt ? (ds * 3600) / dt : 0;
      duration += dt;
      distance += ds;
    }
    last = fix;
  }
  return { current, average: duration ? (distance * 3600) / duration : 0 };
}
export function liveEstimate(
  total: number,
  driveMs: number,
  road: string,
  history: Fix[],
  remainingStopMs: number,
  stopped: boolean,
  prior?: Purchase['estimate'],
) {
  const current = history[history.length - 1];
  const now = current.simulatedAt;
  const covered = current.metres;
  if (covered >= total) return estimate(total, total, 0, 0, 'arrived', now);
  const speed = rollingSpeed(history, total, road);
  const base = (total * 3600) / driveMs;
  const mode = stopped ? ('stopped' as const) : ('recent' as const);
  const currentKph = stopped ? 0 : speed.current;
  const remainingMetres = total - covered;
  if (
    prior?.at &&
    prior.arrival &&
    prior.estimatedKph &&
    +now >= +prior.at &&
    +now - +prior.at < env.ETA_INTERVAL_SECONDS * 1000
  ) {
    return {
      totalMetres: total,
      coveredMetres: covered,
      remainingMetres,
      currentKph,
      mode,
      estimatedKph: prior.estimatedKph,
      stopMinutes: remainingStopMs / 60000,
      at: prior.at,
      arrival: prior.arrival,
    };
  }
  const blend = speed.average >= 1 ? 0.6 * speed.average + 0.4 * base : base;
  const estimatedKph = prior?.estimatedKph
    ? (prior.estimatedKph + blend) / 2
    : blend;
  const result = estimate(total, covered, currentKph, estimatedKph, mode, now);
  result.stopMinutes = remainingStopMs / 60000;
  result.arrival = new Date(
    +now +
      Math.round((remainingMetres * 3600) / estimatedKph + remainingStopMs),
  );
  return result;
}
