import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MotionConfig } from 'framer-motion';
import {
  MapPin,
  PackageSearch,
  Plus,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { createSocketClient } from './lib/socket';
import {
  api,
  type Actor,
  type Fix,
  type FleetTruck,
  type Options,
  type Shipment,
  type Simulation,
} from './services';
import { ThemeProvider } from './contexts/ThemeContext';
import {
  NotificationProvider,
  useNotifications,
} from './contexts/NotificationContext';
import {
  AdminLayout,
  CustomerLayout,
  DeliveryLayout,
  type AdminPage,
  type CustomerPage,
} from './layouts';
import {
  Button,
  Card,
  CardContent,
  DashboardSkeleton,
  EmptyState,
  Input,
  PageTransition,
  Select,
  StatusPill,
} from './components';
import { Login } from './pages/Login';
import { DriverStops } from './pages/Lifecycle';
import { Shop, Orders, type Purchase } from './pages/Orders';
import Tracking from './pages/Tracking';
import type { Row } from './pages/Inventory';
import { cn } from './lib/utils';

const Tower = lazy(() => import('./pages/Tower'));
const Procurement = lazy(() => import('./pages/procurement/Procurement'));
const Fleet = lazy(() => import('./pages/Fleet'));
const Inventory = lazy(() => import('./pages/Inventory'));

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ThemeProvider>
        <NotificationProvider>
          <AppGate />
        </NotificationProvider>
      </ThemeProvider>
    </MotionConfig>
  );
}

function AppGate() {
  const token = sessionStorage.getItem('token');
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<Actor>('/auth/me'),
    enabled: !!token,
    refetchInterval: 30000,
  });

  if (!token) return <Login />;
  if (!me.data) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-12">
        {me.error ? (
          <EmptyState
            title="Session connection failed"
            description="Could not verify your Dunder Mifflin account. Check your connection and retry."
            action={
              <Button onClick={() => me.refetch()}>
                Connection failed · Retry
              </Button>
            }
          />
        ) : (
          <div className="space-y-4">
            <p className="text-sm font-medium text-muted-foreground">
              Signing in…
            </p>
            <DashboardSkeleton />
          </div>
        )}
      </main>
    );
  }
  return <Dashboard actor={me.data} />;
}

function Dashboard({ actor }: { actor: Actor }) {
  const cache = useQueryClient();
  const { pushEvent, flashEntity, flashedIds } = useNotifications();
  const admin = actor.role === 'admin';
  const customer = actor.role === 'customer';
  const [live, setLive] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, select] = useState('');
  const [operational, openOperational] = useState(false);
  const [driverTab, setDriverTab] = useState<'route' | 'shipments'>('route');

  const [page, setPage] = useState(
    location.hash === '#tower' && admin
      ? 'tower'
      : location.hash === '#procurement' && admin
        ? 'procurement'
        : location.hash === '#fleet' && admin
          ? 'fleet'
          : location.hash === '#inventory' && admin
            ? 'inventory'
            : location.hash === '#shop' && customer
              ? 'shop'
              : location.hash === '#orders' && (admin || customer)
                ? 'orders'
                : 'shipments',
  );

  const orders = useQuery({
    queryKey: ['orders'],
    queryFn: () => api<Purchase[]>('/orders'),
    enabled: admin || customer,
    refetchInterval: live ? false : 5000,
  });
  const pending = orders.data?.filter((o) => o.state === 'Pending').length ?? 0;

  function track(id: string) {
    select(id);
    setSearch('');
    setOpen(false);
    save.reset();
    setPage('shipments');
    cache.invalidateQueries({ queryKey: ['shipments'] });
  }

  const [sku, setSku] = useState('');
  const stock = useQuery({
    queryKey: ['inventory'],
    queryFn: () => api<Row[]>('/inventory'),
    enabled: admin,
    refetchInterval: live ? 60000 : 5000,
  });

  const list = useQuery({
    queryKey: ['shipments'],
    queryFn: () => api<Shipment[]>('/shipments'),
    refetchInterval: live ? false : 5000,
  });

  const { data: options, error } = useQuery({
    queryKey: ['options'],
    queryFn: () => api<Options>('/shipments/options'),
    enabled: admin,
  });

  useEffect(() => {
    window.history.replaceState(
      null,
      '',
      '/' + actor.role + (page === 'shipments' ? '' : '#' + page),
    );
  }, [page, actor.role]);

  useEffect(() => {
    const socket = createSocketClient();
    socket.auth = { token: sessionStorage.getItem('token') };

    const refresh = () => cache.invalidateQueries({ queryKey: ['shipments'] });
    const refreshStock = () =>
      cache.invalidateQueries({ queryKey: ['inventory'] });
    const refreshMill = () => {
      if (admin) cache.invalidateQueries({ queryKey: ['procurement'] });
    };

    if (admin) {
      for (const event of [
        'connect',
        'inventory:changed',
        'orders:changed',
        'options:changed',
        'procurement:changed',
        'shipments:changed',
      ]) {
        socket.on(event, () => {
          void cache.invalidateQueries({ queryKey: ['tower'] });
        });
      }
    }

    socket.on('procurement:changed', () => {
      refreshMill();
      if (admin) {
        pushEvent({
          title: 'Procurement ledger updated',
          description: 'Purchase orders, receipts, or mill batches refreshed.',
          tone: 'info',
        });
      }
    });

    socket.on('inventory:changed', () => {
      refreshStock();
      refreshMill();
      if (admin) {
        pushEvent({
          title: 'Warehouse inventory updated',
          description: 'Stock levels and forecasts recalculated.',
          tone: 'warning',
        });
      }
    });

    const refreshOrders = () =>
      cache.invalidateQueries({ queryKey: ['orders'] });
    const refreshCatalog = () =>
      cache.invalidateQueries({ queryKey: ['catalog'] });
    const refreshCart = () => cache.invalidateQueries({ queryKey: ['cart'] });

    socket.on('cart:changed', refreshCart);
    socket.on('options:changed', () => {
      cache.invalidateQueries({ queryKey: ['options'] });
      cache.invalidateQueries({ queryKey: ['shipments', 'fleet'] });
    });

    socket.on(
      'gps:position',
      ({
        id,
        gps,
        estimate,
      }: {
        id: string;
        gps: Fix;
        estimate: Shipment['estimate'];
      }) => {
        flashEntity(id);
        const apply = <T extends Shipment | FleetTruck>(s: T): T =>
          s._id === id && (s.gps?.step ?? 0) < gps.step
            ? { ...s, gps, estimate, eta: estimate?.arrival ?? s.eta }
            : s;
        cache.setQueryData<Shipment[]>(['shipments'], (rows) =>
          rows?.map(apply),
        );
        if (admin)
          cache.setQueryData<FleetTruck[]>(['shipments', 'fleet'], (rows) =>
            rows?.map(apply),
          );
        cache.setQueryData<Purchase[]>(['orders'], (rows) =>
          rows?.map((o) => {
            if (!o.shipment) return o;
            const shipment = apply(o.shipment);
            return shipment === o.shipment ? o : { ...o, shipment, estimate };
          }),
        );
      },
    );

    if (admin) {
      socket.on('simulation:changed', (next: Simulation) =>
        cache.setQueryData<Simulation>(['simulation'], (old) =>
          old && old.revision > next.revision ? old : next,
        ),
      );
    }

    socket.on('orders:changed', () => {
      refreshOrders();
      pushEvent({
        title: 'Order status updated',
        description: 'A customer order changed state.',
        tone: 'info',
      });
    });

    socket.on('catalog:changed', refreshCatalog);

    socket.on('connect', () => {
      refreshMill();
      if (admin) cache.invalidateQueries({ queryKey: ['simulation'] });
      refreshCart();
      cache.invalidateQueries({ queryKey: ['options'] });
      refreshOrders();
      refreshCatalog();
      setLive(true);
      refreshStock();
      refresh();
    });

    socket.on('shipments:changed', () => {
      refresh();
      pushEvent({
        title: 'Shipment milestone recorded',
        description: 'Live tracking timeline and fleet positions updated.',
        tone: 'success',
      });
    });

    socket.on('disconnect', () => setLive(false));
    socket.on('connect_error', () => setLive(false));

    const retry = setInterval(() => {
      if (!socket.active) socket.connect();
    }, 5000);
    socket.connect();

    return () => {
      clearInterval(retry);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [admin, cache, flashEntity, pushEvent]);

  const save = useMutation({
    mutationFn: ({ id, body }: { id?: string; body: unknown }) =>
      api<Shipment>(
        id ? '/shipments/' + id : '/shipments',
        id ? 'PATCH' : 'POST',
        body,
      ),
    onSuccess: (item) => {
      select(item._id);
      setSku('');
      setOpen(false);
      setSearch('');
      flashEntity(item._id);
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ['shipments'] }),
  });

  const rows = (list.data ?? []).filter((s) =>
    (s._id + ' ' + s.stops[0] + ' ' + s.stops.at(-1))
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const current = rows.find((s) => s._id === selected) ?? rows[0];

  const content =
    page === 'tower' && admin ? (
      <Suspense fallback={<DashboardSkeleton />}>
        <Tower
          go={(nextPage) => {
            openOperational(true);
            setPage(nextPage);
          }}
        />
      </Suspense>
    ) : page === 'procurement' && admin ? (
      <Suspense fallback={<DashboardSkeleton />}>
        <Procurement live={live} operational={operational} />
      </Suspense>
    ) : page === 'fleet' && admin ? (
      <Suspense fallback={<DashboardSkeleton />}>
        <Fleet live={live} track={track} />
      </Suspense>
    ) : page === 'shop' ? (
      <Shop actor={actor} live={live} complete={() => setPage('orders')} />
    ) : page === 'orders' ? (
      orders.error ? (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
        >
          {orders.error.message}
        </p>
      ) : orders.data ? (
        <Orders
          orders={orders.data}
          admin={admin}
          options={options}
          track={track}
        />
      ) : (
        <DashboardSkeleton />
      )
    ) : page === 'inventory' ? (
      <>
        {stock.error && (
          <p
            role="alert"
            className="mb-4 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {stock.error.message}
          </p>
        )}
        {stock.data ? (
          <Suspense fallback={<DashboardSkeleton />}>
            <Inventory rows={stock.data} track={track} />
          </Suspense>
        ) : (
          <DashboardSkeleton />
        )}
      </>
    ) : (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
              {admin
                ? 'All shipments'
                : actor.role === 'delivery'
                  ? 'Assigned shipments'
                  : 'My shipments'}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {admin
                ? 'Dispatch, assign drivers, and monitor real-time telemetry across routes.'
                : actor.role === 'delivery'
                  ? 'Your active route stops, pickup confirmations, and proof-of-delivery handoffs.'
                  : 'Live GPS progress, route checkpoints, and estimated arrival times.'}
            </p>
          </div>
          {admin && (
            <Button
              variant={open ? 'outline' : 'accent'}
              disabled={!options}
              onClick={() => {
                setOpen(!open);
                save.reset();
              }}
            >
              {open ? (
                <>
                  <X className="h-4 w-4" />
                  Cancel
                </>
              ) : (
                <>
                  <Plus className="h-4 w-4" />
                  New shipment
                </>
              )}
            </Button>
          )}
        </div>

        {open && options && (
          <Card className="border-signal/50">
            <CardContent className="pt-6">
              <form
                className="create grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 items-end"
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  save.mutate({
                    body: {
                      destination: data.get('destination'),
                      customer: data.get('customer'),
                      cargo: sku
                        ? {
                            requestId: crypto.randomUUID(),
                            sku,
                            quantity: Number(data.get('reams')),
                          }
                        : undefined,
                      eta: new Date(String(data.get('eta'))).toISOString(),
                    },
                  });
                }}
              >
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>From</span>
                  <Input readOnly value="Bengaluru · Mill & warehouse" />
                </label>
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>Destination</span>
                  <Select name="destination">
                    {Object.keys(options.routes).map((city) => (
                      <option key={city} value={city}>
                        {city === 'Mumbai' ? city : 'Sriperumbudur (Chennai)'}
                      </option>
                    ))}
                  </Select>
                </label>
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>Customer</span>
                  <Select required name="customer">
                    {options.people
                      .filter((p) => p.role === 'customer')
                      .map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                        </option>
                      ))}
                  </Select>
                </label>
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>ETA (local time)</span>
                  <Input required name="eta" type="datetime-local" />
                </label>
                <label className="space-y-1.5 text-sm font-semibold">
                  <span>Paper</span>
                  <Select
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                  >
                    <option value="">Tracking only</option>
                    {stock.data
                      ?.filter((r) => r.site === 'Bengaluru')
                      .map((r) => (
                        <option key={r.sku} value={r.sku}>
                          {r.size} / {r.gsm} GSM ({r.available} free)
                        </option>
                      ))}
                  </Select>
                </label>
                {sku && (
                  <label className="space-y-1.5 text-sm font-semibold">
                    <span>Reams</span>
                    <Input
                      type="number"
                      name="reams"
                      min="1"
                      max="1000000"
                      required
                    />
                  </label>
                )}
                <div className="sm:col-span-2 lg:col-span-1">
                  <Button
                    type="submit"
                    variant="accent"
                    className="w-full"
                    disabled={save.isPending}
                  >
                    Create shipment
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}

        {(error || list.error || save.error) && (
          <p
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-medium text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
          >
            {(error || list.error || save.error)?.message}
          </p>
        )}

        {actor.role === 'delivery' && (
          <DriverStops items={list.data ?? []} track={track} />
        )}

        <div
          id="driver-shipments-section"
          className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start"
        >
          {/* Shipments List Rail */}
          <aside className="lg:col-span-4 rounded-xl border border-border/80 bg-card p-3.5 shadow-card lg:sticky lg:top-20 lg:max-h-[78vh] flex flex-col gap-3">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                className="pl-9"
                placeholder="Search tracking ID or destination"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto pr-0.5 max-h-[300px] lg:max-h-[calc(78vh-76px)]">
              {rows.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  {list.isPending
                    ? 'Loading shipments…'
                    : search
                      ? 'No matching shipments.'
                      : 'No shipments yet.'}
                </p>
              ) : (
                rows.map((s) => {
                  const isActive = current === s;
                  const isFlashed = flashedIds.has(s._id);
                  return (
                    <button
                      key={s._id}
                      type="button"
                      className={cn(
                        'w-full rounded-xl border p-3 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        isActive
                          ? 'active border-signal bg-amber-50/70 shadow-sm dark:border-signal dark:bg-amber-950/30'
                          : 'border-border/70 bg-background/50 hover:border-navy-300 hover:bg-muted/60',
                        isFlashed && 'live-flash',
                      )}
                      onClick={() => {
                        select(s._id);
                        save.reset();
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <b className="inline-flex items-center gap-1.5 text-sm font-bold text-foreground">
                          <Truck
                            className={cn(
                              'h-4 w-4 shrink-0',
                              isActive ? 'text-signal' : 'text-muted-foreground',
                            )}
                          />
                          <span className="truncate">
                            {s.stops[0]} → {s.stops.at(-1)}
                          </span>
                        </b>
                        <StatusPill
                          status={s.receivedAt ? 'Received' : s.status}
                          pulse={
                            s.status === 'In Transit' ||
                            s.status === 'Out for Delivery'
                          }
                        />
                      </div>
                      <code className="mt-1.5 block truncate font-mono text-[11px] text-muted-foreground">
                        {s._id}
                      </code>
                      <span className="mt-1 block text-xs font-medium text-muted-foreground">
                        {s.transfer ? 'Transfer / ' : ''}
                        {s.receivedAt ? 'Received' : s.status}
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Active Tracking Detail */}
          <div className="lg:col-span-8 min-w-0">
            {current ? (
              <Tracking
                key={current._id}
                item={current}
                actor={actor}
                options={options}
                busy={save.isPending}
                update={(body) => save.mutate({ id: current._id, body })}
              />
            ) : list.isPending ? (
              <DashboardSkeleton />
            ) : (
              <article>
                <EmptyState
                  icon={search ? PackageSearch : MapPin}
                  title={search ? 'No matching shipments.' : 'No shipments yet.'}
                  description={
                    search
                      ? 'Try clearing your filter or searching another destination.'
                      : 'Active shipments and live tracking telemetry will appear here once dispatched.'
                  }
                />
              </article>
            )}
          </div>
        </div>
      </div>
    );

  const wrapped: ReactNode = (
    <PageTransition pageKey={page}>{content}</PageTransition>
  );

  if (admin) {
    return (
      <AdminLayout
        actor={actor}
        live={live}
        page={page as AdminPage}
        onSelectPage={(next) => {
          if (next === 'procurement') openOperational(false);
          setPage(next);
        }}
        pendingOrders={pending}
        shipments={list.data ?? []}
        onTrackShipment={track}
      >
        {wrapped}
      </AdminLayout>
    );
  }

  if (customer) {
    return (
      <CustomerLayout
        actor={actor}
        live={live}
        page={page as CustomerPage}
        onSelectPage={(next) => setPage(next)}
        pendingOrders={pending}
        shipments={list.data ?? []}
        onTrackShipment={track}
      >
        {wrapped}
      </CustomerLayout>
    );
  }

  return (
    <DeliveryLayout
      actor={actor}
      live={live}
      shipments={list.data ?? []}
      onTrackShipment={track}
      activeTab={driverTab}
      onSelectTab={setDriverTab}
    >
      {wrapped}
    </DeliveryLayout>
  );
}
