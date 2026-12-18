import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../services';
import { Editor } from './Editor';
import { type Data, money, date, siteName } from './types';
import { SupplierCard, MaterialCard, Mill } from './Directories';
import { draft, materialForm, supplierForm, type EditorSpec } from './forms';
import { PurchaseCard } from './Purchases';
import './procurement.css';

function Chart({
  values,
  months,
}: {
  values: (number | null)[];
  months: string[];
}) {
  return (
    <div className="cp-bars">
      {values.map((v, i) => (
        <div key={i} title={months[i]}>
          <span>{v ?? '–'}</span>
          <i style={{ height: (v ?? 0) * 0.55 + 'px' }} />
          {months[i].slice(5)}
        </div>
      ))}
    </div>
  );
}
const sections = [
  'Overview',
  'Suppliers',
  'Materials',
  'Purchase orders',
  'Scorecard',
  'Manufacturing',
  'Ledger',
];
export default function Procurement({
  live,
  operational,
}: {
  live: boolean;
  operational?: boolean;
}) {
  const [source, setSource] = useState(operational ? 'operational' : 'auto');
  return (
    <Records
      key={source}
      source={source}
      selectSource={setSource}
      live={live}
    />
  );
}
function Records({
  source,
  selectSource,
  live,
}: {
  source: string;
  selectSource: (value: string) => void;
  live: boolean;
}) {
  const [tab, setTab] = useState('Overview'),
    [search, find] = useState(''),
    [status, filter] = useState('All'),
    [page, go] = useState(1),
    [material, choose] = useState(''),
    [quantity, amount] = useState('1');
  const [spec, open] = useState<EditorSpec>(),
    [notice, message] = useState('');
  const [warehouse, setWarehouse] = useState('Bengaluru');
  const po = tab === 'Purchase orders';
  const params = new URLSearchParams({
    source,
    page: String(po ? page : 1),
    status: po ? status : 'All',
    search: po ? search : '',
    material,
    quantity: quantity || '1',
    ledger: String(tab === 'Ledger' ? page : 1),
  });
  const query = useQuery({
    queryKey: ['procurement', params.toString()],
    queryFn: () => api<Data>('/procurement?' + params),
    retry: 1,
    placeholderData: (prev) => prev,
    refetchInterval: live ? false : 8000,
  });
  function show(name: string, state = 'All', term = '') {
    setTab(name);
    filter(state);
    find(term);
    go(1);
    message('');
  }
  const d = query.data;
  if (!d)
    return query.error ? (
      <p role="alert">
        {query.error.message}{' '}
        <button onClick={() => query.refetch()}>Retry</button>
        {source !== 'operational' && (
          <button onClick={() => selectSource('operational')}>
            Show operational records
          </button>
        )}
      </p>
    ) : (
      <p>Loading procurement…</p>
    );
  const s = d.summary;
  const shortages = d.materials
    .filter((m) => m.active)
    .flatMap((m) =>
      m.bins
        .filter(
          (b) => d.sites.includes(b.site) && b.onHand - b.reserved < m.minimum,
        )
        .map((b) => ({
          name: m.name,
          id: m._id,
          site: b.site,
          short: m.minimum - b.onHand + b.reserved,
          unit: m.unit,
        })),
    );
  const matches = (v: { active: boolean; name: string }) =>
    (status === 'All' || v.active === (status === 'Active')) &&
    v.name.toLowerCase().includes(search.toLowerCase());
  const suppliers = d.suppliers.filter(matches),
    materials = d.materials.filter(matches);
  const size = po ? 15 : tab === 'Ledger' ? 20 : 10;
  const count = po
    ? d.count
    : tab === 'Ledger'
      ? d.movementCount
      : tab === 'Materials'
        ? materials.length
        : tab === 'Manufacturing'
          ? d.batches.length
          : suppliers.length;
  const offset = (page - 1) * size;
  const selected = d.materials.find((m) => m._id === d.selected);
  return (
    <div className="procurement">
      <div className="row">
        <h1>Procurement & mill</h1>
        {d.hasSynthetic && (
          <label className="row">
            Records
            <select
              aria-label="Procurement records"
              value={d.synthetic ? 'synthetic' : 'operational'}
              onChange={(e) => selectSource(e.target.value)}
            >
              <option value="synthetic">Synthetic records</option>
              <option value="operational">Operational records</option>
            </select>
          </label>
        )}
        {d.synthetic && (
          <b className="warn">Synthetic data · isolated balances</b>
        )}
      </div>
      <div className="actions">
        {sections.map((t) => (
          <button
            key={t}
            className={tab === t ? '' : 'quiet'}
            onClick={() => show(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {query.isFetching && <small>Updating…</small>}
      {query.error && (
        <p role="alert">
          {query.error.message}{' '}
          <button onClick={() => query.refetch()}>Retry</button>
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {tab === 'Overview' ? (
        <>
          <div className="cp-kpis">
            {(
              [
                ['Drafts', s.drafts, 'Draft'],
                ['Open POs', s.open, 'Open'],
                ['Inspections', s.inspections, 'Pending inspection'],
                ['Payable', money(s.outstanding), 'Outstanding'],
                ['Shortages', shortages.length, ''],
              ] as const
            ).map(([label, value, state]) => (
              <button
                key={label}
                onClick={() =>
                  show(state ? 'Purchase orders' : 'Materials', state || 'All')
                }
              >
                <small>{label}</small>
                <b>{value}</b>
              </button>
            ))}
          </div>
          <div className="cp-columns">
            <article>
              <h2>Supplier performance</h2>
              <p>Weighted score by month · {s.count} purchase orders</p>
              <Chart values={s.trend} months={d.months} />
              <button className="quiet" onClick={() => show('Scorecard')}>
                Compare suppliers
              </button>
            </article>
            <article>
              <h2>Delivery alerts · {s.alerts.length}</h2>
              {!s.alerts.length && <p>No high-risk or overdue orders.</p>}
              <div className="cp-scroll">
                {s.alerts.map((a) => (
                  <button
                    key={a.id}
                    className="quiet"
                    onClick={() => show('Purchase orders', 'All', a.id)}
                  >
                    {a.name} · {date(a.due)} ·{' '}
                    {a.overdue ? 'Overdue' : a.percent + '% late risk'}
                  </button>
                ))}
              </div>
            </article>
          </div>
          <article>
            <h2>Material shortages</h2>
            {!shortages.length && <p>No raw materials below minimum.</p>}
            <div className="cp-scroll">
              {shortages.map((b) => (
                <button
                  key={b.id + b.site}
                  className="quiet"
                  onClick={() => {
                    choose(b.id);
                    setWarehouse(b.site);
                    amount(String(b.short));
                    show('Scorecard');
                  }}
                >
                  {siteName(b.site)} · {b.name} · Short {b.short} {b.unit} →
                  Find suppliers
                </button>
              ))}
            </div>
          </article>
        </>
      ) : (
        <>
          {tab === 'Scorecard' && (
            <>
              <article>
                <h2>Qualified suppliers</h2>
                <p>
                  Reliability 45% · reference price 30% · lead time 15% ·
                  available capacity 10%. Unrated suppliers start at 50 for
                  reliability. Minimum order quantities apply.
                </p>
                <div className="actions">
                  <select
                    aria-label="Recommended material"
                    value={selected?._id ?? ''}
                    onChange={(e) => choose(e.target.value)}
                  >
                    {d.materials
                      .filter((m) => m.active)
                      .map((m) => (
                        <option key={m._id} value={m._id}>
                          {m.name}
                        </option>
                      ))}
                  </select>
                  <label>
                    Required {selected?.unit}
                    <input
                      aria-label="Required quantity"
                      type="number"
                      min="1"
                      max="10000000"
                      value={quantity}
                      onChange={(e) => amount(e.target.value)}
                    />
                  </label>
                </div>
                {!d.qualified.length && (
                  <p>
                    No qualifying active offers. Check availability and material
                    mappings.
                  </p>
                )}
                {d.qualified.slice(0, 5).map((o) => (
                  <div className="row" key={o.supplier}>
                    <div>
                      <b>
                        {o.rank}/100 · {o.name}
                      </b>
                      <p>
                        {money(o.price)} per {selected?.unit} · {o.available}{' '}
                        available · {o.lead} days · MOQ {o.minimum} ·
                        Reliability {o.reliability ?? 'Unrated'}
                      </p>
                    </div>
                    <button
                      disabled={query.isFetching}
                      onClick={() => draft(open, d, undefined, o, warehouse)}
                    >
                      Draft {o.quantity} units
                    </button>
                  </div>
                ))}
              </article>
              <article>
                <h2>Late delivery risk</h2>
                {d.model ? (
                  <>
                    <p>
                      Synthetic training data · Logistic regression ·{' '}
                      {d.model.version} · {d.model.train} training orders
                    </p>
                    {(['validation', 'test'] as const).map((k) => {
                      const v = d.model![k];
                      return (
                        <p key={k}>
                          {k} · {v.n} orders · AUC {v.auc.toFixed(3)} · accuracy{' '}
                          {v.accuracy.toFixed(3)} · precision{' '}
                          {v.precision.toFixed(3)} · recall{' '}
                          {v.recall.toFixed(3)} · Brier {v.brier.toFixed(3)}
                        </p>
                      );
                    })}
                  </>
                ) : (
                  <p>
                    Rule-based estimates use previous late deliveries, lead-time
                    slack and season. No validated real-data model is installed.
                  </p>
                )}
              </article>
              <h3>Supplier comparison</h3>
              <p>
                Closed orders only · 35% final delivery by deadline, 30%
                accepted / received, 20% received / ordered, 15% average
                reference price / paid unit price capped at 100%. Trends show
                the last six months.
              </p>
            </>
          )}
          {['Suppliers', 'Materials', 'Scorecard', 'Purchase orders'].includes(
            tab,
          ) && (
            <div className="actions">
              <input
                placeholder={
                  po ? 'Find PO, supplier or material' : 'Search by name'
                }
                value={search}
                onChange={(e) => {
                  find(e.target.value);
                  go(1);
                }}
              />
              <select
                aria-label="Status filter"
                value={status}
                onChange={(e) => {
                  filter(e.target.value);
                  go(1);
                }}
              >
                {(po
                  ? [
                      'All',
                      'Draft',
                      'Approved',
                      'Partial',
                      'Inspection',
                      'Closed',
                      'Cancelled',
                      'Pending inspection',
                      'Outstanding',
                      'Open',
                    ]
                  : ['All', 'Active', 'Inactive']
                ).map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
              {tab === 'Suppliers' && (
                <button onClick={() => supplierForm(open)}>New supplier</button>
              )}
              {tab === 'Materials' && (
                <button onClick={() => materialForm(open)}>
                  New raw material
                </button>
              )}
              {po && (
                <button onClick={() => draft(open, d)}>
                  New purchase order
                </button>
              )}
            </div>
          )}
          {tab === 'Suppliers' &&
            suppliers
              .slice(offset, offset + size)
              .map((x) => <SupplierCard key={x._id} s={x} d={d} open={open} />)}
          {tab === 'Materials' &&
            materials
              .slice(offset, offset + size)
              .map((m) => <MaterialCard key={m._id} m={m} d={d} open={open} />)}
          {tab === 'Scorecard' &&
            suppliers.slice(offset, offset + size).map((x) => (
              <article key={x._id}>
                <div className="row">
                  <div>
                    <b>
                      #{d.suppliers.indexOf(x) + 1} · {x.name} ·{' '}
                      {x.score ? x.score.total + '/100' : 'Unrated'}
                    </b>
                    {x.score && (
                      <p className={x.score.total < 70 ? 'warn' : ''}>
                        {x.score.count} orders · On time {x.score.onTime}% ·
                        Quality {x.score.quality}% · Fulfillment{' '}
                        {x.score.fulfillment}% · Price {x.score.price}%
                      </p>
                    )}
                  </div>
                  <Chart values={x.trend} months={d.months} />
                </div>
              </article>
            ))}
          {po &&
            d.orders.map((o) => (
              <PurchaseCard key={o._id} o={o} open={open} d={d} />
            ))}
          {tab === 'Manufacturing' && (
            <Mill open={open} d={d} offset={offset} />
          )}
          {tab === 'Ledger' &&
            d.movements.map((x) => (
              <article key={x._id}>
                <b>
                  {x.kind} ·{' '}
                  {d.materials.find((m) => m._id === x.material)?.name} ·{' '}
                  {siteName(x.site)}
                </b>
                <p>
                  On-hand change {x.quantity} · Reservation change {x.reserved}
                </p>
                <code>
                  {new Date(x.at).toLocaleString()} · {x.reference} · {x.actor}
                </code>
              </article>
            ))}
          {!count && tab !== 'Manufacturing' && <p>No matching records.</p>}
          {(count > size || page > 1) && (
            <div className="actions">
              <button disabled={page <= 1} onClick={() => go(page - 1)}>
                Previous
              </button>{' '}
              Page {page} of {Math.ceil(count / size)}{' '}
              <button
                disabled={page * size >= count}
                onClick={() => go(page + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      )}
      {spec && (
        <Editor
          spec={spec}
          data={d}
          close={(id) => {
            open(undefined);
            if (id) {
              message('Saved · ' + id);
              go(1);
              if (spec.command.action === 'draft') {
                setTab('Purchase orders');
                filter('All');
                find(id);
              }
            }
          }}
        />
      )}
    </div>
  );
}
