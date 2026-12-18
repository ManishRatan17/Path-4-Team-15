import { memo, useEffect, useRef } from 'react';
import { Polyline, useMapEvents } from 'react-leaflet';
import type { Polyline as Line } from 'leaflet';
import type { Point } from './fleetNavigation';
export const Road = memo(function Road({
  points,
  color,
  selected,
  dim,
}: {
  points: Point[];
  color: string;
  selected: boolean;
  dim: boolean;
}) {
  const line = useRef<Line>(null);
  useEffect(() => {
    if (selected) line.current?.bringToFront();
  }, [selected, points]);
  return (
    <Polyline
      ref={line}
      positions={points}
      interactive={false}
      pathOptions={{
        className: 'fleet-route',
        color,
        weight: selected ? 6 : 4,
        opacity: dim ? 0.23 : selected ? 1 : 0.79,
      }}
    />
  );
});

export function ZoomListener({ change }: { change: (zoom: number) => void }) {
  useMapEvents({ zoomend: (e) => change(e.target.getZoom()) });
  return null;
}
