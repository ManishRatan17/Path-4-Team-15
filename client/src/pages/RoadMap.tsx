import { lazy, Suspense } from 'react';
import type { Shipment } from '../services';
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
    <div className="journey" data-covered={e.coveredMetres}>
      <dl>
        {Object.entries({
          'Total distance': distance(e.totalMetres),
          Covered: distance(e.coveredMetres),
          Remaining: distance(e.remainingMetres),
          'Current speed':
            (e.mode === 'default' || e.mode === 'route') && e.coveredMetres > 0
              ? 'Measuring…'
              : e.currentKph.toFixed(1) + ' km/h',
        }).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {e.multiplier && (
        <div className="row">
          <strong>
            {e.multiplier}× ·{' '}
            {e.paused
              ? 'Simulation paused'
              : done
                ? 'Route complete'
                : 'Simulation running'}
          </strong>
          <span>
            Demo finish ·{' '}
            {e.paused
              ? 'Paused'
              : e.demoEndsAt
                ? time(e.demoEndsAt)
                : 'Pending'}
          </span>
        </div>
      )}
      {preview && <strong>Estimated arrival · {time(e.arrival)}</strong>}
      {!done && (
        <small>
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
    <div className="road-panel">
      <div className="row">
        <b>
          {shipment && !shipment.cod?.routeState
            ? 'Checkpoint map'
            : 'Simulated GPS'}
        </b>
        <small>{shipment?.status ?? 'Order Placed'}</small>
      </div>
      {estimate && <Journey value={estimate} preview={!shipment} />}
      {state === 'ready' ? (
        <Suspense fallback={<p>Loading map…</p>}>
          <MapView id={id} cities={cities} shipment={shipment} />
        </Suspense>
      ) : (
        <p role="status">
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
    <div className="road-panel">
      <b>Delivery point</b>
      <p>
        {point
          ? 'Pin selected. Tap to adjust.'
          : 'Using the PIN area centre. Tap the map to refine.'}
      </p>
      <Suspense fallback={<p>Loading map…</p>}>
        <MapView center={center} point={point} select={select} />
      </Suspense>
    </div>
  );
}
