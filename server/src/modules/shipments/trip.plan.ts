import { decode } from '@googlemaps/polyline-codec';
import { Failure } from '../../common/failure.js';
import { env } from '../../config/env.js';
import { drivingRoute, roadPoint } from './gps.route.js';

export type Stop = {
  kind: 'pickup' | 'drop' | 'via';
  key: string;
  label: string;
  point: number[];
  metres: number;
  ms: number;
};
export function stop(
  kind: Stop['kind'],
  key: string,
  label: string,
  point: number[],
): Stop {
  return { kind, key, label, point, metres: 0, ms: 0 };
}
export function distance(a: number[], b: number[]) {
  return (
    111195 *
    Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180))
  );
}
// Project onto the road segments rather than comparing distances to city centres.
export function project(path: number[][], p: number[]) {
  let best = Infinity,
    offset = 0,
    length = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      scale = Math.cos((a[0] * Math.PI) / 180);
    const x = b[0] - a[0],
      y = (b[1] - a[1]) * scale;
    const t = Math.max(
      0,
      Math.min(
        1,
        ((p[0] - a[0]) * x + (p[1] - a[1]) * scale * y) / (x * x + y * y || 1),
      ),
    );
    const gap = distance(p, [a[0] + t * x, a[1] + t * (b[1] - a[1])]);
    const segment = distance(a, b);
    if (gap < best) {
      best = gap;
      offset = length + t * segment;
    }
    length += segment;
  }
  return { fraction: offset / (length || 1), gap: best };
}
export function insertStops(
  road: string,
  total: number,
  covered: number,
  existing: Stop[],
  pickup: Stop,
  drop: Stop,
  past: number[][] = [],
) {
  const path = decode(road, 6);
  const here = roadPoint(road, covered / total);
  function ahead(s: Stop) {
    const match = project(path, s.point);
    if (distance(here, s.point) < 25) return covered;
    if (
      match.fraction * total < covered - 25 ||
      (past.length > 1 && project(past, s.point).gap + 25 < match.gap)
    )
      throw new Failure(
        409,
        s.kind === 'pickup'
          ? 'Pickup already passed. The parcel is not on this truck.'
          : 'Delivery stop already passed. Backtracking is not allowed.',
      );
    return Math.max(covered, match.fraction * total);
  }
  const from = ahead(pickup),
    to = ahead(drop);
  if (from > to + 25)
    throw new Failure(
      409,
      'Pickup is after the delivery stop. Backtracking is not allowed.',
    );
  const extendsEnd =
    to >= total - 1 && distance(drop.point, path.at(-1)!) > 100;
  if (
    from >= total - 1 &&
    distance(here, pickup.point) > 25 &&
    !(extendsEnd && distance(pickup.point, path.at(-1)!) <= 100)
  )
    throw new Failure(409, 'Pickup is beyond the remaining route.');
  const stops = [...existing];
  let i =
    from >= total - 1 && distance(here, pickup.point) > 25
      ? stops.length
      : stops.findIndex((s) => s.metres >= from - 1);
  if (i < 0) i = stops.length;
  stops.splice(i, 0, pickup);
  let j = i + 1;
  if (extendsEnd) j = stops.length;
  else while (j < stops.length - 1 && stops[j].metres < to - 1) j++;
  stops.splice(j, 0, drop);
  return stops;
}
export function checkCapacity(
  stops: Stop[],
  loads: Map<string, number>,
  capacity: number,
) {
  const aboard = new Set(loads.keys());
  for (const s of stops) if (s.kind === 'pickup') aboard.delete(s.key);
  let used = [...aboard].reduce((sum, key) => sum + loads.get(key)!, 0);
  const check = () => {
    if (used > capacity)
      throw new Failure(
        409,
        'Vehicle capacity exceeded: ' + used + ' of ' + capacity + ' reams.',
      );
  };
  check();
  for (const s of stops) {
    if (s.kind === 'via') continue;
    if (s.kind === 'pickup') {
      aboard.add(s.key);
      used += loads.get(s.key)!;
      check();
    } else {
      if (!aboard.delete(s.key))
        throw new Failure(409, 'Delivery must follow pickup.');
      used -= loads.get(s.key)!;
    }
  }
}
export function checkDetour(metres: number, ms: number) {
  const detail =
    'Added detour: ' +
    (Math.max(0, metres) / 1000).toFixed(2) +
    ' km, ' +
    (Math.max(0, ms) / 60000).toFixed(1) +
    ' minutes.';
  if (metres > env.MAX_DETOUR_KM * 1000 || ms > env.MAX_DETOUR_MINUTES * 60000)
    throw new Failure(
      409,
      detail +
        ' Limits: ' +
        env.MAX_DETOUR_KM +
        ' km and ' +
        env.MAX_DETOUR_MINUTES +
        ' minutes.',
    );
  return detail;
}
export function checkDeadlines(
  stops: Stop[],
  deadlines: Map<string, Date>,
  start: number,
  detail: string,
) {
  for (const s of stops) {
    const deadline = deadlines.get(s.key);
    if (s.kind === 'drop' && deadline && start + s.ms > +deadline)
      throw new Failure(
        409,
        'Delivery deadline would be missed at ' + s.label + '. ' + detail,
      );
  }
}
export async function routeStops(here: number[], stops: Stop[]) {
  const points = [here],
    indices: number[] = [];
  for (const s of stops) {
    if (distance(points.at(-1)!, s.point) > 10) points.push(s.point);
    indices.push(points.length - 1);
  }
  if (points.length < 2) throw new Failure(409, 'No remaining driving route.');
  try {
    const route = await drivingRoute(points);
    if (!route.duration || route.legs.length !== points.length - 1)
      throw Error();
    const metres = [0],
      times = [0];
    for (const leg of route.legs) {
      metres.push(metres.at(-1)! + leg.distance);
      times.push(
        times.at(-1)! +
          Math.max(
            leg.distance * 30,
            ((leg.duration ??
              (route.duration * leg.distance) / route.distance) *
              1000) /
              env.TRUCK_SPEED_FACTOR,
          ),
      );
    }
    const total = metres.at(-1)!;
    if (!total || !times.at(-1)) throw Error();
    roadPoint(route.geometry, 0);
    let dwell = 0;
    const planned = stops.map((s, i) => {
      const ms = times[indices[i]] + dwell;
      if (s.kind === 'via') dwell += env.ETA_STOP_MINUTES * 60000;
      return { ...s, metres: metres[indices[i]], ms };
    });
    return {
      road: route.geometry,
      total,
      ms: times.at(-1)! + dwell,
      stops: planned,
    };
  } catch {
    throw new Failure(
      503,
      'OSRM could not verify this route. No assignment was made. Retry when routing is available.',
    );
  }
}
