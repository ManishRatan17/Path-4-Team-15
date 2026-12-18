import { type ComponentProps, useEffect, useRef, useState } from 'react';
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapContainer, Marker, Popup, Tooltip, useMap } from 'react-leaflet';
import { latLngBounds, type Marker as LeafletMarker } from 'leaflet';
import { Scan } from 'lucide-react';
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
      map.fitBounds(bounds, { padding: [50, 60], maxZoom: 13, animate: false });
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
      // An in-flight snapshot must not roll back a newer socket fix.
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
    `hsl(${(keys.indexOf(tripKey(s)) * 137.5) % 360},34%,43%)`;
  const stale = items.filter((s) => signal(s, now) === 'Stale GPS').length;
  function show(s: FleetTruck) {
    const marker = markers.current.get(tripKey(s));
    if (!marker) return track(s._id);
    chart.current?.scrollIntoView({ block: 'nearest' });
    marker.openPopup();
  }
  return (
    <div className="fleet">
      <div className="row">
        <h1>Live fleet</h1>
        <button
          className="fleet-fit"
          onClick={() => {
            markers.current.get(selected)?.closePopup();
            select('');
            fit((n) => n + 1);
          }}
        >
          <Scan size={17} />
          Fit all trucks
        </button>
      </div>
      <SimulationControls live={live} />
      {fleet.error && (
        <p role="alert">
          {fleet.error.message}{' '}
          <button onClick={() => fleet.refetch()}>Retry</button>
        </p>
      )}
      <div className="fleet-layout">
        <div className="fleet-panel">
          <div className="row">
            <h2>On the road</h2>
            <b className="badge">{items.length} active</b>
          </div>
          {stale > 0 && (
            <p className="warning">
              {stale} stale GPS {stale === 1 ? 'signal' : 'signals'}
            </p>
          )}
          {fleet.isPending ? (
            <p>Loading positions…</p>
          ) : (
            !items.length &&
            !fleet.error && (
              <p>No active shipments. Trucks appear here after dispatch.</p>
            )
          )}
          {items.map((s) => (
            <button
              className="fleet-card"
              key={tripKey(s)}
              aria-pressed={selected === tripKey(s)}
              onClick={() => show(s)}
            >
              <b>
                <i className="route-chip" style={{ background: color(s) }} />
                {s.origin} → {s.destination}
              </b>
              <code>{tripKey(s)}</code>
              {(!s.routeReady ||
                byKey.get(roadKey(s))?.isError ||
                byKey.get(roadKey(s))?.data?.points.length === 0) && (
                <span className="late">Route unavailable</span>
              )}
              {s.tripId && (
                <span>Shared trip · {s.members?.length} active orders</span>
              )}
              <span>
                {s.driverName} · {s.status}
              </span>
              <strong className={signal(s, now) === 'Stale GPS' ? 'late' : ''}>
                {!position(s)
                  ? 'Location unavailable'
                  : signal(s, now) === 'Tracking'
                    ? source(s)
                    : signal(s, now)}
              </strong>
            </button>
          ))}
        </div>
        <div className="fleet-chart" ref={chart}>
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
                  <Popup maxWidth={245} minWidth={195} keepInView>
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
                            .map((t, i) => (
                              <div key={i}>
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
          <div className="fleet-key">
            <span>GPS position</span>
            <span>Manual checkpoint</span>
            <span>Stale GPS</span>
          </div>
        </div>
      </div>
    </div>
  );
}
