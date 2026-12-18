import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Award,
  ClipboardCheck,
  FileText,
  IndianRupee,
  Package,
  Plus,
  Search,
  Trophy,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../../services';
import { Editor } from './Editor';
import { type Data, money, date, siteName } from './types';
import { SupplierCard, MaterialCard, Mill } from './Directories';
import { draft, materialForm, supplierForm, type EditorSpec } from './forms';
import { PurchaseCard } from './Purchases';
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
  Select,
  StatCard,
  TabsList,
  TabsTrigger,
} from '@/components';
import { cn } from '@/lib/utils';

function gradeFor(score?: number | null): {
  grade: 'A' | 'B' | 'C' | 'D' | '—';
  variant: 'success' | 'info' | 'warning' | 'danger' | 'secondary';
} {
  if (score === null || score === undefined)
    return { grade: '—', variant: 'secondary' };
  if (score >= 85) return { grade: 'A', variant: 'success' };
  if (score >= 70) return { grade: 'B', variant: 'info' };
  if (score >= 55) return { grade: 'C', variant: 'warning' };
  return { grade: 'D', variant: 'danger' };
}

function TrendChart({
  values,
  months,
  height = 140,
}: {
  values: (number | null)[];
  months: string[];
  height?: number;
}) {
  const data = months.map((m, i) => ({
    month: m.slice(5),
    score: values[i] ?? 0,
  }));
  return (
    <div style={{ height }} className="w-full min-w-[180px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
          <CartesianGrid
            vertical={false}
            stroke="hsl(var(--border))"
            strokeDasharray="3 3"
          />
          <XAxis
            dataKey="month"
            fontSize={11}
            tick={{ fill: 'hsl(var(--muted-foreground))' }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            fontSize={10}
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
            name="Score"
            dataKey="score"
            fill="#F59E0B"
            radius={[5, 5, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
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
  const [tab, setTab] = useState('Overview');
  const [search, find] = useState('');
  const [status, filter] = useState('All');
  const [page, go] = useState(1);
  const [material, choose] = useState('');
  const [quantity, amount] = useState('1');
  const [spec, open] = useState<EditorSpec>();
  const [notice, message] = useState('');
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
  if (!d) {
    return query.error ? (
      <Card>
        <CardContent className="pt-6 space-y-3">
          <p role="alert" className="text-sm font-medium text-destructive">
            {query.error.message}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => query.refetch()}>Retry</Button>
            {source !== 'operational' && (
              <Button
                variant="outline"
                onClick={() => selectSource('operational')}
              >
                Show operational records
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    ) : (
      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Loading procurement…</p>
        <DashboardSkeleton />
      </div>
    );
  }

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
  const suppliers = d.suppliers.filter(matches);
  const materials = d.materials.filter(matches);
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

  const ratedSuppliers = [...d.suppliers]
    .filter((x) => x.score)
    .sort((a, b) => (b.score?.total ?? 0) - (a.score?.total ?? 0));

  const comparisonChartData = ratedSuppliers.slice(0, 6).map((x) => ({
    name: x.name.length > 14 ? x.name.slice(0, 14) + '…' : x.name,
    onTime: x.score?.onTime ?? 0,
    fulfillment: x.score?.fulfillment ?? 0,
    quality: x.score?.quality ?? 0,
  }));

  return (
    <div className="procurement space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            Procurement &amp; mill
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Supplier scorecards, raw material bins, purchase orders, and mill
            production batches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {d.synthetic && (
            <Badge variant="warning">Synthetic data · isolated balances</Badge>
          )}
          {d.hasSynthetic && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted-foreground">
              <span>Records</span>
              <Select
                aria-label="Procurement records"
                className="w-44"
                value={d.synthetic ? 'synthetic' : 'operational'}
                onChange={(e) => selectSource(e.target.value)}
              >
                <option value="synthetic">Synthetic records</option>
                <option value="operational">Operational records</option>
              </Select>
            </label>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <TabsList ariaLabel="Procurement sections" className="w-full justify-start overflow-x-auto">
        {sections.map((t) => (
          <TabsTrigger
            key={t}
            layoutId="procurement-subtab"
            active={tab === t}
            onClick={() => show(t)}
          >
            {t}
          </TabsTrigger>
        ))}
      </TabsList>

      {query.isFetching && (
        <small className="block text-xs text-muted-foreground">Updating…</small>
      )}

      {query.error && (
        <p
          role="alert"
          className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          <span>{query.error.message}</span>
          <Button size="sm" variant="outline" onClick={() => query.refetch()}>
            Retry
          </Button>
        </p>
      )}

      {notice && (
        <p
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-semibold text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300"
        >
          {notice}
        </p>
      )}

      {tab === 'Overview' ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <StatCard
              label="Drafts"
              value={s.drafts}
              icon={FileText}
              tone="warning"
              onClick={() => show('Purchase orders', 'Draft')}
            />
            <StatCard
              label="Open POs"
              value={s.open}
              icon={Package}
              tone="info"
              onClick={() => show('Purchase orders', 'Open')}
            />
            <StatCard
              label="Inspections"
              value={s.inspections}
              icon={ClipboardCheck}
              tone="default"
              onClick={() => show('Purchase orders', 'Pending inspection')}
            />
            <StatCard
              label="Payable"
              displayValue={money(s.outstanding)}
              icon={IndianRupee}
              tone="warning"
              onClick={() => show('Purchase orders', 'Outstanding')}
            />
            <StatCard
              label="Shortages"
              value={shortages.length}
              icon={AlertTriangle}
              tone={shortages.length > 0 ? 'danger' : 'success'}
              onClick={() => show('Materials', 'All')}
            />
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
                <div>
                  <CardTitle className="text-base">
                    Supplier performance
                  </CardTitle>
                  <CardDescription>
                    Weighted score by month · {s.count} purchase orders
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => show('Scorecard')}
                >
                  Compare suppliers
                </Button>
              </CardHeader>
              <CardContent>
                <TrendChart values={s.trend} months={d.months} height={190} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">
                  Delivery alerts · {s.alerts.length}
                </CardTitle>
                <CardDescription>
                  High-risk or overdue inbound supplier orders
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2 max-h-56 overflow-y-auto">
                {!s.alerts.length && (
                  <p className="py-8 text-center text-xs text-muted-foreground">
                    No high-risk or overdue orders.
                  </p>
                )}
                {s.alerts.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => show('Purchase orders', 'All', a.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/80 bg-muted/40 px-3 py-2 text-left text-xs hover:bg-muted"
                  >
                    <span className="font-semibold text-foreground">
                      {a.name} · {date(a.due)}
                    </span>
                    <Badge variant={a.overdue ? 'danger' : 'warning'}>
                      {a.overdue ? 'Overdue' : a.percent + '% late risk'}
                    </Badge>
                  </button>
                ))}
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Material shortages</CardTitle>
              <CardDescription>
                Raw materials currently below safety minimum across warehouses
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 max-h-60 overflow-y-auto">
              {!shortages.length && (
                <p className="py-4 text-xs text-muted-foreground">
                  No raw materials below minimum.
                </p>
              )}
              {shortages.map((b) => (
                <button
                  key={b.id + b.site}
                  type="button"
                  onClick={() => {
                    choose(b.id);
                    setWarehouse(b.site);
                    amount(String(b.short));
                    show('Scorecard');
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/60 px-4 py-2.5 text-left text-xs font-semibold text-amber-950 hover:bg-amber-100/70 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200"
                >
                  <span>
                    {siteName(b.site)} · {b.name} · Short {b.short} {b.unit} →
                    Find suppliers
                  </span>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-5">
          {tab === 'Scorecard' && (
            <>
              {/* Ranked Leaderboard + Comparison Chart */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <Card className="lg:col-span-5">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Trophy className="h-4 w-4 text-signal" />
                      Supplier Leaderboard
                    </CardTitle>
                    <CardDescription>
                      Graded A–D by delivery, quality, fulfillment &amp; price
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {ratedSuppliers.length === 0 ? (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        Close purchase orders to unlock supplier grades.
                      </p>
                    ) : (
                      ratedSuppliers.slice(0, 5).map((x, idx) => {
                        const g = gradeFor(x.score?.total);
                        return (
                          <div
                            key={x._id}
                            className="flex items-center justify-between gap-3 rounded-xl border border-border/70 bg-muted/30 px-3.5 py-2.5"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-navy-800 text-xs font-bold text-white dark:bg-signal dark:text-navy-900">
                                #{idx + 1}
                              </span>
                              <div className="min-w-0">
                                <div className="truncate text-sm font-bold text-foreground">
                                  {x.name}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  {x.score?.count} orders · On-time{' '}
                                  {x.score?.onTime}%
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-mono text-sm font-bold tabular-nums">
                                {x.score?.total}/100
                              </span>
                              <Badge variant={g.variant}>
                                Grade {g.grade}
                              </Badge>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </CardContent>
                </Card>

                <Card className="lg:col-span-7">
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Award className="h-4 w-4 text-signal" />
                      On-Time vs Fill Rate vs Quality
                    </CardTitle>
                    <CardDescription>
                      Benchmarking active suppliers across core SLA pillars
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {comparisonChartData.length === 0 ? (
                      <div className="flex h-52 items-center justify-center text-xs text-muted-foreground">
                        No rated supplier metrics yet
                      </div>
                    ) : (
                      <div className="h-56 w-full">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={comparisonChartData}
                            margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
                          >
                            <CartesianGrid
                              vertical={false}
                              stroke="hsl(var(--border))"
                              strokeDasharray="3 3"
                            />
                            <XAxis
                              dataKey="name"
                              fontSize={11}
                              tick={{ fill: 'hsl(var(--muted-foreground))' }}
                              axisLine={false}
                              tickLine={false}
                            />
                            <YAxis
                              domain={[0, 100]}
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
                            <Legend wrapperStyle={{ fontSize: '11px' }} />
                            <Bar
                              name="On-time %"
                              dataKey="onTime"
                              fill="#2563EB"
                              radius={[4, 4, 0, 0]}
                            />
                            <Bar
                              name="Fill rate %"
                              dataKey="fulfillment"
                              fill="#10B981"
                              radius={[4, 4, 0, 0]}
                            />
                            <Bar
                              name="Quality %"
                              dataKey="quality"
                              fill="#F59E0B"
                              radius={[4, 4, 0, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              {/* Qualified Suppliers Recommendation Box */}
              <Card>
                <CardHeader>
                  <CardTitle className="text-lg">Qualified suppliers</CardTitle>
                  <CardDescription>
                    Reliability 45% · reference price 30% · lead time 15% ·
                    available capacity 10%. Unrated suppliers start at 50 for
                    reliability. Minimum order quantities apply.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Select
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
                    </Select>
                    <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                      <span className="shrink-0">
                        Required {selected?.unit}
                      </span>
                      <Input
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
                    <p className="text-xs text-muted-foreground">
                      No qualifying active offers. Check availability and
                      material mappings.
                    </p>
                  )}

                  <div className="space-y-2.5">
                    {d.qualified.slice(0, 5).map((o) => {
                      const g = gradeFor(o.rank);
                      return (
                        <div
                          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5"
                          key={o.supplier}
                        >
                          <div className="space-y-1">
                            <div className="flex items-center gap-2">
                              <Badge variant={g.variant}>
                                Grade {g.grade}
                              </Badge>
                              <b className="text-sm font-bold text-foreground">
                                {o.rank}/100 · {o.name}
                              </b>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {money(o.price)} per {selected?.unit} ·{' '}
                              {o.available} available · {o.lead} days · MOQ{' '}
                              {o.minimum} · Reliability{' '}
                              {o.reliability ?? 'Unrated'}
                            </p>
                          </div>
                          <Button
                            variant="accent"
                            size="sm"
                            disabled={query.isFetching}
                            onClick={() =>
                              draft(open, d, undefined, o, warehouse)
                            }
                          >
                            Draft {o.quantity} units
                          </Button>
                        </div>
                      );
                    })}
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">
                    Late delivery risk
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 text-xs text-muted-foreground">
                  {d.model ? (
                    <>
                      <p>
                        Synthetic training data · Logistic regression ·{' '}
                        {d.model.version} · {d.model.train} training orders
                      </p>
                      {(['validation', 'test'] as const).map((k) => {
                        const v = d.model![k];
                        return (
                          <p key={k} className="font-mono">
                            {k} · {v.n} orders · AUC {v.auc.toFixed(3)} ·
                            accuracy {v.accuracy.toFixed(3)} · precision{' '}
                            {v.precision.toFixed(3)} · recall{' '}
                            {v.recall.toFixed(3)} · Brier {v.brier.toFixed(3)}
                          </p>
                        );
                      })}
                    </>
                  ) : (
                    <p>
                      Rule-based estimates use previous late deliveries,
                      lead-time slack and season. No validated real-data model
                      is installed.
                    </p>
                  )}
                </CardContent>
              </Card>

              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold">
                  Supplier comparison
                </h3>
                <p className="text-xs text-muted-foreground">
                  Closed orders only · 35% final delivery by deadline, 30%
                  accepted / received, 20% received / ordered, 15% average
                  reference price / paid unit price capped at 100%. Trends show
                  the last six months.
                </p>
              </div>
            </>
          )}

          {['Suppliers', 'Materials', 'Scorecard', 'Purchase orders'].includes(
            tab,
          ) && (
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="pl-9"
                  placeholder={
                    po ? 'Find PO, supplier or material' : 'Search by name'
                  }
                  value={search}
                  onChange={(e) => {
                    find(e.target.value);
                    go(1);
                  }}
                />
              </div>
              <Select
                aria-label="Status filter"
                className="w-full sm:w-48"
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
              </Select>
              {tab === 'Suppliers' && (
                <Button
                  variant="accent"
                  onClick={() => supplierForm(open)}
                >
                  <Plus className="h-4 w-4" />
                  New supplier
                </Button>
              )}
              {tab === 'Materials' && (
                <Button
                  variant="accent"
                  onClick={() => materialForm(open)}
                >
                  <Plus className="h-4 w-4" />
                  New raw material
                </Button>
              )}
              {po && (
                <Button variant="accent" onClick={() => draft(open, d)}>
                  <Plus className="h-4 w-4" />
                  New purchase order
                </Button>
              )}
            </div>
          )}

          {tab === 'Suppliers' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {suppliers.slice(offset, offset + size).map((x) => (
                <SupplierCard key={x._id} s={x} d={d} open={open} />
              ))}
            </div>
          )}

          {tab === 'Materials' && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {materials.slice(offset, offset + size).map((m) => (
                <MaterialCard key={m._id} m={m} d={d} open={open} />
              ))}
            </div>
          )}

          {tab === 'Scorecard' && (
            <div className="space-y-4">
              {suppliers.slice(offset, offset + size).map((x) => {
                const g = gradeFor(x.score?.total);
                return (
                  <Card key={x._id}>
                    <CardContent className="pt-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                      <div className="space-y-2 flex-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <Badge variant={g.variant}>Grade {g.grade}</Badge>
                          <b className="font-display text-base font-bold text-foreground">
                            #{d.suppliers.indexOf(x) + 1} · {x.name} ·{' '}
                            {x.score ? x.score.total + '/100' : 'Unrated'}
                          </b>
                        </div>
                        {x.score && (
                          <p
                            className={cn(
                              'text-xs font-medium',
                              x.score.total < 70
                                ? 'text-amber-700 dark:text-amber-300'
                                : 'text-muted-foreground',
                            )}
                          >
                            {x.score.count} orders · On time {x.score.onTime}% ·
                            Quality {x.score.quality}% · Fulfillment{' '}
                            {x.score.fulfillment}% · Price {x.score.price}%
                          </p>
                        )}
                      </div>
                      <div className="w-full md:w-72">
                        <TrendChart
                          values={x.trend}
                          months={d.months}
                          height={110}
                        />
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {po && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {d.orders.map((o) => (
                <PurchaseCard key={o._id} o={o} open={open} d={d} />
              ))}
            </div>
          )}

          {tab === 'Manufacturing' && (
            <Mill open={open} d={d} offset={offset} />
          )}

          {tab === 'Ledger' && (
            <div className="space-y-3">
              {d.movements.map((x) => (
                <Card key={x._id}>
                  <CardContent className="pt-4 space-y-1">
                    <b className="text-sm font-bold text-foreground">
                      {x.kind} ·{' '}
                      {d.materials.find((m) => m._id === x.material)?.name} ·{' '}
                      {siteName(x.site)}
                    </b>
                    <p className="text-xs text-muted-foreground">
                      On-hand change {x.quantity} · Reservation change{' '}
                      {x.reserved}
                    </p>
                    <code className="block font-mono text-[11px] text-muted-foreground">
                      {new Date(x.at).toLocaleString()} · {x.reference} ·{' '}
                      {x.actor}
                    </code>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}

          {!count && tab !== 'Manufacturing' && (
            <EmptyState title="No matching records." />
          )}

          {(count > size || page > 1) && (
            <div className="flex items-center justify-between gap-4 pt-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => go(page - 1)}
              >
                Previous
              </Button>
              <span className="text-xs font-medium text-muted-foreground">
                Page {page} of {Math.ceil(count / size)}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page * size >= count}
                onClick={() => go(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </div>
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
