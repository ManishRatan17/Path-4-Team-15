import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  BarChart,
  Bar,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import { api, type Shipment } from '../services';

export type Row = {
  site: string;
  sku: string;
  gsm: number;
  price: number;
  size: string;
  version: number;
  day: string;
  simulated: boolean;
  available: number;
  reserved: number;
  onHand: number;
  incoming: number;
  transit: number;
  week: number;
  fortnight: number;
  daily: number;
  safety: number;
  reorder: number;
  lead: number;
  coverage: number | null;
  stockout: string | null;
  daysToOrder: number | null;
  risk: string;
  quantity: number;
  needed: number;
  source: string | null;
  surplus: number;
  pending: { id: string; status: string; eta: string } | null;
  demand: { date: string; quantity: number }[];
  movements: {
    at: string;
    actor: string;
    kind: string;
    quantity: number;
    reference?: string;
    simulated?: boolean;
  }[];
};
const place = (site: string) =>
  site === 'Sriperumbudur' ? 'Chennai · Sriperumbudur' : site;
const alert = (r: Row) => ['Critical', 'Low stock'].includes(r.risk);
const key = (r: Row) => r.site + r.sku;
const format = (date: string) =>
  new Date(date).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
function WarehouseSettings({ row }: { row: Row }) {
  const cache = useQueryClient();
  const save = useMutation({
    mutationFn: (lead: number) =>
      api('/warehouses/' + row.site, 'PATCH', { lead }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['inventory'] }),
  });
  return (
    <details>
      <summary>Warehouse settings</summary>
      <form
        className="movement"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(Number(new FormData(e.currentTarget).get('lead')));
        }}
      >
        <label>
          {place(row.site)} lead time for all products (days)
          <input
            type="number"
            min="1"
            max="90"
            defaultValue={row.lead}
            required
            name="lead"
          />
        </label>
        <button disabled={save.isPending}>Save lead time</button>
        {save.error && <p role="alert">{save.error.message}</p>}
      </form>
    </details>
  );
}
function Price({ row }: { row: Row }) {
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: (price: number) =>
      api('/orders/catalog/' + row.sku, 'PATCH', { price }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['inventory'] }),
  });
  return (
    <form
      className="movement"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate(Number(new FormData(e.currentTarget).get('price')));
      }}
    >
      <label>
        Shop price per ream (INR)
        <input
          name="price"
          type="number"
          required
          min="1"
          max="100000"
          defaultValue={row.price}
        />
      </label>
      <button disabled={mutation.isPending}>Save price</button>
      {mutation.error && <p role="alert">{mutation.error.message}</p>}
    </form>
  );
}
export default function Inventory({
  rows,
  track,
}: {
  rows: Row[];
  track: (id: string) => void;
}) {
  const [filter, setFilter] = useState('');
  const [selected, select] = useState('');
  const cache = useQueryClient();
  const edit = useMutation({
    mutationFn: (body: unknown) =>
      api<{ shipment?: Shipment }>('/inventory', 'POST', body),
    onSuccess: ({ shipment }) => {
      if (shipment) track(shipment._id);
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ['inventory'] }),
  });
  const visible = rows
    .filter((r) => !filter || filter === r.site)
    .sort(
      (a, b) =>
        Number(alert(b)) - Number(alert(a)) ||
        (a.coverage ?? Infinity) - (b.coverage ?? Infinity),
    );
  const row = visible.find((r) => key(r) === selected) ?? visible[0];
  const alerts = visible.filter(alert);
  const choose = (r: Row) => {
    select(key(r));
    edit.reset();
  };
  return (
    <div className="inventory">
      <div className="row">
        <h1>Inventory predictor</h1>
        <select
          aria-label="Warehouse"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            select('');
            edit.reset();
          }}
        >
          <option value="">All warehouses</option>
          {[...new Set(rows.map((r) => r.site))].map((s) => (
            <option key={s} value={s}>
              {place(s)}
            </option>
          ))}
        </select>
      </div>
      <p>
        Quantities in reams · Dates in IST{' '}
        {rows.some((r) => r.simulated) &&
          '· Includes simulated opening stock and demand'}
      </p>
      <div className="warnings" aria-live="polite">
        <b>{alerts.length} shortage alerts</b>
        {alerts.map((r) => (
          <button key={key(r)} onClick={() => choose(r)}>
            {place(r.site)} · {r.sku} · {r.risk}
          </button>
        ))}
      </div>
      {row && (
        <>
          <div className="stock-layout">
            <aside>
              {visible.map((r) => (
                <button
                  key={key(r)}
                  className={key(row) === key(r) ? 'active' : ''}
                  onClick={() => choose(r)}
                >
                  <b>{place(r.site)}</b>
                  <div className="row">
                    {r.size} · {r.gsm} GSM <strong>{r.available} free</strong>
                  </div>
                  <span>{r.pending ? 'Incoming · ' + r.incoming : r.risk}</span>
                </button>
              ))}
            </aside>
            <article key={key(row)}>
              <div className="row">
                <h2>
                  {place(row.site)} · {row.size} {row.gsm} GSM
                </h2>
                <strong className={alert(row) ? 'warning' : 'badge'}>
                  {row.risk}
                </strong>
              </div>
              <section>
                {Object.entries({
                  'On hand': row.onHand,
                  Available: row.available,
                  Reserved: row.reserved,
                  Incoming: row.incoming,
                  'In transit': row.transit,
                }).map(([label, n]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{n}</strong>
                  </div>
                ))}
              </section>
              <p>
                Available excludes reservations. Incoming includes dispatched
                stock until receipt.
              </p>
              <div className="advice">
                {row.pending ? (
                  <>
                    <h3>
                      {row.incoming} reams from Bengaluru · {row.pending.status}
                    </h3>
                    <p>
                      ETA {format(row.pending.eta)} ·{' '}
                      {row.pending.status === 'Delivered'
                        ? 'Awaiting warehouse receipt'
                        : 'Transfer pending'}
                      {row.needed > 0
                        ? ' · Further shortage of ' + row.needed + ' reams'
                        : ''}
                    </p>
                    <button onClick={() => track(row.pending!.id)}>
                      Open transfer
                    </button>
                  </>
                ) : row.needed > 0 ? (
                  <>
                    <h3>Reorder now · {row.needed} reams needed</h3>
                    <p>
                      Target {row.needed + row.available} reams for lead time,
                      two safety days and a week of sales.{' '}
                      {row.site !== 'Bengaluru'
                        ? 'Bengaluru can spare ' +
                          row.surplus +
                          ' reams above its reorder point.'
                        : 'Arrange mill production or supplier replenishment.'}
                    </p>
                    {row.quantity > 0 ? (
                      <button
                        disabled={edit.isPending}
                        onClick={() =>
                          edit.mutate({
                            action: 'approve',
                            site: row.site,
                            sku: row.sku,
                            day: row.day,
                            version: row.version,
                            quantity: row.quantity,
                          })
                        }
                      >
                        Approve {row.quantity} reams from {row.source}
                      </button>
                    ) : (
                      row.site !== 'Bengaluru' && (
                        <p>No transferable surplus. Arrange external supply.</p>
                      )
                    )}
                  </>
                ) : (
                  <h3>
                    {row.daysToOrder === null
                      ? 'No reorder date yet'
                      : row.daysToOrder === 0
                        ? 'Review stock today'
                        : 'Reorder in ' + row.daysToOrder + ' days'}
                  </h3>
                )}
              </div>
              <div className="metrics">
                <div>
                  <small>Cover today</small>
                  {row.coverage === null
                    ? '—'
                    : row.coverage.toFixed(1) + ' days'}
                </div>
                <div>
                  <small>Stockout before receipts</small>
                  {row.stockout ? format(row.stockout) : '—'}
                </div>
                <div>
                  <small>Reorder point</small>
                  {row.reorder}
                </div>
              </div>
              <h3>Daily customer demand</h3>
              <p>
                7-day average {row.week.toFixed(1)} · 14-day average{' '}
                {row.fortnight.toFixed(1)} · Forecast {row.daily.toFixed(1)}{' '}
                reams/day
              </p>
              {row.demand.length < 14 && (
                <p>
                  Limited history · Using {row.demand.length} observed days.
                </p>
              )}
              <ResponsiveContainer width="100%" height={175}>
                <BarChart data={row.demand} margin={{ top: 16, right: 10 }}>
                  <CartesianGrid vertical={false} stroke="#e7edf2" />
                  <XAxis
                    dataKey="date"
                    tickFormatter={(v) => String(v).slice(5)}
                    fontSize={11}
                  />
                  <YAxis width={34} allowDecimals={false} fontSize={11} />
                  <Tooltip />
                  <Bar
                    name="Reams"
                    dataKey="quantity"
                    fill="#078674"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
              <p>
                The forecast averages both windows. Reorder at {row.lead} days
                of lead-time demand plus {row.safety} safety reams. Transfers
                are excluded from sales.
              </p>
              <form
                className="movement"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  edit.mutate({
                    action: form.get('action'),
                    quantity: Number(form.get('quantity')),
                    requestId: crypto.randomUUID(),
                    sku: row.sku,
                    site: row.site,
                    version: row.version,
                  });
                }}
              >
                <label>
                  Stock movement
                  <select name="action">
                    <option value="sale">Local customer sale</option>
                    <option value="supply">External supply received</option>
                  </select>
                </label>
                <label>
                  Reams
                  <input
                    type="number"
                    required
                    min="1"
                    max="1000000"
                    name="quantity"
                  />
                </label>
                <button disabled={edit.isPending}>Record</button>
              </form>
              {edit.isSuccess && <p role="status">Movement saved.</p>}
              <WarehouseSettings key={row.site + row.lead} row={row} />
              <Price key={row.sku + ':' + row.price} row={row} />
              {edit.error && <p role="alert">{edit.error.message}</p>}
              <details>
                <summary>Stock movements ({row.movements.length})</summary>
                {row.movements.map((m, i) => (
                  <div className="event" key={i}>
                    <div className="row">
                      <b>
                        {m.kind} · {m.quantity} reams
                      </b>
                      <time>
                        {new Date(m.at).toLocaleString('en-IN', {
                          timeZone: 'Asia/Kolkata',
                        })}
                      </time>
                    </div>
                    <p>
                      {m.simulated ? 'Simulated' : m.actor} {m.reference}
                    </p>
                  </div>
                ))}
              </details>
            </article>
          </div>
        </>
      )}
      <details>
        <summary>Add a paper product</summary>
        <form
          className="movement"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            edit.mutate({
              action: 'create',
              size: data.get('size'),
              gsm: Number(data.get('gsm')),
            });
          }}
        >
          <label>
            Paper size
            <select name="size">
              {['A3', 'A4', 'A5'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label>
            GSM
            <input required type="number" name="gsm" min="40" max="500" />
          </label>
          <button disabled={edit.isPending}>Add product</button>
        </form>
        <p>
          Starts at zero across all warehouses. Record external supply when it
          arrives.
        </p>
      </details>
      {!row && edit.error && <p role="alert">{edit.error.message}</p>}
    </div>
  );
}
