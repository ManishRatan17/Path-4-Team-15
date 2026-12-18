import { RoadMap } from './RoadMap';
import { Lifecycle, StageAction } from './Lifecycle';
import type { Actor, Options, Shipment } from '../services';
const time = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });
export default function Tracking({
  item,
  actor,
  options,
  busy,
  update,
}: {
  item: Shipment;
  actor: Actor;
  options?: Options;
  busy: boolean;
  update: (body: unknown) => void;
}) {
  const { stops, position, status, history } = item;
  const awaiting = status === 'Out for Delivery' && item.gps?.progress === 100;
  const cities = item.cities;
  const currentCity = cities?.filter((c) => c.status === 'reached').at(-1);
  const nextCity = cities?.find((c) => c.status === 'pending');
  const next = stops[position + 1];
  const progress =
    item.gps?.progress ?? Math.round((position * 100) / (stops.length - 1));
  return (
    <article>
      <div className="row">
        <h2>
          {stops[0]} → {stops.at(-1)}
        </h2>
        <strong className="badge">
          {item.receivedAt ? 'Received' : status}
        </strong>
      </div>
      <code>{item._id}</code>
      {item.cod && (
        <div className="advice">
          <b>
            {item.cod.company} / COD INR{' '}
            {item.cod.total.toLocaleString('en-IN')}
          </b>
          <p>
            {item.cod.id} /{' '}
            {item.cod.lines.map((l) => l.sku + ' x ' + l.quantity).join(', ')}
          </p>
          <p>
            {item.cod.contact} / {item.cod.phone}
          </p>
          <p>
            {item.cod.address} {item.cod.pin}
          </p>
        </div>
      )}
      {!item.cod?.routeState &&
        status !== 'Cancelled' &&
        ['Mumbai', 'Sriperumbudur'].includes(stops.at(-1)!) && (
          <RoadMap id={stops.at(-1)!} state="ready" shipment={item} />
        )}
      {item.cod?.routeState && status !== 'Cancelled' && (
        <RoadMap id={item.cod.id} state={item.cod.routeState} shipment={item} />
      )}
      {item.deadline && <p>Delivery deadline · {time(item.deadline)}</p>}
      {item.itinerary && (
        <>
          <h3>Shared trip stops</h3>
          {item.waiting && status !== 'Delivered' && (
            <p className="advice">{item.waiting}</p>
          )}
          <ol>
            {item.itinerary.map((t, i) => (
              <li key={i} className={t.done ? 'done' : ''}>
                {t.kind === 'drop'
                  ? 'Delivery'
                  : t.kind === 'pickup'
                    ? 'Pickup'
                    : 'Checkpoint'}{' '}
                · {t.label} {t.own && <b>· This shipment</b>} ·{' '}
                {t.done ? 'Completed' : time(t.eta)}
              </li>
            ))}
          </ol>
        </>
      )}
      {item.sku && (
        <b>
          {item.transfer ? 'Warehouse transfer' : 'Customer order'} / {item.sku}{' '}
          / {item.quantity} reams
        </b>
      )}
      {item.transfer && status === 'Delivered' && !item.receivedAt && (
        <div className="advice">
          <p>
            Awaiting receipt at {stops.at(-1)}. Confirm only after counting the
            delivery.
          </p>
          {actor.role === 'admin' && (
            <button
              disabled={busy}
              onClick={() => update({ action: 'receive' })}
            >
              Confirm warehouse receipt
            </button>
          )}
        </div>
      )}
      {options && (
        <p>
          {item.transfer
            ? stops.at(-1) + ' warehouse'
            : options.people.find((p) => p._id === item.customer)?.name}{' '}
          ·{' '}
          {options.people.find((p) => p._id === item.driver)?.name ??
            'Unassigned'}
        </p>
      )}
      <section>
        <div>
          <small>Current checkpoint</small>
          {cities?.length
            ? (currentCity?.name ?? 'Awaiting pickup')
            : (item.itinerary?.filter((t) => t.done).at(-1)?.label ??
              stops[position])}
        </div>
        <div>
          <small>Next checkpoint</small>
          {cities?.length
            ? (nextCity?.name ?? 'End of route')
            : (item.itinerary?.find((t) => !t.done)?.label ??
              next ??
              'End of route')}
        </div>
        <div>
          <small>
            {status === 'Delivered'
              ? 'Delivered at'
              : awaiting
                ? 'Simulated arrival'
                : item.estimate?.multiplier
                  ? 'Simulated ETA'
                  : 'Estimated arrival'}
          </small>
          {time(
            status === 'Delivered'
              ? history[
                  item.receivedAt ? history.length - 2 : history.length - 1
                ].at
              : (item.estimate?.arrival ?? item.eta),
          )}
        </div>
      </section>
      {awaiting && (
        <p className="advice" role="status">
          Route complete. Awaiting confirmation from the assigned delivery
          person.
        </p>
      )}
      {options && status === 'Created' && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault();
            update({
              action: 'assign',
              driver: new FormData(e.currentTarget).get('driver'),
            });
          }}
        >
          <select
            name="driver"
            required
            aria-label="Delivery person"
            defaultValue=""
          >
            <option disabled value="">
              Select delivery person
            </option>
            {options.people
              .filter((p) => p.role === 'delivery')
              .map((p) => (
                <option value={p._id} key={p._id}>
                  {p.name}
                </option>
              ))}
          </select>
          <button disabled={busy}>Assign</button>
        </form>
      )}
      {item.cod?.origin ? (
        <>
          <StageAction item={item} actor={actor} busy={busy} update={update} />
          <h3>Order timeline</h3>
          <Lifecycle shipment={item} createdAt={history[0].at} />
        </>
      ) : (
        actor.role === 'delivery' &&
        status !== 'Cancelled' &&
        status !== 'Delivered' && (
          <button
            disabled={busy}
            onClick={() =>
              update(
                status === 'Assigned'
                  ? { action: 'dispatch' }
                  : next
                    ? { action: 'reach', city: next }
                    : { action: 'deliver' },
              )
            }
          >
            {status === 'Assigned'
              ? 'Start transit'
              : next
                ? 'Reached ' + next
                : 'Confirm delivery'}
          </button>
        )
      )}
      <div className="row">
        <h3>Route progress</h3>
        <b>{progress}%</b>
      </div>
      <progress value={progress} max="100" />
      {cities?.length ? (
        <>
          <h3>Route checkpoints</h3>
          {cities.some((c) => c.distanceMarker) && (
            <small>
              Distance markers show road progress where a place name is
              unavailable.
            </small>
          )}
          <ol aria-label="Route checkpoints">
            {cities.map((c, i) => (
              <li key={i} className={c.reachedAt ? 'done' : ''}>
                <b>{c.name}</b> ·{' '}
                {c.reachedAt ? (
                  <time dateTime={c.reachedAt}>
                    Reached {time(c.reachedAt)}
                  </time>
                ) : nextCity === c ? (
                  'Next'
                ) : (
                  'Pending'
                )}
              </li>
            ))}
          </ol>
          {cities.length > 2 && (
            <small>
              City data ©{' '}
              <a href="https://www.openstreetmap.org/copyright">
                OpenStreetMap contributors
              </a>
            </small>
          )}
        </>
      ) : (
        !item.itinerary && (
          <ol>
            {stops.map((city, i) => (
              <li key={city} className={i <= position ? 'done' : ''}>
                {city}
                {i === position && <b> · Current</b>}
              </li>
            ))}
          </ol>
        )
      )}
      <h3>Tracking history</h3>
      {[...history].reverse().map((event, i) => (
        <div className="event row" key={i}>
          {event.label}
          <time>{time(event.at)}</time>
        </div>
      ))}
    </article>
  );
}
