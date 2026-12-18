import { AsyncLocalStorage } from 'node:async_hooks';
import { decode } from '@googlemaps/polyline-codec';
import { z } from 'zod';
import { env } from '../../config/env.js';
import type { Purchase } from '../orders/orders.model.js';

export const waypoints: Record<string, number[]> = {
  Bengaluru: [12.9716, 77.5946],
  Tumakuru: [13.34, 77.1],
  Chitradurga: [14.225, 76.398],
  Hubballi: [15.3647, 75.124],
  Belagavi: [15.8497, 74.4977],
  Kolhapur: [16.705, 74.2433],
  Pune: [18.5204, 73.8567],
  Mumbai: [19.076, 72.878],
  Hosur: [12.7409, 77.8253],
  Krishnagiri: [12.5186, 78.2137],
  Vellore: [12.9165, 79.1325],
  Kanchipuram: [12.8342, 79.7036],
  Sriperumbudur: [12.9675, 79.941],
};
const response = z.object({
  code: z.literal('Ok'),
  routes: z
    .array(
      z.object({
        distance: z.number().positive(),
        duration: z.number().positive().optional(),
        geometry: z.string().min(2),
        legs: z.array(
          z.object({
            distance: z.number().nonnegative(),
            duration: z.number().nonnegative().optional(),
          }),
        ),
      }),
    )
    .nonempty(),
});
export const steps = 60;

// Interpolate by distance along the full OSRM polyline, never between city centres.
function measureRoad(encoded: string) {
  const path = decode(encoded, 6);
  if (
    path.length < 2 ||
    path.some(([lat, lng]) => !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180))
  )
    throw Error('Invalid OSRM geometry');
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) {
    const [a, b] = path[i - 1],
      [lat, lng] = path[i];
    const length = Math.hypot(
      lat - a,
      (lng - b) * Math.cos(((lat + a) * Math.PI) / 360),
    );
    cumulative.push(cumulative[i - 1] + length);
  }
  const total = cumulative[cumulative.length - 1];
  if (!(total > 0)) throw Error('Empty OSRM route');
  return (fraction: number) => {
    if (fraction <= 0) return path[0];
    if (fraction >= 1) return path[path.length - 1];
    const target = total * fraction;
    let lo = 1,
      i = path.length - 1;
    while (lo < i) {
      const mid = (lo + i) >> 1;
      if (cumulative[mid] < target) lo = mid + 1;
      else i = mid;
    }
    const t =
      (target - cumulative[i - 1]) / (cumulative[i] - cumulative[i - 1]);
    return path[i - 1].map((x, k) => x + (path[i][k] - x) * t);
  };
}
const measured = new Map<string, ReturnType<typeof measureRoad>>();
export function roadPoint(encoded: string, fraction: number) {
  let point = measured.get(encoded);
  if (!point) {
    point = measureRoad(encoded);
    if (measured.size >= 64) measured.delete(measured.keys().next().value!);
    measured.set(encoded, point);
  }
  return point(fraction);
}
export function sampleRoad(encoded: string) {
  return Array.from({ length: steps + 1 }, (_, n) =>
    roadPoint(encoded, n / steps),
  );
}
// Reuse an identical OSRM lookup only within one optimizer request. An approval
// always starts with an empty cache, independent of its earlier preview.
const routeScope = new AsyncLocalStorage<
  Map<string, ReturnType<typeof fetchRoute>>
>();
export function withRoutes<T>(work: () => Promise<T>) {
  return routeScope.run(new Map(), work);
}
export function drivingRoute(coords: number[][]) {
  const cache = routeScope.getStore();
  if (!cache) return fetchRoute(coords);
  const key = JSON.stringify(coords);
  const route = cache.get(key) ?? fetchRoute(coords);
  cache.set(key, route);
  return route;
}
async function fetchRoute(coords: number[][]) {
  const points = coords.map(([lat, lng]) => [lng, lat].join(',')).join(';');
  const url =
    env.OSRM_URL.replace(/\/$/, '') +
    '/route/v1/driving/' +
    points +
    '?overview=full&geometries=polyline6&steps=false';
  const res = await fetch(url, {
    signal: AbortSignal.timeout(12000),
    headers: { 'User-Agent': 'DunderMifflin-TrackingDemo/1.0' },
  });
  if (!res.ok) throw Error('OSRM unavailable');
  return response.parse(await res.json()).routes[0];
}
const roads = new Map<string, ReturnType<typeof drivingRoute>>();
export async function checkpointRoad(stops: string[]) {
  const checkpoints = stops.map((city) => waypoints[city]);
  const key = stops.join('/');
  let pending = roads.get(key);
  if (!pending) {
    pending = drivingRoute(checkpoints);
    roads.set(key, pending);
  }
  try {
    const road = await pending;
    return {
      checkpoints,
      points: decode(road.geometry, 6),
      metres: road.distance,
    };
  } catch {
    if (roads.get(key) === pending) roads.delete(key);
    return { checkpoints, points: [], metres: null };
  }
}
export async function roadFor(order: Purchase) {
  const { geometry, distance, duration, legs } = await drivingRoute([
    order.pickup!,
    order.dropoff!,
  ]);
  if (legs.length !== 1) throw Error('Incomplete OSRM route');
  return {
    road: geometry,
    roadMetres: distance,
    driveSeconds: duration,
    samples: sampleRoad(geometry).flat(),
  };
}
