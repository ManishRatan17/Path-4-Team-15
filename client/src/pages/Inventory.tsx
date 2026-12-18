import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CalendarClock,
  Layers,
  PackagePlus,
  TrendingDown,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, type Shipment } from '../services';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
  StatusPill,
} from '@/components';
import { cn } from '@/lib/utils';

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
const isAlert = (r: Row) => ['Critical', 'Low stock'].includes(r.risk);
const rowKey = (r: Row) => r.site + r.sku;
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
    <details className="rounded-xl border border-border/80 bg-muted/30 px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-foreground">
        Warehouse settings
      </summary>
      <form
        className="mt-3 flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate(Number(new FormData(e.currentTarget).get('lead')));
        }}
      >
        <label className="flex-1 min-w-[200px] space-y-1.5 text-xs font-semibold text-muted-foreground">
          <span>{place(row.site)} lead time for all products (days)</span>
          <Input
            type="number"
            min="1"
            max="90"
            defaultValue={row.lead}
            required
            name="lead"
          />
        </label>
        <Button type="submit" variant="outline" disabled={save.isPending}>
          Save lead time
        </Button>
        {save.error && (
          <p role="alert" className="w-full text-xs text-destructive">
            {save.error.message}
          </p>
        )}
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
      className="flex flex-wrap items-end gap-3 rounded-xl border border-border/80 bg-muted/30 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate(Number(new FormData(e.currentTarget).get('price')));
      }}
    >
      <label className="flex-1 min-w-[180px] space-y-1.5 text-xs font-semibold text-muted-foreground">
        <span>Shop price per ream (INR)</span>
        <Input
          name="price"
          type="number"
          required
          min="1"
          max="100000"
          defaultValue={row.price}
        />
      </label>
      <Button type="submit" variant="outline" disabled={mutation.isPending}>
        Save price
      </Button>
      {mutation.error && (
        <p role="alert" className="w-full text-xs text-destructive">
          {mutation.error.message}
        </p>
      )}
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
        Number(isAlert(b)) - Number(isAlert(a)) ||
        (a.coverage ?? Infinity) - (b.coverage ?? Infinity),
    );

  const row = visible.find((r) => rowKey(r) === selected) ?? visible[0];
  const alerts = visible.filter(isAlert);
  const choose = (r: Row) => {
    select(rowKey(r));
    edit.reset();
  };

  const stockRatio = (r: Row) => {
    const target = Math.max(r.reorder * 2, r.available + r.needed, 1);
    return Math.min(100, Math.round((r.available / target) * 100));
  };

  return (
    <div className="inventory space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            Inventory predictor
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quantities in reams · Dates in IST{' '}
            {rows.some((r) => r.simulated) &&
              '· Includes simulated opening stock and demand'}
          </p>
        </div>
        <Select
          aria-label="Warehouse"
          className="w-full sm:w-56"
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
        </Select>
      </div>

      {/* Shortage Alert Strip */}
      <div
        className="warnings flex flex-wrap items-center gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 dark:border-amber-900/60 dark:bg-amber-950/30"
        aria-live="polite"
      >
        <span className="inline-flex items-center gap-1.5 text-sm font-bold text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          {alerts.length} shortage alerts
        </span>
        {alerts.map((r) => (
          <button
            key={rowKey(r)}
            type="button"
            onClick={() => choose(r)}
            className="rounded-lg border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-900 shadow-sm hover:bg-amber-100 dark:border-amber-800 dark:bg-navy-900 dark:text-amber-200"
          >
            {place(r.site)} · {r.sku} · {r.risk}
          </button>
        ))}
      </div>

      {row && (
        <div className="stock-layout grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left SKU Selector Rail */}
          <aside className="lg:col-span-4 space-y-2 rounded-xl border border-border/80 bg-card p-3 shadow-card lg:max-h-[82vh] overflow-y-auto">
            {visible.map((r) => {
              const active = rowKey(row) === rowKey(r);
              const alert = isAlert(r);
              const ratio = stockRatio(r);
              return (
                <button
                  key={rowKey(r)}
                  type="button"
                  onClick={() => choose(r)}
                  className={cn(
                    'w-full rounded-xl border p-3.5 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring space-y-2',
                    active
                      ? 'active border-signal bg-amber-50/70 shadow-sm dark:bg-amber-950/30'
                      : 'border-border/70 bg-background/50 hover:bg-muted/60',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <b className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      {place(r.site)}
                    </b>
                    {r.coverage !== null ? (
                      <Badge
                        variant={
                          r.coverage <= r.lead
                            ? 'danger'
                            : r.coverage <= r.lead + 4
                              ? 'warning'
                              : 'success'
                        }
                      >
                        {r.coverage.toFixed(1)}d left
                      </Badge>
                    ) : (
                      <StatusPill status={r.risk} />
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-display text-sm font-bold text-foreground">
                      {r.size} · {r.gsm} GSM
                    </span>
                    <strong className="font-mono text-sm font-bold text-foreground tabular-nums">
                      {r.available} free
                    </strong>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        alert
                          ? 'bg-red-500'
                          : r.risk === 'Healthy'
                            ? 'bg-emerald-500'
                            : 'bg-amber-500',
                      )}
                      style={{ width: `${Math.max(4, ratio)}%` }}
                    />
                  </div>
                  <span className="block text-[11px] font-medium text-muted-foreground">
                    {r.pending ? 'Incoming · ' + r.incoming : r.risk}
                  </span>
                </button>
              );
            })}
          </aside>

          {/* Right Predictor Detail */}
          <Card key={rowKey(row)} className="lg:col-span-8 min-w-0">
            <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <Layers className="h-5 w-5 text-signal" />
                  <CardTitle className="text-xl">
                    {place(row.site)} · {row.size} {row.gsm} GSM
                  </CardTitle>
                </div>
                <CardDescription>
                  SKU <code className="font-mono">{row.sku}</code> · Reorder
                  point {row.reorder} reams · Safety {row.safety} reams
                </CardDescription>
              </div>
              <div className="flex items-center gap-2">
                {row.coverage !== null && (
                  <Badge variant="info">
                    {row.coverage.toFixed(1)} days left
                  </Badge>
                )}
                <StatusPill status={row.risk} />
              </div>
            </CardHeader>

            <CardContent className="pt-5 space-y-6">
              {/* Stock Balances Grid */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {Object.entries({
                  'On hand': row.onHand,
                  Available: row.available,
                  Reserved: row.reserved,
                  Incoming: row.incoming,
                  'In transit': row.transit,
                }).map(([label, n]) => (
                  <div
                    key={label}
                    className="rounded-xl border border-border/70 bg-muted/40 p-3"
                  >
                    <small className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      {label}
                    </small>
                    <strong className="mt-1 block font-display text-2xl font-extrabold text-foreground tabular-nums">
                      {n}
                    </strong>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Available excludes reservations. Incoming includes dispatched
                stock until receipt.
              </p>

              {/* Recommended Restock Panel */}
              <div
                className={cn(
                  'advice rounded-xl border p-4 space-y-2',
                  row.needed > 0
                    ? 'border-amber-300 bg-amber-50/70 dark:border-amber-800/60 dark:bg-amber-950/30'
                    : 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/60 dark:bg-emerald-950/30',
                )}
              >
                {row.pending ? (
                  <>
                    <h3 className="font-display text-base font-bold">
                      {row.incoming} reams from Bengaluru · {row.pending.status}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      ETA {format(row.pending.eta)} ·{' '}
                      {row.pending.status === 'Delivered'
                        ? 'Awaiting warehouse receipt'
                        : 'Transfer pending'}
                      {row.needed > 0
                        ? ' · Further shortage of ' + row.needed + ' reams'
                        : ''}
                    </p>
                    <Button
                      variant="accent"
                      onClick={() => track(row.pending!.id)}
                    >
                      Open transfer
                      <ArrowRight className="h-4 w-4" />
                    </Button>
                  </>
                ) : row.needed > 0 ? (
                  <>
                    <h3 className="font-display text-base font-bold text-amber-950 dark:text-amber-200">
                      Reorder now · {row.needed} reams needed
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      Target {row.needed + row.available} reams for lead time,
                      two safety days and a week of sales.{' '}
                      {row.site !== 'Bengaluru'
                        ? 'Bengaluru can spare ' +
                          row.surplus +
                          ' reams above its reorder point.'
                        : 'Arrange mill production or supplier replenishment.'}
                    </p>
                    {row.quantity > 0 ? (
                      <Button
                        variant="accent"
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
                      </Button>
                    ) : (
                      row.site !== 'Bengaluru' && (
                        <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                          No transferable surplus. Arrange external supply.
                        </p>
                      )
                    )}
                  </>
                ) : (
                  <h3 className="font-display text-base font-bold text-emerald-900 dark:text-emerald-200">
                    {row.daysToOrder === null
                      ? 'No reorder date yet'
                      : row.daysToOrder === 0
                        ? 'Review stock today'
                        : 'Reorder in ' + row.daysToOrder + ' days'}
                  </h3>
                )}
              </div>

              {/* Coverage Metrics */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border/70 p-3.5">
                  <small className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Cover today
                  </small>
                  <div className="mt-1 font-display text-lg font-bold">
                    {row.coverage === null
                      ? '—'
                      : row.coverage.toFixed(1) + ' days'}
                  </div>
                </div>
                <div className="rounded-xl border border-border/70 p-3.5">
                  <small className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <TrendingDown className="h-3.5 w-3.5" />
                    Stockout before receipts
                  </small>
                  <div className="mt-1 font-display text-lg font-bold">
                    {row.stockout ? format(row.stockout) : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-border/70 p-3.5">
                  <small className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <Boxes className="h-3.5 w-3.5" />
                    Reorder point
                  </small>
                  <div className="mt-1 font-display text-lg font-bold tabular-nums">
                    {row.reorder} reams
                  </div>
                </div>
              </div>

              {/* Demand Chart */}
              <div className="space-y-2 rounded-xl border border-border/80 bg-background/50 p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-display text-base font-bold">
                    Daily customer demand
                  </h3>
                  <span className="text-xs text-muted-foreground">
                    7-day avg {row.week.toFixed(1)} · 14-day avg{' '}
                    {row.fortnight.toFixed(1)} · Forecast {row.daily.toFixed(1)}{' '}
                    reams/day
                  </span>
                </div>
                {row.demand.length < 14 && (
                  <p className="text-xs text-amber-700 dark:text-amber-300">
                    Limited history · Using {row.demand.length} observed days.
                  </p>
                )}
                <div className="h-48 w-full pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={row.demand}
                      margin={{ top: 10, right: 10, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid
                        vertical={false}
                        stroke="hsl(var(--border))"
                        strokeDasharray="3 3"
                      />
                      <XAxis
                        dataKey="date"
                        tickFormatter={(v) => String(v).slice(5)}
                        fontSize={11}
                        tick={{ fill: 'hsl(var(--muted-foreground))' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        width={34}
                        allowDecimals={false}
                        fontSize={11}
                        tick={{ fill: 'hsl(var(--muted-foreground))' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: 'hsl(var(--popover))',
                          borderColor: 'hsl(var(--border))',
                          borderRadius: '0.75rem',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        name="Reams"
                        dataKey="quantity"
                        fill="#F59E0B"
                        radius={[6, 6, 0, 0]}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-muted-foreground">
                  The forecast averages both windows. Reorder at {row.lead} days
                  of lead-time demand plus {row.safety} safety reams. Transfers
                  are excluded from sales.
                </p>
              </div>

              {/* Record Stock Movement */}
              <form
                className="movement grid grid-cols-1 gap-3 border-t border-border/70 pt-5 sm:grid-cols-3 items-end"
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
                <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                  <span>Stock movement</span>
                  <Select name="action">
                    <option value="sale">Local customer sale</option>
                    <option value="supply">External supply received</option>
                  </Select>
                </label>
                <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                  <span>Reams</span>
                  <Input
                    type="number"
                    required
                    min="1"
                    max="1000000"
                    name="quantity"
                  />
                </label>
                <Button type="submit" disabled={edit.isPending}>
                  Record
                </Button>
              </form>

              {edit.isSuccess && (
                <p
                  role="status"
                  className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  Movement saved.
                </p>
              )}

              <WarehouseSettings key={row.site + row.lead} row={row} />
              <Price key={row.sku + ':' + row.price} row={row} />

              {edit.error && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {edit.error.message}
                </p>
              )}

              <details className="rounded-xl border border-border/80 bg-muted/20 px-4 py-3">
                <summary className="cursor-pointer text-sm font-semibold text-foreground">
                  Stock movements ({row.movements.length})
                </summary>
                <div className="mt-3 divide-y divide-border/70">
                  {row.movements.map((m, i) => (
                    <div key={i} className="py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <b className="font-semibold text-foreground">
                          {m.kind} · {m.quantity} reams
                        </b>
                        <time className="text-muted-foreground">
                          {new Date(m.at).toLocaleString('en-IN', {
                            timeZone: 'Asia/Kolkata',
                          })}
                        </time>
                      </div>
                      <p className="mt-0.5 text-muted-foreground">
                        {m.simulated ? 'Simulated' : m.actor} {m.reference}
                      </p>
                    </div>
                  ))}
                </div>
              </details>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Add a paper product */}
      <Card>
        <CardContent className="pt-5">
          <details>
            <summary className="flex cursor-pointer items-center gap-2 font-display text-sm font-bold text-foreground">
              <PackagePlus className="h-4 w-4 text-signal" />
              Add a paper product
            </summary>
            <form
              className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3 items-end"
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
              <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                <span>Paper size</span>
                <Select name="size">
                  {['A3', 'A4', 'A5'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </Select>
              </label>
              <label className="space-y-1.5 text-xs font-semibold text-muted-foreground">
                <span>GSM</span>
                <Input required type="number" name="gsm" min="40" max="500" />
              </label>
              <Button type="submit" variant="accent" disabled={edit.isPending}>
                Add product
              </Button>
            </form>
            <p className="mt-2 text-xs text-muted-foreground">
              Starts at zero across all warehouses. Record external supply when
              it arrives.
            </p>
          </details>
        </CardContent>
      </Card>

      {!row && edit.error && (
        <p role="alert" className="text-sm text-destructive">
          {edit.error.message}
        </p>
      )}
    </div>
  );
}
