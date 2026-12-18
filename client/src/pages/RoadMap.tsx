import { lazy, Suspense } from 'react';
import { Navigation, Radio } from 'lucide-react';
import type { Shipment } from '../services';
import { Badge, Skeleton } from '@/components';

const MapView = lazy(() => import('./MapView'));
type Point = [number, number];

function distance(m: number) {
  return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(1) + ' km';
}

function Journey({
  value: e,
  preview,
}: {
  value: NonNullable<Shipment['estimate']>;
  preview: boolean;
}) {
  const done = e.remainingMetres === 0;
  const time = (iso: string) =>
    new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
    });

  return (
    <div
      className="journey rounded-xl border border-border/70 bg-muted/35 p-3.5 space-y-2.5"
      data-covered={e.coveredMetres}
    >
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Object.entries({
          'Total distance': distance(e.totalMetres),
          Covered: distance(e.coveredMetres),
          Remaining: distance(e.remainingMetres),
          'Current speed':
            (e.mode === 'default' || e.mode === 'route') &&
            e.coveredMetres > 0
              ? 'Measuring…'
              : e.currentKph.toFixed(1) + ' km/h',
        }).map(([key, value]) => (
          <div key={key} className="rounded-lg bg-card p-2.5 border border-border/60">
            <dt className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {key}
            </dt>
            <dd className="mt-0.5 font-display text-sm font-bold text-foreground tabular-nums">
              {value}
            </dd>
          </div>
        ))}
      </dl>

      {e.multiplier && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <Badge variant={e.paused ? 'warning' : done ? 'success' : 'info'}>
            {e.multiplier}× ·{' '}
            {e.paused
              ? 'Simulation paused'
              : done
                ? 'Route complete'
                : 'Simulation running'}
          </Badge>
          <span className="text-muted-foreground">
            Demo finish ·{' '}
            {e.paused
              ? 'Paused'
              : e.demoEndsAt
                ? time(e.demoEndsAt)
                : 'Pending'}
          </span>
        </div>
      )}

      {preview && (
        <strong className="block text-xs font-bold text-foreground">
          Estimated arrival · {time(e.arrival)}
        </strong>
      )}

      {!done && (
        <small className="block text-[11px] leading-relaxed text-muted-foreground">
          {e.mode === 'stopped'
            ? 'Stopped. Assumes travel resumes at '
            : e.mode === 'default'
              ? 'Default truck speed · '
              : e.mode === 'route'
                ? 'Road estimate · '
                : 'ETA speed · '}
          {e.estimatedKph.toFixed(1)} km/h.{' '}
          {e.coveredMetres === 0
            ? 'Assumes departure at ' + time(e.at) + '. '
            : ''}
          {!!e.stopMinutes && (
            <>Includes {Math.ceil(e.stopMinutes)} min for scheduled stops. </>
          )}
          {e.multiplier ? 'Simulated ETA calculated' : 'ETA calculated'}{' '}
          <time dateTime={e.at}>{time(e.at)}</time>. Arrival is an estimate.
          Delivery requires driver confirmation.
        </small>
      )}
    </div>
  );
}

export function RoadMap({
  id,
  state,
  shipment,
  cities,
  estimate = shipment?.estimate,
}: {
  id: string;
  state: string;
  shipment?: Shipment;
  cities?: Shipment['cities'];
  estimate?: Shipment['estimate'];
}) {
  return (
    <div className="road-panel rounded-2xl border border-border/80 bg-card/80 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <b className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-foreground">
          <Radio className="h-3.5 w-3.5 text-emerald-500" />
          {shipment && !shipment.cod?.routeState
            ? 'Checkpoint map'
            : 'Simulated GPS'}
        </b>
        <Badge variant="secondary">{shipment?.status ?? 'Order Placed'}</Badge>
      </div>
      {estimate && <Journey value={estimate} preview={!shipment} />}
      {state === 'ready' ? (
        <Suspense fallback={<Skeleton className="h-64 w-full rounded-xl" />}>
          <MapView id={id} cities={cities} shipment={shipment} />
        </Suspense>
      ) : (
        <p
          role="status"
          className="rounded-xl border border-border bg-muted/40 px-4 py-6 text-center text-xs text-muted-foreground"
        >
          {state === 'retry'
            ? 'OSRM route unavailable. Retrying automatically.'
            : 'Finding a driving route with OSRM…'}
        </p>
      )}
    </div>
  );
}

export function DropPoint({
  center,
  point,
  select,
}: {
  center: Point;
  point?: Point;
  select: (point: Point) => void;
}) {
  return (
    <div className="road-panel rounded-xl border border-border bg-muted/30 p-3 space-y-2">
      <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
        <Navigation className="h-3.5 w-3.5 text-signal" />
        <b>Delivery point</b>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {point
          ? 'Pin selected. Tap to adjust.'
          : 'Using the PIN area centre. Tap the map to refine.'}
      </p>
      <Suspense fallback={<Skeleton className="h-48 w-full rounded-xl" />}>
        <MapView center={center} point={point} select={select} />
      </Suspense>
    </div>
  );
}
