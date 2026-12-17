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
  const next = stops[position + 1];
  const progress = Math.round((position * 100) / (stops.length - 1));
  return (
    <article>
      <div className="row">
        <h2>Bengaluru → {stops.at(-1)}</h2>
        <strong className="badge">
          {item.receivedAt ? 'Received' : status}
        </strong>
      </div>
      <code>{item._id}</code>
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
          {stops[position]}
        </div>
        <div>
          <small>Next checkpoint</small>
          {next ?? 'End of route'}
        </div>
        <div>
          <small>{status === 'Delivered' ? 'Delivered at' : 'ETA'}</small>
          {time(
            status === 'Delivered'
              ? history[
                  item.receivedAt ? history.length - 2 : history.length - 1
                ].at
              : item.eta,
          )}
        </div>
      </section>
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
      {actor.role === 'delivery' && status !== 'Delivered' && (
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
      )}
      <div className="row">
        <h3>Route progress</h3>
        <b>{progress}%</b>
      </div>
      <progress value={progress} max="100" />
      <ol>
        {stops.map((city, i) => (
          <li key={city} className={i <= position ? 'done' : ''}>
            {city}
            {i === position && <b> · Current</b>}
          </li>
        ))}
      </ol>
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
