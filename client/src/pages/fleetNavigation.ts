import { useMemo } from 'react';
import { divIcon, CRS } from 'leaflet';
import type { FleetTruck } from '../services';

export type Point = [number, number];
export const tripKey = (s: FleetTruck) => s.tripId || s._id;
export const position = (s: FleetTruck): Point | undefined =>
  s.gps ? [s.gps.lat, s.gps.lng] : s.checkpoint;
export const colors = [
  '#386fa4',
  '#288578',
  '#98597e',
  '#ad7032',
  '#6a65a2',
  '#638043',
  '#ae5551',
  '#437e91',
];

// Project onto the closest nonzero segment in local east/north coordinates.
function bearing([lat, lng]: Point, points?: Point[]) {
  const scale = Math.cos((lat * Math.PI) / 180);
  let best = Infinity,
    heading = 0;
  for (let i = 1; points && i < points.length; i++) {
    const [a, b] = points[i - 1],
      [c, d] = points[i];
    const x = (lng - b) * scale,
      y = lat - a,
      dx = (d - b) * scale,
      dy = c - a;
    const length = dx * dx + dy * dy;
    if (!length) continue;
    const t = Math.max(0, Math.min(1, (x * dx + y * dy) / length));
    const distance = (x - t * dx) ** 2 + (y - t * dy) ** 2;
    if (distance <= best) {
      best = distance;
      heading = Math.round((Math.atan2(dx, dy) * 180) / Math.PI);
    }
  }
  return heading;
}

// Keep the true Leaflet position and offset only the icon for nearby vehicles.
export function offsets(zoom: number, items: FleetTruck[]) {
  const used = new Array<Point>(),
    result = new Map<string, Point>();
  for (const s of [...items].sort((a, b) =>
    tripKey(a).localeCompare(tripKey(b)),
  )) {
    const p = position(s);
    if (!p) continue;
    const { x, y } = CRS.EPSG3857.latLngToPoint({ lat: p[0], lng: p[1] }, zoom);
    for (let i = 0; ; i++) {
      const ring = Math.ceil((Math.sqrt(1 + (4 * i) / 3) - 1) / 2);
      const angle = ring
        ? ((i - 1 - 3 * ring * (ring - 1)) * Math.PI) / (3 * ring)
        : 0;
      const dx = Math.round(33 * ring * Math.cos(angle)),
        dy = Math.round(33 * ring * Math.sin(angle));
      if (
        used.some(([a, b]) => (a - x - dx) ** 2 + (b - y - dy) ** 2 < 30 ** 2)
      )
        continue;
      used.push([x + dx, y + dy]);
      result.set(tripKey(s), [dx, dy]);
      break;
    }
  }
  return result;
}

export function useArrow(
  point: Point,
  points: Point[] | undefined,
  color: string,
  kind: string,
  [x, y]: Point,
) {
  const [lat, lng] = point;
  const angle = useMemo(() => bearing([lat, lng], points), [lat, lng, points]);
  return useMemo(
    () =>
      divIcon({
        className: 'truck navigation ' + kind,
        iconSize: [30, 30],
        iconAnchor: [15 - x, 15 - y],
        popupAnchor: [x, y - 14],
        tooltipAnchor: [x, y - 15],
        html: `<svg viewBox="0 0 32 32" aria-hidden="true" style="transform:rotate(${angle}deg);color:${color}"><path d="M16 2 28 28 16 22 4 28Z" stroke="white" stroke-linejoin="round" stroke-width="2.5" fill="currentColor"/></svg>`,
      }),
    [angle, color, kind, x, y],
  );
}
