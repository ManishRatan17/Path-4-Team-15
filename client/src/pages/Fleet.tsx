import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapContainer, Marker, Popup, Tooltip, useMap } from 'react-leaflet';
import { latLngBounds, type Marker as LeafletMarker } from 'leaflet';
import { Clock, Navigation, Scan, Truck, User } from 'lucide-react';
import { api, type FleetTruck } from '../services';
import { SimulationControls } from './SimulationControls';
import { Base } from './MapView';
import { TripStops } from './TripStops';
import { roadOptions } from './useRoad';
import {
  position,
  tripKey,
  colors,
  offsets,
  useArrow,
  type Point,
} from './fleetNavigation';
import { ZoomListener, Road } from './FleetLayers';
import { Badge, Button, Card, CardSkeleton, StatusPill } from '@/components';
import { cn } from '@/lib/utils';
import './fleet.css';

const india: Point = [22.5, 79];
const time = (value?: string) =>
  value
    ? new Date(value).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Unavailable';

function signal(s: FleetTruck, now: number) {
  if (s.source === 'checkpoint') return 'Manual checkpoint';
  if (s.gps?.progress === 100) return 'Awaiting confirmation';
  if (s.waiting) return s.waiting;
  if (s.estimate?.paused) return 'Simulation paused';
  if (now - Date.parse(s.gps?.at ?? s.dispatchedAt ?? '') > s.staleAfterMs)
    return 'Stale GPS';
  return s.gps ? 'Tracking' : 'Awaiting GPS';
}

function source(s: FleetTruck) {
  return s.source === 'simulated'
    ? 'Simulated GPS'
    : s.source === 'real'
      ? 'Device GPS'
      : 'Manual checkpoint';
}

function roadsStops(s: FleetTruck, points?: Point[]) {
  if (!points?.length) return;
  return [
    { label: s.origin, kind: 'pickup', point: points[0], done: true, eta: '' },
    {
      label: s.destination,
      kind: 'drop',
      point: points[points.length - 1],
      done: false,
      eta: s.eta,
    },
  ];
}

function Vehicle({
  point,
  points,
  color,
  kind,
  offset,
  markerRef,
  ...props
}: Omit<ComponentProps<typeof Marker>, 'position' | 'icon'> & {
  point: Point;
  points?: Point[];
  color: string;
  kind: string;
  offset: Point;
  markerRef: (node: LeafletMarker | null) => void;
}) {
  const icon = useArrow(point, points, color, kind, offset);
  return <Marker ref={markerRef} {...props} position={point} icon={icon} />;
}

function Bounds({
  items,
  roads,
  reset,
}: {
  items: FleetTruck[];
  roads: (Point[] | undefined)[];
  reset: number;
}) {
  const map = useMap();
  const last = useRef('');
  useEffect(() => {
    const key =
      reset +
      ':' +
      items
        .map((s, i) =>
          [tripKey(s), s.routeVersion, roads[i]?.length, !!position(s)].join(
            '/',
          ),
        )
        .sort()
        .join(',');
    if (last.current === key) return;
    last.current = key;
    const bounds = latLngBounds([]);
    items.forEach((s, i) => {
      const p = position(s);
      if (p) bounds.extend(p);
      if (roads[i]?.length) bounds.extend(latLngBounds(roads[i]!));
    });
    if (bounds.isValid())
      map.fitBounds(bounds, {
        padding: [50, 60],
        maxZoom: 13,
        animate: false,
      });
    else
      map.fitBounds(
        [
          [7, 68],
          [37, 98],
        ],
        { padding: [10, 10], animate: false },
      );
  }, [map, items, roads, reset]);
  return null;
}

export default function Fleet({
  live,
  track,
}: {
  live: boolean;
  track: (id: string) => void;
}) {
  const cache = useQueryClient();
  const fleet = useQuery({
    queryKey: ['shipments', 'fleet'],
    queryFn: async () => {
      const snapshot = await api<FleetTruck[]>('/shipments/fleet');
      const current = new Map(
        cache
          .getQueryData<FleetTruck[]>(['shipments', 'fleet'])
          ?.map((s) => [s._id, s]),
      );
      return snapshot.map((s) => {
        const latest = current.get(s._id);
        return latest?.gps && latest.gps.step > (s.gps?.step ?? 0)
          ? {
              ...s,
              gps: latest.gps,
              estimate: latest.estimate,
              eta: latest.eta,
            }
          : s;
      });
    },
    refetchInterval: live ? false : 5000,
  });

  const [selected, select] = useState('');
  const [reset, fit] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const chart = useRef<HTMLDivElement>(null);
  const markers = useRef(new Map<string, LeafletMarker>());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(timer);
  }, []);

  const items = fleet.data ?? [];
  const [zoom, setZoom] = useState(4);
  const shifts = offsets(zoom, items);
  const active = items.find((s) => tripKey(s) === selected);
  const roadKey = (s: FleetTruck) =>
    s.orderId ? 'order/' + s.orderId : 'manual/' + s.destination;

  const requests = [
    ...new Map(
      items.filter((s) => s.routeReady).map((s) => [roadKey(s), s]),
    ).values(),
  ];
  const results = useQueries({
    queries: requests.map((s) => ({
      ...roadOptions(s.orderId ?? s.destination, !s.orderId, s.routeVersion),
      refetchInterval: (q: { state: { data?: { points: Point[] } } }) =>
        q.state.data?.points.length ? false : 60000,
    })),
  });

  const byKey = new Map(requests.map((s, i) => [roadKey(s), results[i]]));
  const roads = items.map((s) => byKey.get(roadKey(s))?.data?.points);
  const keys = items.map(tripKey).sort();
  const color = (s: FleetTruck) =>
    colors[keys.indexOf(tripKey(s))] ??
    `hsl(${(keys.indexOf(tripKey(s)) * 137.5) % 360},55%,48%)`;
  const stale = items.filter((s) => signal(s, now) === 'Stale GPS').length;

  function show(s: FleetTruck) {
    const marker = markers.current.get(tripKey(s));
    if (!marker) return track(s._id);
    chart.current?.scrollIntoView({ block: 'nearest' });
    marker.openPopup();
  }

  return (
    <div className="fleet space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            Live fleet
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Click any vehicle to inspect telemetry, route polyline, and stops.
          </p>
        </div>
        <Button
          variant="outline"
          className="fleet-fit"
          onClick={() => {
            markers.current.get(selected)?.closePopup();
            select('');
            fit((n) => n + 1);
          }}
        >
          <Scan className="h-4 w-4" />
          Fit all trucks
        </Button>
      </div>

      <SimulationControls live={live} />

      {fleet.error && (
        <p
          role="alert"
          className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          <span>{fleet.error.message}</span>
          <Button size="sm" variant="outline" onClick={() => fleet.refetch()}>
            Retry
          </Button>
        </p>
      )}

      {/* Full-Width Map + Floating Truck List Panel */}
      <div className="relative overflow-hidden rounded-2xl border border-border/80 bg-card shadow-card">
        {/* Map Canvas */}
        <div className="fleet-chart relative" ref={chart}>
          <MapContainer
            className="road-map fleet-map"
            center={india}
            zoom={4}
            scrollWheelZoom={false}
          >
            <Base />
            <ZoomListener change={setZoom} />
            <Bounds items={items} roads={roads} reset={reset} />
            {items.map((s, i) =>
              roads[i]?.length ? (
                <Road
                  key={tripKey(s)}
                  points={roads[i]!}
                  color={color(s)}
                  selected={active === s}
                  dim={!!active && active !== s}
                />
              ) : null,
            )}
            {active && (
              <TripStops
                stops={
                  active.itinerary ??
                  roadsStops(active, byKey.get(roadKey(active))?.data?.points)
                }
              />
            )}
            {items.map((s, i) => {
              const point = position(s);
              if (!point) return null;
              const state = signal(s, now);
              return (
                <Vehicle
                  key={tripKey(s)}
                  title={s._id}
                  point={point}
                  points={roads[i]}
                  offset={shifts.get(tripKey(s)) ?? [0, 0]}
                  color={color(s)}
                  kind={
                    state === 'Stale GPS'
                      ? 'stale'
                      : s.source === 'checkpoint'
                        ? 'checkpoint'
                        : ''
                  }
                  markerRef={(node) => {
                    if (node) markers.current.set(tripKey(s), node);
                    else markers.current.delete(tripKey(s));
                  }}
                  zIndexOffset={selected === tripKey(s) ? 1000 : 0}
                  eventHandlers={{
                    popupopen: () => select(tripKey(s)),
                    popupclose: () =>
                      select((current) =>
                        current === tripKey(s) ? '' : current,
                      ),
                  }}
                >
                  <Tooltip direction="top" className="fleet-tip">
                    <b>{tripKey(s)}</b>
                    <br />
                    {s.destination} · {s.status}
                    <br />
                    ETA{' '}
                    {s.gps?.progress === 100
                      ? 'Arrived'
                      : time(s.estimate?.arrival ?? s.eta)}
                  </Tooltip>
                  <Popup maxWidth={255} minWidth={205} keepInView>
                    <div className="fleet-info" data-step={s.gps?.step ?? 0}>
                      <b>
                        {s.origin} → {s.destination}
                      </b>
                      {s.tripId && <code>Trip {s.tripId}</code>}
                      <code>{s._id}</code>
                      <dl>
                        <dt>Location</dt>
                        <dd>{point.map((n) => n.toFixed(4)).join(', ')}</dd>
                        <dt>Progress</dt>
                        <dd>
                          {s.gps
                            ? Number(s.gps.progress.toFixed(1)) + '%'
                            : s.progress + '%'}
                        </dd>
                        <dt>Driver</dt>
                        <dd>{s.driverName}</dd>
                        <dt>Dispatched</dt>
                        <dd>{time(s.dispatchedAt)}</dd>
                        <dt>Status</dt>
                        <dd>{s.status}</dd>
                        <dt>
                          {s.estimate?.multiplier ? 'Simulated ETA' : 'ETA'}
                        </dt>
                        <dd data-eta={s.estimate?.arrival ?? s.eta}>
                          {s.gps?.progress === 100
                            ? 'Arrived'
                            : time(s.estimate?.arrival ?? s.eta)}
                        </dd>
                        {s.estimate?.multiplier && (
                          <>
                            <dt>Demo finish</dt>
                            <dd>
                              {s.estimate.paused
                                ? 'Paused'
                                : time(s.estimate.demoEndsAt ?? undefined)}
                            </dd>
                          </>
                        )}
                      </dl>
                      <strong className={state === 'Stale GPS' ? 'late' : ''}>
                        {source(s)}
                        {s.source !== 'checkpoint' && state !== 'Tracking'
                          ? ' · ' + state
                          : ''}
                      </strong>
                      {s.gps && <div>Last fix · {time(s.gps.at)}</div>}
                      {s.itinerary && (
                        <div style={{ maxHeight: 90, overflowY: 'auto' }}>
                          {s.itinerary
                            .filter((t) => !t.done)
                            .map((t, idx) => (
                              <div key={idx}>
                                {t.kind === 'drop'
                                  ? 'Deliver'
                                  : t.kind === 'pickup'
                                    ? 'Collect'
                                    : 'Via'}{' '}
                                · {t.label}
                              </div>
                            ))}
                          {s.members
                            ?.filter((m) => m.id !== s._id)
                            .map((m) => (
                              <button key={m.id} onClick={() => track(m.id)}>
                                {m.id} · {m.destination}
                              </button>
                            ))}
                        </div>
                      )}
                      <button onClick={() => track(s._id)}>
                        View Full Tracking
                      </button>
                    </div>
                  </Popup>
                </Vehicle>
              );
            })}
          </MapContainer>

          {/* Floating Glassmorphic Truck List Panel on Desktop / Stacked Below on Mobile */}
          <Card className="fleet-panel lg:absolute lg:left-4 lg:top-4 lg:bottom-12 lg:z-[400] lg:w-80 lg:bg-card/92 lg:backdrop-blur-md lg:shadow-elevated flex flex-col border-t lg:border rounded-none lg:rounded-xl">
            <div className="flex items-center justify-between border-b border-border/70 px-4 py-3">
              <div className="flex items-center gap-2">
                <Truck className="h-4 w-4 text-signal" />
                <h2 className="font-display text-sm font-bold">On the road</h2>
              </div>
              <Badge variant="info">{items.length} active</Badge>
            </div>

            {stale > 0 && (
              <p className="mx-3 mt-2 rounded-lg bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                {stale} stale GPS {stale === 1 ? 'signal' : 'signals'}
              </p>
            )}

            <div className="flex-1 space-y-2.5 overflow-y-auto p-3 max-h-[340px] lg:max-h-none">
              {fleet.isPending ? (
                <div className="space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Loading positions…
                  </p>
                  <CardSkeleton lines={2} />
                </div>
              ) : (
                !items.length &&
                !fleet.error && (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    No active shipments. Trucks appear here after dispatch.
                  </p>
                )
              )}

              {items.map((s) => {
                const isSelected = selected === tripKey(s);
                const sig = signal(s, now);
                const pct = Math.round(s.gps?.progress ?? s.progress ?? 0);
                const routeUnavailable =
                  !s.routeReady ||
                  byKey.get(roadKey(s))?.isError ||
                  byKey.get(roadKey(s))?.data?.points.length === 0;
                return (
                  <button
                    key={tripKey(s)}
                    type="button"
                    className={cn(
                      'fleet-card w-full rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring space-y-2',
                      isSelected
                        ? 'border-signal bg-amber-50/80 shadow-sm dark:bg-amber-950/40'
                        : 'border-border/80 bg-background/70 hover:bg-muted/70',
                    )}
                    aria-pressed={isSelected}
                    onClick={() => show(s)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <b className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                        <i
                          className="route-chip"
                          style={{ background: color(s) }}
                        />
                        <span>
                          {s.origin} → {s.destination}
                        </span>
                      </b>
                      <span className="font-mono text-[11px] font-bold text-foreground tabular-nums">
                        {pct}%
                      </span>
                    </div>

                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${Math.max(5, pct)}%`,
                          backgroundColor: color(s),
                        }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                      <span className="inline-flex items-center gap-1">
                        <User className="h-3 w-3" />
                        {s.driverName}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {s.gps?.progress === 100
                          ? 'Arrived'
                          : time(s.estimate?.arrival ?? s.eta)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <code className="truncate font-mono text-[10px] text-muted-foreground">
                        {tripKey(s)}
                      </code>
                      <StatusPill
                        status={
                          !position(s)
                            ? 'Location unavailable'
                            : sig === 'Tracking'
                              ? source(s)
                              : sig
                        }
                        pulse={sig === 'Tracking'}
                      />
                    </div>

                    {s.tripId && (
                      <div className="text-[11px] font-medium text-blue-700 dark:text-blue-300">
                        Shared trip · {s.members?.length} active orders
                      </div>
                    )}
                    {routeUnavailable && (
                      <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                        Route unavailable
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </Card>

          {/* Bottom Map Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 bg-muted/40 px-4 py-2.5 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                GPS position
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-500" />
                Manual checkpoint
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-600" />
                Stale GPS
              </span>
            </div>
            <span className="inline-flex items-center gap-1 text-[11px]">
              <Navigation className="h-3 w-3 text-signal" />
              Markers rotate toward route bearing
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
