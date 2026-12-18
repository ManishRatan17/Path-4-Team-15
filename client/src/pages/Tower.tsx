import { useMemo, useState, type FormEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Clock,
  Factory,
  Gauge,
  PackageCheck,
  Route,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  Truck,
  Warehouse,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api, type Shipment } from '../services';
import type { Purchase } from './Orders';
import { useNotifications } from '@/contexts/NotificationContext';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  DashboardSkeleton,
  EmptyState,
  Input,
  Modal,
  Select,
  StaggerItem,
  StaggerList,
  StatCard,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TabsList,
  TabsTrigger,
} from '@/components';
import { cn } from '@/lib/utils';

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

const DONUT_COLORS = ['#2563EB', '#F59E0B', '#10B981', '#0B1F3A', '#DC2626'];

function Compare({ report }: { report: Report }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          {['Estimated', 'Separate', 'Proposed', 'Saved', 'Change'].map((h) => (
            <TableHead key={h}>{h}</TableHead>
          ))}
        </TableRow>
      </TableHeader>
      <TableBody>
        {Object.entries(report).map(([name, r]) => (
          <TableRow key={name}>
            <TableCell className="font-semibold capitalize">
              {name === 'cost' ? 'Cost (₹)' : name}
            </TableCell>
            <TableCell className="tabular-nums">{fmt(r.before)}</TableCell>
            <TableCell className="tabular-nums">{fmt(r.after)}</TableCell>
            <TableCell className="font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {fmt(r.saved)}
            </TableCell>
            <TableCell className="tabular-nums">
              {r.percent === null ? '—' : fmt(r.percent) + '%'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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
    <div className="flex flex-wrap items-center gap-2 pt-1.5">
      <Button
        size="sm"
        variant="accent"
        onClick={() => choose({ ...code, action: 'approve' }, label)}
      >
        Approve
      </Button>
      <Button
        size="sm"
        variant="outline"
        onClick={() => choose({ ...code, action: 'reject' }, label)}
      >
        Reject
      </Button>
    </div>
  );
}

function StockTable({
  state,
  choose,
  rejected = [],
}: {
  state: State;
  choose?: Decision;
  rejected?: string[];
}) {
  return (
    <div className="space-y-3">
      <Table>
        <TableHeader>
          <TableRow>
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
              <TableHead key={h}>{h}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {state.rows.map((r, i) => (
            <TableRow key={i}>
              <TableCell>
                <div className="font-semibold text-foreground">{r.name}</div>
                <div className="text-xs text-muted-foreground">
                  {r.site} · {r.unit}
                </div>
              </TableCell>
              {[r.available, r.reserved, r.incoming, r.transit, r.safety].map(
                (v, j) => (
                  <TableCell key={j} className="tabular-nums font-medium">
                    {v === null ? '—' : fmt(v)}
                  </TableCell>
                ),
              )}
              <TableCell>
                <StatusPill status={r.health} />
              </TableCell>
              <TableCell className="min-w-[175px]">
                <p className="text-xs text-muted-foreground">{r.note}</p>
                {r.plan && (
                  <div className="mt-1.5 space-y-1">
                    <div className="text-xs font-bold text-foreground">
                      {r.plan.kind} {fmt(r.plan.quantity)} {r.unit}
                    </div>
                    {rejected.includes(r.plan.key) ? (
                      <Badge variant="danger">Rejected</Badge>
                    ) : (
                      choose && (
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
                      )
                    )}
                  </div>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!state.rows.length && (
        <EmptyState title="No matching stock" icon={Boxes} />
      )}
    </div>
  );
}

function Routing({ s }: { s: State }) {
  const r = s.routing;
  if (!r) return null;
  return (
    <div className="space-y-3 pt-2">
      <h3 className="font-display text-sm font-bold uppercase tracking-wider text-muted-foreground">
        Delivery options
      </h3>
      {r.best ? (
        <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-bold text-foreground">
              {r.best.site} · {r.best.name}
            </div>
            <Badge variant="success">Lowest incremental cost</Badge>
          </div>
          <p className="font-mono text-xs text-muted-foreground">
            {r.best.stops.join(' → ')}
          </p>
          {r.report ? (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                Separate delivery from {r.original?.site} with{' '}
                {r.original?.name} compared with the proposed delivery.
              </p>
              <Compare report={r.report} />
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              No feasible separate trip to measure savings against.
            </p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">
          No verified route and driver combination.
        </p>
      )}
      <details className="rounded-xl border border-border/80 bg-muted/30 px-4 py-2.5 text-xs">
        <summary className="cursor-pointer font-semibold text-foreground">
          Alternatives and exclusions ({r.plans.length})
        </summary>
        <div className="mt-2 space-y-1.5 text-muted-foreground">
          {r.plans.map((p) => (
            <p key={p.key}>
              {p.site} · {p.name} · ₹{fmt(p.cost)} · {fmt(p.km)} km ·{' '}
              {fmt(p.minutes)} min · {p.detail}
            </p>
          ))}
          {r.blocked.map((b, i) => (
            <p key={i} className="text-amber-700 dark:text-amber-300">
              {b}
            </p>
          ))}
        </div>
      </details>
    </div>
  );
}

function Simulator({ d, choose }: { d: TowerData; choose: Decision }) {
  const [result, set] = useState<{
    baseline: State;
    scenario: State;
    input?: unknown;
  }>();
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');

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
    } catch (err) {
      fail((err as Error).message);
    } finally {
      wait(false);
    }
  }

  const plan = result?.baseline.routing?.best;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <SlidersHorizontal className="h-5 w-5 text-signal" />
          Distribution &amp; what-if planner
        </CardTitle>
        <CardDescription>
          Compare a pending order or leave it blank to model stock only.
          Scenario changes are read-only.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <form
          onSubmit={run}
          onReset={() => {
            set(undefined);
            fail('');
          }}
          onChange={() => set(undefined)}
        >
          <fieldset disabled={busy} className="space-y-5">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <label className="space-y-1.5 text-sm font-semibold">
                <span>Pending order</span>
                <Select name="order">
                  <option value="">Stock only</option>
                  {d.orders.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.company} · {o.destination} · {o._id}
                    </option>
                  ))}
                </Select>
              </label>
              <label className="space-y-1.5 text-sm font-semibold">
                <span>Delivery deadline</span>
                <Input name="deadline" type="datetime-local" />
              </label>
              {(
                [
                  ['fuel', 'Fuel ₹/L', 95],
                  ['economy', 'Efficiency km/L', 5],
                  ['hourly', 'Vehicle ₹/hour', 300],
                  ['fixed', 'Dispatch ₹/trip', 250],
                ] as const
              ).map(([key, label, value]) => (
                <label key={key} className="space-y-1.5 text-sm font-semibold">
                  <span>{label}</span>
                  <Input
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

            <div className="rounded-xl border border-border/80 bg-muted/40 p-4 space-y-4">
              <h3 className="font-display text-sm font-bold">Scenario only</h3>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>Demand increase (%)</span>
                  <Input
                    name="demand"
                    type="number"
                    min="0"
                    max="500"
                    defaultValue="0"
                  />
                </label>
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>Stock unavailable</span>
                  <Select name="shortage">
                    <option value="">None</option>
                    {d.capacity.map((w) => (
                      <option key={w.site}>{w.site}</option>
                    ))}
                  </Select>
                </label>
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>Supplier delay (days)</span>
                  <Input
                    name="delay"
                    type="number"
                    min="0"
                    max="180"
                    defaultValue="0"
                  />
                </label>
              </div>
              <div className="space-y-2">
                <span className="block text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Unavailable vehicles
                </span>
                <div className="flex flex-wrap gap-3">
                  {d.drivers.map((v) => (
                    <label
                      key={v._id}
                      className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        name="vehicle"
                        value={v._id}
                        className="h-4 w-4 accent-signal"
                      />
                      {v.name}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" variant="accent">
                {busy ? 'Checking routes…' : 'Compare plans'}
              </Button>
              <Button type="reset" variant="outline">
                Reset
              </Button>
            </div>
          </fieldset>
        </form>

        {error && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </p>
        )}

        {result && (
          <div className="space-y-4">
            <p className="rounded-xl bg-muted/60 p-3 text-xs leading-relaxed text-muted-foreground">
              Estimated incremental cost = km × fuel price ÷ efficiency + hours
              × hourly rate + additional trips × dispatch cost. Shared trips use
              the change to the remaining road route. Savings are estimates only.
            </p>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(['baseline', 'scenario'] as const).map((k) => {
                const s = result[k];
                return (
                  <section
                    key={k}
                    className="rounded-xl border border-border bg-background/60 p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-lg font-bold">
                        {k === 'baseline' ? 'Baseline' : 'What-if'}
                      </h2>
                      <Badge variant={k === 'baseline' ? 'info' : 'warning'}>
                        {risk(s)} stock risks
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {risk(s)} stock risks · {s.alerts.length} supplier alerts ·{' '}
                      {s.rows.filter((r) => r.plan).length} recommendations
                    </p>
                    <Routing s={s} />
                    <details className="pt-2">
                      <summary className="cursor-pointer text-xs font-semibold text-foreground">
                        Stock and recommendations
                      </summary>
                      <div className="mt-3">
                        <StockTable state={s} />
                      </div>
                    </details>
                  </section>
                );
              })}
            </div>
            {plan && (
              <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2">
                <h3 className="font-display text-sm font-bold">
                  Baseline approval only
                </h3>
                <Choices
                  choose={choose}
                  code={{ key: plan.key, input: result.input }}
                  label={'Assign ' + plan.name + ' from ' + plan.site}
                />
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function Tower({ go }: { go: (page: string) => void }) {
  const { events } = useNotifications();
  const query = useQuery({
    queryKey: ['tower'],
    queryFn: () => api<TowerData>('/tower'),
    refetchInterval: 30000,
  });
  const ordersQuery = useQuery({
    queryKey: ['orders'],
    queryFn: () => api<Purchase[]>('/orders'),
  });
  const shipmentsQuery = useQuery({
    queryKey: ['shipments'],
    queryFn: () => api<Shipment[]>('/shipments'),
  });

  const [tab, select] = useState('Overview');
  const [filter, site] = useState('');
  const [message, say] = useState('');
  const [saving, save] = useState(false);
  const [pendingDecision, setPendingDecision] = useState<{
    body: Record<string, unknown>;
    label: string;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState('');

  const d = query.data;
  const orders = ordersQuery.data ?? [];
  const shipments = shipmentsQuery.data ?? [];

  const analytics = useMemo(() => {
    const todayKey = new Date().toLocaleDateString('en-CA');
    const ordersToday = orders.filter(
      (o) => new Date(o.createdAt).toLocaleDateString('en-CA') === todayKey,
    ).length;
    const pendingApprovals = orders.filter((o) => o.state === 'Pending').length;
    const inTransit = shipments.filter((s) =>
      ['Dispatched', 'In Transit', 'Out for Delivery'].includes(s.status),
    ).length;
    const delivered = shipments.filter((s) => s.status === 'Delivered');
    const onTimeCount = delivered.filter((s) => {
      const lastAt = s.history.at(-1)?.at;
      if (!lastAt || !s.eta) return true;
      return Date.parse(lastAt) <= Date.parse(s.eta) + 3600_000;
    }).length;
    const onTimeRate =
      delivered.length > 0
        ? Math.round((onTimeCount / delivered.length) * 100)
        : 100;

    // Build 7-day trend chart from orders & shipments
    const buckets = new Map<string, { day: string; deliveries: number; orders: number }>();
    for (let i = 6; i >= 0; i--) {
      const dt = new Date(Date.now() - i * 86400_000);
      const key = dt.toLocaleDateString('en-CA');
      const label = dt.toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
      });
      buckets.set(key, { day: label, deliveries: 0, orders: 0 });
    }
    for (const o of orders) {
      const key = new Date(o.createdAt).toLocaleDateString('en-CA');
      const row = buckets.get(key);
      if (row) row.orders += 1;
    }
    for (const s of delivered) {
      const at = s.history.at(-1)?.at;
      if (!at) continue;
      const key = new Date(at).toLocaleDateString('en-CA');
      const row = buckets.get(key);
      if (row) row.deliveries += 1;
    }
    const trendData = [...buckets.values()];

    // Order status donut
    const statusMap = new Map<string, number>();
    for (const o of orders) {
      const st = o.shipment?.status ?? (o.state === 'Pending' ? 'Order Placed' : o.state);
      statusMap.set(st, (statusMap.get(st) ?? 0) + 1);
    }
    const statusData = [...statusMap.entries()].map(([name, value]) => ({
      name,
      value,
    }));

    return {
      ordersToday,
      pendingApprovals,
      inTransit,
      onTimeRate,
      trendData,
      statusData,
    };
  }, [orders, shipments]);

  if (!d) {
    return query.error ? (
      <EmptyState
        icon={ShieldAlert}
        title="Control tower unavailable"
        description={query.error.message}
        action={<Button onClick={() => query.refetch()}>Retry</Button>}
      />
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Loading control tower…</p>
        <DashboardSkeleton />
      </div>
    );
  }

  const choose: Decision = (body, label) => {
    setReasonInput('');
    setPendingDecision({ body, label });
  };

  async function submitDecision(e: FormEvent) {
    e.preventDefault();
    if (!pendingDecision || !reasonInput.trim()) return;
    const { body, label } = pendingDecision;
    const reason = reasonInput.trim();
    setPendingDecision(null);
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
    } catch (err) {
      say((err as Error).message);
    } finally {
      await query.refetch();
      save(false);
    }
  }

  const pendingRecs = d.rows.filter(
    (r) => r.plan && !d.rejected.includes(r.plan.key),
  ).length;

  return (
    <div className="tower space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            Supply chain control tower
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Operational records · {risk(d)} stock risks · {pendingRecs}{' '}
            recommendations awaiting review
          </p>
        </div>
        <TabsList ariaLabel="Control tower sections">
          {['Overview', 'Stock & actions', 'Planner', 'Decisions'].map((t) => (
            <TabsTrigger
              key={t}
              layoutId="tower-subtab"
              active={tab === t}
              onClick={() => {
                select(t);
                say('');
              }}
            >
              {t}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>

      {(message || query.error) && (
        <p
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm font-medium text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
        >
          {message || query.error?.message}
        </p>
      )}

      <fieldset disabled={saving} className="space-y-6 min-w-0">
        {tab === 'Overview' ? (
          <>
            {/* Executive & Operational KPIs */}
            <StaggerList className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <StaggerItem>
                <StatCard
                  label="Orders today"
                  value={analytics.ordersToday}
                  icon={PackageCheck}
                  tone="info"
                  trend={orders.length > 0 ? 12 : undefined}
                  onClick={() => go('orders')}
                />
              </StaggerItem>
              <StaggerItem>
                <StatCard
                  label="In transit"
                  value={analytics.inTransit || d.active}
                  icon={Truck}
                  tone="default"
                  onClick={() => go('fleet')}
                />
              </StaggerItem>
              <StaggerItem>
                <StatCard
                  label="Delivered on time"
                  value={analytics.onTimeRate}
                  suffix="%"
                  icon={CheckCircle2}
                  tone="success"
                  trend={4}
                />
              </StaggerItem>
              <StaggerItem>
                <StatCard
                  label="Low-stock items"
                  value={risk(d)}
                  icon={Boxes}
                  tone={risk(d) > 0 ? 'danger' : 'success'}
                  onClick={() => go('inventory')}
                />
              </StaggerItem>
              <StaggerItem>
                <StatCard
                  label="Pending approvals"
                  value={analytics.pendingApprovals + pendingRecs}
                  icon={Clock}
                  tone="warning"
                  onClick={() => go('procurement')}
                />
              </StaggerItem>
            </StaggerList>

            {/* Secondary Operational Strip */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  ['Active trips', d.active, 'fleet', Route],
                  ['Fleet alerts', d.fleetAlerts.length, 'fleet', AlertTriangle],
                  ['Open purchases', d.open, 'procurement', Factory],
                  ['Reserved batches', d.batches, 'procurement', Gauge],
                ] as const
              ).map(([name, value, target, Icon]) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => go(target)}
                  className="flex items-center justify-between rounded-xl border border-border/80 bg-card px-4 py-3 text-left shadow-sm transition hover:border-signal/60"
                >
                  <div>
                    <div className="text-xs font-medium text-muted-foreground">
                      {name}
                    </div>
                    <div className="font-display text-lg font-bold text-foreground tabular-nums">
                      {value}
                    </div>
                  </div>
                  <Icon className="h-4 w-4 text-muted-foreground" />
                </button>
              ))}
            </div>

            {/* Charts + Live Feed */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <Card className="lg:col-span-5">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <TrendingUp className="h-4 w-4 text-signal" />
                    Orders &amp; deliveries (7 days)
                  </CardTitle>
                  <CardDescription>
                    Daily throughput across B2B orders and completed trips
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={analytics.trendData}
                        margin={{ top: 10, right: 8, left: -20, bottom: 0 }}
                      >
                        <defs>
                          <linearGradient id="dmOrders" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                          </linearGradient>
                          <linearGradient id="dmDelivered" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10B981" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#10B981" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 3"
                          vertical={false}
                          stroke="hsl(var(--border))"
                        />
                        <XAxis
                          dataKey="day"
                          fontSize={11}
                          tick={{ fill: 'hsl(var(--muted-foreground))' }}
                          axisLine={false}
                          tickLine={false}
                        />
                        <YAxis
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
                        <Area
                          type="monotone"
                          dataKey="orders"
                          name="Orders"
                          stroke="#2563EB"
                          strokeWidth={2}
                          fill="url(#dmOrders)"
                        />
                        <Area
                          type="monotone"
                          dataKey="deliveries"
                          name="Delivered"
                          stroke="#10B981"
                          strokeWidth={2}
                          fill="url(#dmDelivered)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </CardContent>
              </Card>

              <Card className="lg:col-span-3">
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Order status mix</CardTitle>
                  <CardDescription>
                    {orders.length} total B2B orders
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  {analytics.statusData.length === 0 ? (
                    <div className="flex h-56 items-center justify-center text-xs text-muted-foreground">
                      No customer orders yet
                    </div>
                  ) : (
                    <div className="flex flex-col items-center">
                      <div className="h-44 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <PieChart>
                            <Pie
                              data={analytics.statusData}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={42}
                              outerRadius={68}
                              paddingAngle={3}
                            >
                              {analytics.statusData.map((_, i) => (
                                <Cell
                                  key={i}
                                  fill={DONUT_COLORS[i % DONUT_COLORS.length]}
                                />
                              ))}
                            </Pie>
                            <Tooltip
                              contentStyle={{
                                backgroundColor: 'hsl(var(--popover))',
                                borderColor: 'hsl(var(--border))',
                                borderRadius: '0.75rem',
                                fontSize: '12px',
                              }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                      </div>
                      <div className="flex flex-wrap justify-center gap-2 text-[11px]">
                        {analytics.statusData.map((item, i) => (
                          <span
                            key={item.name}
                            className="inline-flex items-center gap-1 text-muted-foreground"
                          >
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{
                                backgroundColor:
                                  DONUT_COLORS[i % DONUT_COLORS.length],
                              }}
                            />
                            {item.name} ({item.value})
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card className="lg:col-span-4">
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center justify-between text-base">
                    <span>Live activity feed</span>
                    <Badge variant="success">Live</Badge>
                  </CardTitle>
                  <CardDescription>
                    Socket.IO telemetry &amp; recent control tower decisions
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="max-h-56 space-y-2.5 overflow-y-auto pr-1">
                    {events.slice(0, 4).map((ev) => (
                      <div
                        key={ev.id}
                        className="rounded-lg border border-border/70 bg-muted/40 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold text-foreground">
                          <span>{ev.title}</span>
                          {ev.at && (
                            <span className="text-[10px] text-muted-foreground">
                              {new Date(ev.at).toLocaleTimeString('en-IN')}
                            </span>
                          )}
                        </div>
                        {ev.description && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            {ev.description}
                          </p>
                        )}
                      </div>
                    ))}
                    {d.history.slice(0, 4).map((h) => (
                      <div
                        key={h._id}
                        className="rounded-lg border border-border/70 bg-background/60 p-2.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold capitalize text-foreground">
                            {h.action} · {h.outcome}
                          </span>
                          <span className="text-[10px] text-muted-foreground">
                            {new Date(h.createdAt).toLocaleTimeString('en-IN')}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {h.reason}
                        </p>
                      </div>
                    ))}
                    {events.length === 0 && d.history.length === 0 && (
                      <p className="py-8 text-center text-xs text-muted-foreground">
                        Listening for live dispatches and operational events…
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Warehouse Capacity */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-xl font-bold">
                  Warehouse capacity
                </h2>
                <span className="text-xs text-muted-foreground">
                  Includes open purchases, transfers &amp; reserved production
                </span>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {d.capacity.map((w) => {
                  const pct = Math.min(100, Math.max(0, w.percent));
                  const high = w.percent >= 90;
                  return (
                    <Card key={w.site}>
                      <CardContent className="pt-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Warehouse className="h-4 w-4 text-signal" />
                            <h3 className="font-display text-base font-bold">
                              {w.site}
                            </h3>
                          </div>
                          <StatusPill
                            status={high ? 'Near capacity' : 'Healthy'}
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-baseline justify-between text-xs">
                            <span
                              className={cn(
                                'font-semibold',
                                high
                                  ? 'text-amber-700 dark:text-amber-300'
                                  : 'text-foreground',
                              )}
                            >
                              {fmt(w.percent)}% committed
                            </span>
                            <span className="text-muted-foreground tabular-nums">
                              {fmt(w.free)} kg free
                            </span>
                          </div>
                          <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all duration-500',
                                high
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-500',
                              )}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <p className="text-xs text-muted-foreground">
                          {fmt(w.occupied)} occupied · {fmt(w.reserved)} held
                          within stock · {fmt(w.incoming)} inbound
                        </p>

                        <form
                          key={w.limit}
                          className="flex items-end gap-2 pt-1"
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
                          <label className="flex-1 space-y-1 text-xs font-semibold text-muted-foreground">
                            <span>Limit (kg equivalent)</span>
                            <Input
                              type="number"
                              name="limit"
                              min="1"
                              required
                              defaultValue={w.limit}
                            />
                          </label>
                          <Button type="submit" variant="outline" size="md">
                            Set limit
                          </Button>
                        </form>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                Planning weights use 500 sheets per ream and nominal paper area ·
                GSM. One litre or one piece counts as 1 kg equivalent. Capacity
                includes open purchases, transfers and reserved production.
              </p>
            </div>

            {/* Alerts Row */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">
                    Supplier risks · {d.alerts.length}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {!d.alerts.length && (
                    <p className="text-xs text-muted-foreground">
                      No flagged purchases.
                    </p>
                  )}
                  {d.alerts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-xs"
                    >
                      <code className="font-mono">{a.id}</code>
                      <StatusPill
                        status={
                          a.late ? 'Overdue' : a.percent + '% late risk'
                        }
                      />
                      <span className="text-muted-foreground">{a.method}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Fleet alerts</CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  {!d.fleetAlerts.length && (
                    <p className="text-xs text-muted-foreground">
                      No fleet alerts.
                    </p>
                  )}
                  {d.fleetAlerts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs dark:border-amber-900/60 dark:bg-amber-950/30"
                    >
                      <code className="font-mono font-semibold">{a.id}</code>
                      <span className="text-amber-900 dark:text-amber-200">
                        {a.message}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          </>
        ) : tab === 'Stock & actions' ? (
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle>Warehouse stock</CardTitle>
                <CardDescription>
                  Inbound includes outstanding supply. Each approval creates a
                  transfer, reserves a batch or approves a purchase order.
                </CardDescription>
              </div>
              <Select
                aria-label="Warehouse"
                className="sm:w-52"
                value={filter}
                onChange={(e) => site(e.target.value)}
              >
                <option value="">All warehouses</option>
                {d.capacity.map((w) => (
                  <option key={w.site}>{w.site}</option>
                ))}
              </Select>
            </CardHeader>
            <CardContent>
              <StockTable
                state={{
                  ...d,
                  rows: d.rows.filter((r) => !filter || r.site === filter),
                }}
                rejected={d.rejected}
                choose={choose}
              />
            </CardContent>
          </Card>
        ) : tab === 'Planner' ? (
          <Simulator d={d} choose={choose} />
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>Recent decisions</CardTitle>
              <CardDescription>
                Audit trail of approved, rejected, and capacity overrides
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {!d.history.length && (
                <EmptyState title="No decisions recorded." />
              )}
              {d.history.map((h) => (
                <details
                  key={h._id}
                  className="rounded-xl border border-border/80 bg-muted/30 p-3.5 text-sm"
                >
                  <summary className="cursor-pointer font-semibold text-foreground">
                    <span className="capitalize">{h.action}</span> · {h.outcome}{' '}
                    ·{' '}
                    <span className="text-xs font-normal text-muted-foreground">
                      {new Date(h.createdAt).toLocaleString()}
                    </span>
                  </summary>
                  <div className="mt-3 space-y-2 text-xs text-muted-foreground">
                    <p>
                      <strong className="text-foreground">Reason:</strong>{' '}
                      {h.reason} · Admin {h.actor}
                    </p>
                    {h.details?.report && <Compare report={h.details.report} />}
                    <pre className="overflow-x-auto rounded-lg bg-card p-3 font-mono text-[11px] border border-border/70">
                      {JSON.stringify(h.details, null, 2)}
                    </pre>
                  </div>
                </details>
              ))}
            </CardContent>
          </Card>
        )}
      </fieldset>

      {/* Accessible Decision Confirmation Modal */}
      <Modal
        open={!!pendingDecision}
        onClose={() => setPendingDecision(null)}
        title={
          pendingDecision
            ? String(pendingDecision.body.action).toUpperCase() +
              ' · ' +
              pendingDecision.label
            : ''
        }
        description="Enter an operational reason to record this control tower decision."
      >
        <form className="space-y-4" onSubmit={submitDecision}>
          <label className="block space-y-1.5 text-sm font-semibold">
            <span>Reason</span>
            <Input
              autoFocus
              required
              placeholder="e.g. Verified warehouse bin space and dispatch slot"
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setPendingDecision(null)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="accent">
              Confirm decision
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
