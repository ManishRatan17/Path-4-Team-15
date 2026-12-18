import { useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../services';
import './procurement/procurement.css';
import './tower.css';
type Plan = {
  key: string;
  site: string;
  name: string;
  km: number;
  minutes: number;
  trips: number;
  cost: number;
  detail: string;
  stops: string[];
};
type Report = Record<
  string,
  { before: number; after: number; saved: number; percent: number | null }
>;
type State = {
  rows: {
    name: string;
    site: string;
    unit: string;
    available: number;
    reserved: number;
    incoming: number;
    transit: number | null;
    safety: number;
    health: string;
    note: string;
    plan: null | { kind: string; quantity: number; key: string };
  }[];
  alerts: { id: string; late: boolean; percent: number; method: string }[];
  routing?: {
    best?: Plan;
    original?: Plan;
    plans: Plan[];
    blocked: string[];
    report: Report | null;
  };
};
type TowerData = State & {
  capacity: {
    site: string;
    occupied: number;
    incoming: number;
    reserved: number;
    percent: number;
    free: number;
    limit: number;
    revision: number;
  }[];
  batches: number;
  open: number;
  active: number;
  rejected: string[];
  drivers: { _id: string; name: string }[];
  orders: { _id: string; company: string; destination: string }[];
  fleetAlerts: { id: string; message: string }[];
  history: {
    _id: string;
    action: string;
    outcome: string;
    actor: string;
    reason: string;
    createdAt: string;
    details: { report?: Report; plan?: Plan };
  }[];
};
type Decision = (body: Record<string, unknown>, label: string) => void;
const fmt = (n: number) =>
  n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const risk = (s: State) =>
  s.rows.filter((r) =>
    ['Critical', 'Low stock', 'Shortage', 'Supply risk'].includes(r.health),
  ).length;
function Compare({ report }: { report: Report }) {
  return (
    <div className="ct-scroll">
      <table>
        <thead>
          <tr>
            {['Estimated', 'Separate', 'Proposed', 'Saved', 'Change'].map(
              (h) => (
                <th key={h}>{h}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {Object.entries(report).map(([name, r]) => (
            <tr key={name}>
              <td>{name === 'cost' ? 'Cost (₹)' : name}</td>
              <td>{fmt(r.before)}</td>
              <td>{fmt(r.after)}</td>
              <td>{fmt(r.saved)}</td>
              <td>{r.percent === null ? '—' : fmt(r.percent) + '%'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
function Choices({
  choose,
  code,
  label,
}: {
  choose: Decision;
  code: Record<string, unknown>;
  label: string;
}) {
  return (
    <div className="actions">
      <button onClick={() => choose({ ...code, action: 'approve' }, label)}>
        Approve
      </button>
      <button
        className="quiet"
        onClick={() => choose({ ...code, action: 'reject' }, label)}
      >
        Reject
      </button>
    </div>
  );
}
function Table({
  state,
  choose,
  rejected = [],
}: {
  state: State;
  choose?: Decision;
  rejected?: string[];
}) {
  return (
    <div className="ct-scroll">
      <table>
        <thead>
          <tr>
            {[
              'Stock / site',
              'Free',
              'Held',
              'Inbound',
              'In transit',
              'Safety',
              'Health',
              'Next step',
            ].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {state.rows.map((r, i) => (
            <tr key={i}>
              <td>
                <strong>{r.name}</strong> · {r.unit}
                <br />
                {r.site}
              </td>
              {[r.available, r.reserved, r.incoming, r.transit, r.safety].map(
                (v, j) => (
                  <td key={j}>{v === null ? '—' : fmt(v)}</td>
                ),
              )}
              <td>{r.health}</td>
              <td>
                {r.note}
                {r.plan && (
                  <>
                    <br />
                    <strong>
                      {r.plan.kind} {fmt(r.plan.quantity)} {r.unit}
                    </strong>
                    {rejected.includes(r.plan.key)
                      ? ' · Rejected'
                      : choose && (
                          <Choices
                            choose={choose}
                            code={{ key: r.plan.key }}
                            label={
                              r.plan.kind +
                              ' ' +
                              r.plan.quantity +
                              ' ' +
                              r.name +
                              ' · ' +
                              r.site
                            }
                          />
                        )}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!state.rows.length && <p>No matching stock.</p>}
    </div>
  );
}
function Routing({ s }: { s: State }) {
  const r = s.routing;
  if (!r) return null;
  return (
    <>
      <h3>Delivery options</h3>
      {r.best ? (
        <>
          <p>
            <b>
              {r.best.site} · {r.best.name}
            </b>{' '}
            · Lowest incremental cost among feasible plans
          </p>
          <p>{r.best.stops.join(' → ')}</p>
          {r.report ? (
            <>
              <p>
                Separate delivery from {r.original?.site} with{' '}
                {r.original?.name} compared with the proposed delivery.
              </p>
              <Compare report={r.report} />
            </>
          ) : (
            <p>No feasible separate trip to measure savings against.</p>
          )}
        </>
      ) : (
        <p>No verified route and driver combination.</p>
      )}
      <details>
        <summary>Alternatives and exclusions</summary>
        {r.plans.map((p) => (
          <p key={p.key}>
            {p.site} · {p.name} · ₹{fmt(p.cost)} · {fmt(p.km)} km ·{' '}
            {fmt(p.minutes)} min · {p.detail}
          </p>
        ))}
        {r.blocked.map((b, i) => (
          <p key={i}>{b}</p>
        ))}
      </details>
    </>
  );
}
function Simulator({ d, choose }: { d: TowerData; choose: Decision }) {
  const [result, set] = useState<{
    baseline: State;
    scenario: State;
    input?: unknown;
  }>();
  const [busy, wait] = useState(false),
    [error, fail] = useState('');
  async function run(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const number = (key: string) => Number(values.get(key));
    const deadline = String(values.get('deadline') || '');
    const order = values.get('order');
    const input = order
      ? {
          order,
          deadline: deadline ? new Date(deadline).toISOString() : undefined,
          fuel: number('fuel'),
          economy: number('economy'),
          hourly: number('hourly'),
          fixed: number('fixed'),
        }
      : undefined;
    const changes = {
      shortage: values.get('shortage') || undefined,
      demand: number('demand'),
      delay: number('delay'),
      unavailable: values.getAll('vehicle'),
    };
    set(undefined);
    wait(true);
    fail('');
    try {
      set({
        ...(await api<{ baseline: State; scenario: State }>(
          '/tower/preview',
          'POST',
          { changes, input },
        )),
        input,
      });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const plan = result?.baseline.routing?.best;
  return (
    <article>
      <h2>Distribution & what-if planner</h2>
      <p>
        Compare a pending order or leave it blank to model stock only. Scenario
        changes are read-only.
      </p>
      <form
        onSubmit={run}
        onReset={() => {
          set(undefined);
          fail('');
        }}
        onChange={() => set(undefined)}
      >
        <fieldset disabled={busy}>
          <div className="ct-fields">
            <label>
              Pending order
              <select name="order">
                <option value="">Stock only</option>
                {d.orders.map((o) => (
                  <option key={o._id} value={o._id}>
                    {o.company} · {o.destination} · {o._id}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Delivery deadline
              <input name="deadline" type="datetime-local" />
            </label>
            {(
              [
                ['fuel', 'Fuel ₹/L', 95],
                ['economy', 'Efficiency km/L', 5],
                ['hourly', 'Vehicle ₹/hour', 300],
                ['fixed', 'Dispatch ₹/trip', 250],
              ] as const
            ).map(([key, label, value]) => (
              <label key={key}>
                {label}
                <input
                  required
                  type="number"
                  name={key}
                  defaultValue={value}
                  min={key === 'economy' ? 0.1 : 0}
                  step=".1"
                />
              </label>
            ))}
          </div>
          <h3>Scenario only</h3>
          <div className="ct-fields">
            <label>
              Demand increase (%)
              <input
                name="demand"
                type="number"
                min="0"
                max="500"
                defaultValue="0"
              />
            </label>
            <label>
              Stock unavailable
              <select name="shortage">
                <option value="">None</option>
                {d.capacity.map((w) => (
                  <option key={w.site}>{w.site}</option>
                ))}
              </select>
            </label>
            <label>
              Supplier delay (days)
              <input
                name="delay"
                type="number"
                min="0"
                max="180"
                defaultValue="0"
              />
            </label>
          </div>
          <p>Unavailable vehicles</p>
          <div className="actions">
            {d.drivers.map((v) => (
              <label key={v._id}>
                <input type="checkbox" name="vehicle" value={v._id} /> {v.name}
              </label>
            ))}
          </div>
          <div className="actions">
            <button>{busy ? 'Checking routes…' : 'Compare plans'}</button>
            <button type="reset" className="quiet">
              Reset
            </button>
          </div>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      {result && (
        <>
          <p>
            Estimated incremental cost = km × fuel price ÷ efficiency + hours ×
            hourly rate + additional trips × dispatch cost. Shared trips use the
            change to the remaining road route. Comparisons include that
            existing route on both sides and exclude its already incurred
            dispatch fee. Savings are estimates only.
          </p>
          <div className="ct-grid">
            {(['baseline', 'scenario'] as const).map((k) => {
              const s = result[k];
              return (
                <section key={k}>
                  <h2>{k === 'baseline' ? 'Baseline' : 'What-if'}</h2>
                  <p>
                    {risk(s)} stock risks · {s.alerts.length} supplier alerts ·{' '}
                    {s.rows.filter((r) => r.plan).length} recommendations
                  </p>
                  <Routing s={s} />
                  <details>
                    <summary>Stock and recommendations</summary>
                    <Table state={s} />
                  </details>
                </section>
              );
            })}
          </div>
          {plan && (
            <>
              <h3>Baseline approval only</h3>
              <Choices
                choose={choose}
                code={{ key: plan.key, input: result.input }}
                label={'Assign ' + plan.name + ' from ' + plan.site}
              />
            </>
          )}
        </>
      )}
    </article>
  );
}
export default function Tower({ go }: { go: (page: string) => void }) {
  const query = useQuery({
    queryKey: ['tower'],
    queryFn: () => api<TowerData>('/tower'),
    refetchInterval: 30000,
  });
  const [tab, select] = useState('Overview'),
    [filter, site] = useState(''),
    [message, say] = useState(''),
    [saving, save] = useState(false);
  const d = query.data;
  if (!d)
    return (
      <p>
        {query.error?.message || 'Loading control tower…'}{' '}
        <button onClick={() => query.refetch()}>Retry</button>
      </p>
    );
  const choose: Decision = async (body, label) => {
    const reason = window.prompt(
      String(body.action).toUpperCase() +
        ' · ' +
        label +
        '\nEnter a reason to confirm',
    );
    if (!reason) return;
    save(true);
    say('');
    try {
      await api('/tower/decision', 'POST', {
        ...body,
        reason,
        id: crypto.randomUUID(),
      });
      say('Recorded · ' + label);
      select('Decisions');
    } catch (e) {
      say((e as Error).message);
    } finally {
      await query.refetch();
      save(false);
    }
  };
  return (
    <div className="procurement tower">
      <h1>Supply chain control tower</h1>
      <p>
        Operational records · {risk(d)} stock risks ·{' '}
        {
          d.rows.filter((r) => r.plan && !d.rejected.includes(r.plan.key))
            .length
        }{' '}
        recommendations awaiting review
      </p>
      <div className="tabs">
        {['Overview', 'Stock & actions', 'Planner', 'Decisions'].map((t) => (
          <button
            key={t}
            aria-pressed={tab === t}
            onClick={() => {
              select(t);
              say('');
            }}
          >
            {t}
          </button>
        ))}
      </div>
      {(message || query.error) && (
        <p role="status">{message || query.error?.message}</p>
      )}
      <fieldset disabled={saving}>
        {tab === 'Overview' ? (
          <>
            <div className="cp-kpis">
              {(
                [
                  ['Active trips', d.active, 'fleet'],
                  ['Fleet alerts', d.fleetAlerts.length, 'fleet'],
                  ['Open purchases', d.open, 'procurement'],
                  ['Reserved batches', d.batches, 'procurement'],
                  ['Stock risks', risk(d), 'inventory'],
                ] as const
              ).map(([name, value, page]) => (
                <button key={name} onClick={() => go(page)}>
                  {name}
                  <b>{value}</b>
                </button>
              ))}
            </div>
            <h2>Warehouse capacity</h2>
            <div className="ct-grid">
              {d.capacity.map((w) => (
                <article key={w.site}>
                  <h3>{w.site}</h3>
                  <p className={w.percent >= 90 ? 'warn' : ''}>
                    {fmt(w.percent)}% committed · {fmt(w.free)} kg free
                  </p>
                  <progress value={w.percent} max="100" />
                  <p>
                    {fmt(w.occupied)} occupied · {fmt(w.reserved)} held within
                    stock · {fmt(w.incoming)} inbound
                  </p>
                  <form
                    key={w.limit}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const limit = Number(
                        new FormData(e.currentTarget).get('limit'),
                      );
                      choose(
                        {
                          action: 'capacity',
                          site: w.site,
                          limit,
                          revision: w.revision,
                        },
                        w.site + ' · ' + limit + ' kg',
                      );
                    }}
                  >
                    <label>
                      Limit (kg equivalent)
                      <input
                        type="number"
                        name="limit"
                        min="1"
                        required
                        defaultValue={w.limit}
                      />
                    </label>
                    <button className="quiet">Set limit</button>
                  </form>
                </article>
              ))}
            </div>
            <p>
              Planning weights use 500 sheets per ream and nominal paper area ·
              GSM. One litre or one piece counts as 1 kg equivalent. Capacity
              includes open purchases, transfers and reserved production.
            </p>
            <div className="ct-grid">
              <article>
                <h2>Supplier risks · {d.alerts.length}</h2>
                {!d.alerts.length && <p>No flagged purchases.</p>}
                {d.alerts.map((a) => (
                  <p key={a.id}>
                    {a.id} · {a.late ? 'Overdue' : a.percent + '% late risk'} ·{' '}
                    {a.method}
                  </p>
                ))}
              </article>
              <article>
                <h2>Fleet alerts</h2>
                {!d.fleetAlerts.length && <p>No fleet alerts.</p>}
                {d.fleetAlerts.map((a) => (
                  <p key={a.id}>
                    {a.id} · {a.message}
                  </p>
                ))}
              </article>
            </div>
          </>
        ) : tab === 'Stock & actions' ? (
          <article>
            <div className="actions">
              <h2>Warehouse stock</h2>
              <select
                aria-label="Warehouse"
                value={filter}
                onChange={(e) => site(e.target.value)}
              >
                <option value="">All warehouses</option>
                {d.capacity.map((w) => (
                  <option key={w.site}>{w.site}</option>
                ))}
              </select>
            </div>
            <p>
              Inbound includes outstanding supply. Raw material transit is
              unknown until receipt. Each approval creates a transfer, reserves
              a batch or approves a purchase order.
            </p>
            <Table
              state={{
                ...d,
                rows: d.rows.filter((r) => !filter || r.site === filter),
              }}
              rejected={d.rejected}
              choose={choose}
            />
          </article>
        ) : tab === 'Planner' ? (
          <Simulator d={d} choose={choose} />
        ) : (
          <article>
            <h2>Recent decisions</h2>
            {!d.history.length && <p>No decisions recorded.</p>}
            {d.history.map((h) => (
              <details key={h._id}>
                <summary>
                  {h.action} · {h.outcome} ·{' '}
                  {new Date(h.createdAt).toLocaleString()}
                </summary>
                <p>
                  {h.reason} · Admin {h.actor}
                </p>
                {h.details?.report && <Compare report={h.details.report} />}
                <pre>{JSON.stringify(h.details, null, 2)}</pre>
              </details>
            ))}
          </article>
        )}
      </fieldset>
    </div>
  );
}
