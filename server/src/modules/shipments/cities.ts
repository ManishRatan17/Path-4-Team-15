import { createHash } from 'node:crypto';
import { model, Schema } from 'mongoose';
import { decode } from '@googlemaps/polyline-codec';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { roadPoint } from './gps.route.js';
import { project } from './trip.plan.js';

type City = {
  name: string;
  distanceMarker?: boolean | null;
  point: number[];
  metres: number;
  progress: number;
  status: 'pending' | 'reached';
  reachedAt?: Date | null;
};
type Candidate = { name: string; fraction: number; score: number };
const cache = model(
  'RoadPlaces',
  new Schema({
    _id: String,
    refreshAt: Date,
    expires: { type: Date, expires: 0 },
    places: {
      type: [
        new Schema(
          {
            name: { type: String, required: true },
            fraction: { type: Number, required: true },
            score: { type: Number, required: true },
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
  }),
);
const node = z.object({
  lat: z.number().min(6).max(38),
  lon: z.number().min(68).max(98),
  tags: z.record(z.string(), z.string()),
});
export function checkpointCount(m: number) {
  // Two endpoints plus at least three intermediate landmarks.
  return 5 + Math.min(12, Math.floor(m / 125000));
}
export function projectPlaces(road: string, nodes: unknown[]) {
  const path = decode(road, 6);
  const results: Candidate[] = [];
  for (const raw of nodes) {
    const parsed = node.safeParse(raw);
    if (!parsed.success) continue;
    const { lat, lon, tags } = parsed.data;
    const name = (tags['name:en'] || tags.name)?.trim();
    const city = tags.place === 'city';
    const local = tags.place === 'suburb';
    if (
      !name ||
      name.length > 100 ||
      (!city && !local && tags.place !== 'town')
    )
      continue;
    const { fraction, gap } = project(path, [lat, lon]);
    if (gap > (city ? 10000 : local ? 1500 : 5000)) continue;
    const population = Number(tags.population?.replace(/,/g, '')) || 0;
    results.push({
      name,
      fraction,
      score:
        (city ? 3 : local ? -3 : 0) +
        Math.min(6, Math.log10(Math.max(1, population))) * 0.4 -
        gap / 5000,
    });
  }
  return results;
}
const pending = new Map<string, Promise<Candidate[]>>();
async function lookup(key: string, road: string, total: number) {
  const cached = await cache.findById(key).lean();
  if (cached?.refreshAt && +cached.refreshAt > Date.now())
    return cached.places ?? [];
  // One query containing coarse bounding boxes. Project candidates locally
  // against the complete geometry, keeping precise addresses off Overpass.
  const count = Math.ceil(total / 120000);
  const boxes = Array.from({ length: count }, (_, i) => {
    const points = Array.from({ length: 25 }, (_, j) =>
      roadPoint(road, (i + j / 24) / count),
    );
    const lat = points.map((p) => p[0]),
      lon = points.map((p) => p[1]);
    const bounds = [
      Math.min(...lat) - 0.15,
      Math.min(...lon) - 0.17,
      Math.max(...lat) + 0.15,
      Math.max(...lon) + 0.17,
    ];
    return (
      'node["place"~"^(' +
      (total < 125000 ? 'city|town|suburb' : 'city|town') +
      ')$"]["name"](' +
      bounds.map((n) => n.toFixed(2)).join(',') +
      ');'
    );
  });
  let places: Candidate[] = [];
  const day = 86400000;
  let refreshAt = new Date(Date.now() + 7 * day);
  let expires = new Date(Date.now() + 30 * day);
  try {
    const url = new URL(env.OVERPASS_URL);
    url.searchParams.set(
      'data',
      '[out:json][timeout:12];(' + boxes.join('') + ');out body;',
    );
    const response = await fetch(url.toString(), {
      signal: AbortSignal.timeout(15000),
      headers: {
        'User-Agent':
          'DunderMifflinFleet/1.0 (RVCE Hackathon; route checkpoint lookup)',
        Accept: 'application/json',
      },
    });
    if (!response.ok) throw Error('Overpass unavailable');
    const data = await response.json();
    if (data.remark || !Array.isArray(data.elements))
      throw Error('Incomplete Overpass data');
    places = projectPlaces(road, data.elements);
  } catch {
    refreshAt = new Date(Date.now() + 15 * 60000);
    // A failed refresh must not erase or indefinitely extend a good result.
    if (cached?.expires && +cached.expires > Date.now()) {
      places = cached.places ?? [];
      expires = cached.expires;
    } else expires = refreshAt;
  }
  await cache.updateOne(
    { _id: key },
    { $set: { places, refreshAt, expires } },
    { upsert: true },
  );
  return places;
}
export async function placesFor(road: string, total: number) {
  if (total <= 0) return [];
  const key = createHash('sha256').update(road).digest('hex');
  let task = pending.get(key);
  if (!task) {
    task = lookup(key, road, total).finally(() => pending.delete(key));
    pending.set(key, task);
  }
  return task;
}

export function cityPlan(
  road: string,
  total: number,
  origin: string,
  destination: string,
  places: Candidate[] = [],
  start = 0,
  end = total,
  previous: City[] = [],
  sameRoad = false,
) {
  const length = end - start;
  const target = checkpointCount(length);
  const at = (name: string, metres: number, progress: number): City => ({
    name,
    metres,
    progress,
    point: roadPoint(road, metres / total),
    status: 'pending',
  });
  const reached = sameRoad
    ? []
    : previous.filter((c) => c.status === 'reached');
  if (reached.at(-1)?.progress === 1) return reached;
  const prefix = reached.at(-1)?.progress ?? 0;
  const chosen: City[] =
    sameRoad && previous.length >= 2
      ? previous.filter((c) => !c.distanceMarker || c.status === 'reached')
      : [at(origin, start, 0), at(destination, end, 1)];
  const normalize = (name: string) =>
    name.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
  const seen = new Set([...chosen, ...reached].map((c) => normalize(c.name)));
  const candidates = places
    .map((p) => ({ ...p, metres: p.fraction * total }))
    .filter((p) => p.metres > start && p.metres < end);
  const spacing = length / (target - 1);
  while (chosen.length < target) {
    let best,
      score = -Infinity;
    for (const p of candidates) {
      if (seen.has(normalize(p.name))) continue;
      const gap = Math.min(...chosen.map((c) => Math.abs(p.metres - c.metres)));
      if (gap < spacing * 0.42) continue;
      const quality = p.score + Math.min(3, gap / spacing) * 2;
      if (quality > score) {
        best = p;
        score = quality;
      }
    }
    if (!best) break;
    seen.add(normalize(best.name));
    chosen.push(
      at(
        best.name,
        best.metres,
        prefix + ((1 - prefix) * (best.metres - start)) / length,
      ),
    );
  }
  chosen.sort((a, b) => a.progress - b.progress);
  // Fill only unrepresented spans. These are pass-through points, never
  // scheduled stops or claims about a settlement.
  while (length > 0 && chosen.length < target) {
    let right = 1;
    for (let i = 2; i < chosen.length; i++) {
      if (
        chosen[i].metres - chosen[i - 1].metres >
        chosen[right].metres - chosen[right - 1].metres
      )
        right = i;
    }
    const metres = (chosen[right - 1].metres + chosen[right].metres) / 2;
    const offset = metres - start;
    const label =
      offset < 1000
        ? Math.round(offset) + ' m'
        : (offset / 1000).toFixed(1) + ' km';
    const marker = at(
      'Route · ' + label,
      metres,
      prefix + ((1 - prefix) * offset) / length,
    );
    marker.distanceMarker = true;
    chosen.splice(right, 0, marker);
  }
  // Retain the completed prefix when the remaining road is replaced.
  return reached.length ? [...reached, ...chosen.slice(1)] : chosen;
}

export function reachCities(
  cities: City[],
  metres: number,
  now: Date,
  arrived: boolean,
) {
  const events: string[] = [];
  for (const c of cities) {
    if (
      c.status === 'reached' ||
      (c.progress === 1 ? !arrived : c.metres > metres + 0.001)
    )
      continue;
    c.status = 'reached';
    c.reachedAt = now;
    if (c.progress > 0 && c.progress < 1) events.push('Reached ' + c.name);
  }
  return events;
}
