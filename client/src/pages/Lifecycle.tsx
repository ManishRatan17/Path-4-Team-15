import type { Actor, Shipment } from '../services';
const stages = [
  'Order Placed',
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
  'Dispatched',
  'In Transit',
  'Out for Delivery',
  'Delivered',
];
export function Lifecycle({
  shipment,
  createdAt,
}: {
  shipment?: Shipment;
  createdAt: string;
}) {
  return (
    <ol className="lifecycle">
      {stages.map((stage) => {
        const at =
          stage === 'Order Placed'
            ? createdAt
            : shipment?.history.find((h) => h.label === stage)?.at;
        return (
          <li key={stage} className={at ? 'done' : ''}>
            <div className="row">
              <b>{stage}</b>
              <time>
                {at ? new Date(at).toLocaleString('en-IN') : 'Pending'}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
export function StageAction({
  item,
  actor,
  busy,
  update,
}: {
  item: Shipment;
  actor: Actor;
  busy: boolean;
  update: (body: unknown) => void;
}) {
  if (
    actor.role === 'delivery' &&
    item.driver === actor.id &&
    item.tripId &&
    item.status === 'Ready for Dispatch' &&
    item.itinerary?.some((t) => t.own && t.atStop && t.kind === 'pickup')
  ) {
    return (
      <button disabled={busy} onClick={() => update({ action: 'pickup' })}>
        Confirm pickup
      </button>
    );
  }
  if (
    item.cod?.routeState &&
    actor.role === 'delivery' &&
    (item.driver !== actor.id ||
      item.status !== 'Out for Delivery' ||
      item.gps?.progress !== 100)
  )
    return null;
  const next = item.stops[item.position + 1];
  const steps: Record<string, [string, string, string]> = {
    Confirmed: ['admin', 'process', 'Start processing'],
    Processing: ['admin', 'ready', 'Mark ready for dispatch'],
    'Ready for Dispatch': ['admin', 'confirmDispatch', 'Confirm dispatch'],
    Dispatched: ['delivery', 'transit', 'Start transit'],
    'In Transit':
      item.position < item.stops.length - 2
        ? ['delivery', 'reach', 'Reached ' + next]
        : ['delivery', 'out', 'Out for delivery'],
    'Out for Delivery': ['delivery', 'deliver', 'Confirm delivery'],
  };
  const step = steps[item.status];
  if (!step || actor.role !== step[0]) return null;
  return (
    <button
      disabled={busy}
      onClick={() =>
        update(
          step[1] === 'reach'
            ? { action: 'reach', city: next }
            : { action: step[1] },
        )
      }
    >
      {step[2]}
    </button>
  );
}

export function DriverStops({
  items,
  track,
}: {
  items: Shipment[];
  track: (id: string) => void;
}) {
  const active = items.filter(
    (s) =>
      s.tripId &&
      s.itinerary?.length &&
      !['Delivered', 'Cancelled'].includes(s.status),
  );
  const trip = active[0];
  if (!trip) return null;
  return (
    <section className="driver-stops" aria-label="Driver itinerary">
      <h3>Next stops</h3>
      <p>
        {trip.waiting ?? 'On the way'} · {active.length} active{' '}
        {active.length === 1 ? 'shipment' : 'shipments'}
      </p>
      <ol>
        {trip.itinerary!.map((stop, i) => {
          if (stop.done || stop.kind === 'via') return null;
          const item = active.find(
            (s) =>
              s.tripId === trip.tripId &&
              s.routeVersion === trip.routeVersion &&
              s.itinerary?.[i]?.own,
          );
          return (
            <li key={i}>
              <b>
                {stop.kind === 'pickup' ? 'Collect' : 'Deliver'} · {stop.label}
              </b>
              <span>
                {stop.atStop
                  ? 'At stop'
                  : 'ETA ' +
                    new Date(stop.eta).toLocaleString('en-IN', {
                      day: 'numeric',
                      month: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
              </span>
              {item && (
                <button onClick={() => track(item._id)}>Open {item._id}</button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
