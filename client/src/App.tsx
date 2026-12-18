import { DriverStops } from './pages/Lifecycle';
import './pages/driverStops.css';
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, LogOut, Plus, Truck } from 'lucide-react';
import { createSocketClient } from './lib/socket';
import {
  api,
  logout,
  type Fix,
  type FleetTruck,
  type Simulation,
  type Actor,
  type Shipment,
  type Options,
} from './services';
import { lazy, Suspense } from 'react';
import './pages/inventory.css';
import type { Row } from './pages/Inventory';
import { Shop, Orders, type Purchase } from './pages/Orders';
import Tracking from './pages/Tracking';

const Tower = lazy(() => import('./pages/Tower'));
const Procurement = lazy(() => import('./pages/procurement/Procurement'));
const Fleet = lazy(() => import('./pages/Fleet'));
const Inventory = lazy(() => import('./pages/Inventory'));
function Brand() {
  return (
    <strong className="brand">
      <Layers /> Dunder Mifflin
    </strong>
  );
}
function Login() {
  const login = useMutation({
    mutationFn: (data: FormData) =>
      api<{ token: string }>('/auth/login', 'POST', Object.fromEntries(data)),
    onSuccess: ({ token }) => {
      sessionStorage.setItem('token', token);
      location.replace('/');
    },
  });
  return (
    <main className="login">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          login.mutate(new FormData(e.currentTarget));
        }}
      >
        <Brand />
        <small>Paper supply network</small>
        <h1>Shipment tracking</h1>
        <label>
          Work email
          <input type="email" name="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
          />
        </label>
        {login.error && <p role="alert">{login.error.message}</p>}
        <button disabled={login.isPending}>Sign in →</button>
      </form>
    </main>
  );
}
export default function App() {
  const token = sessionStorage.getItem('token');
  const me = useQuery({
    queryKey: ['me'],
    queryFn: () => api<Actor>('/auth/me'),
    enabled: !!token,
    refetchInterval: 30000,
  });
  if (!token) return <Login />;
  if (!me.data)
    return (
      <main>
        {me.error ? (
          <button onClick={() => me.refetch()}>
            Connection failed · Retry
          </button>
        ) : (
          'Signing in…'
        )}
      </main>
    );
  return <Dashboard actor={me.data} />;
}
function Dashboard({ actor }: { actor: Actor }) {
  const cache = useQueryClient();
  const admin = actor.role === 'admin';
  const [live, setLive] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, select] = useState('');
  const customer = actor.role === 'customer';
  const [operational, openOperational] = useState(false);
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
    if (admin)
      for (const event of [
        'connect',
        'inventory:changed',
        'orders:changed',
        'options:changed',
        'procurement:changed',
        'shipments:changed',
      ])
        socket.on(event, () => {
          void cache.invalidateQueries({ queryKey: ['tower'] });
        });
    socket.on('procurement:changed', refreshMill);
    socket.on('inventory:changed', () => {
      refreshStock();
      refreshMill();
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
    if (admin)
      socket.on('simulation:changed', (next: Simulation) =>
        cache.setQueryData<Simulation>(['simulation'], (old) =>
          old && old.revision > next.revision ? old : next,
        ),
      );
    socket.on('orders:changed', refreshOrders);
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
    socket.on('shipments:changed', refresh);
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
  }, [admin, cache]);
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
    },
    onSettled: () => cache.invalidateQueries({ queryKey: ['shipments'] }),
  });
  const rows = (list.data ?? []).filter((s) =>
    (s._id + ' ' + s.stops[0] + ' ' + s.stops.at(-1))
      .toLowerCase()
      .includes(search.trim().toLowerCase()),
  );
  const current = rows.find((s) => s._id === selected) ?? rows[0];
  return (
    <>
      <header>
        <nav>
          <Brand />
          <span className={live ? 'online' : ''}>
            {live ? '● Live' : '○ Reconnecting'}
          </span>
          <span>{actor.name}</span>
          <button aria-label="Sign out" onClick={logout}>
            <LogOut size={18} />
          </button>
        </nav>
      </header>
      <main>
        <small>
          {actor.role === 'delivery' ? 'Delivery person' : actor.role} portal
        </small>
        {(admin || customer) && (
          <div className="tabs">
            {admin && (
              <button
                aria-pressed={page === 'tower'}
                onClick={() => setPage('tower')}
              >
                Control Tower
              </button>
            )}
            {customer && (
              <button
                aria-pressed={page === 'shop'}
                onClick={() => setPage('shop')}
              >
                Shop
              </button>
            )}
            <button
              aria-pressed={page === 'orders'}
              onClick={() => setPage('orders')}
            >
              Orders{pending ? ' (' + pending + ')' : ''}
            </button>
            <button
              aria-pressed={page === 'shipments'}
              onClick={() => setPage('shipments')}
            >
              Shipments
            </button>
            {admin && (
              <button
                aria-pressed={page === 'fleet'}
                onClick={() => setPage('fleet')}
              >
                Live Fleet
              </button>
            )}
            {admin && (
              <button
                aria-pressed={page === 'inventory'}
                onClick={() => setPage('inventory')}
              >
                Inventory
              </button>
            )}
            {admin && (
              <button
                aria-pressed={page === 'procurement'}
                onClick={() => {
                  openOperational(false);
                  setPage('procurement');
                }}
              >
                Procurement
              </button>
            )}
          </div>
        )}
        {page === 'tower' && admin ? (
          <Suspense fallback="Loading control tower…">
            <Tower
              go={(page) => {
                openOperational(true);
                setPage(page);
              }}
            />
          </Suspense>
        ) : page === 'procurement' && admin ? (
          <Suspense fallback="Loading procurement…">
            <Procurement live={live} operational={operational} />
          </Suspense>
        ) : page === 'fleet' && admin ? (
          <Suspense fallback="Loading fleet…">
            <Fleet live={live} track={track} />
          </Suspense>
        ) : page === 'shop' ? (
          <Shop actor={actor} live={live} complete={() => setPage('orders')} />
        ) : page === 'orders' ? (
          orders.error ? (
            <p role="alert">{orders.error.message}</p>
          ) : orders.data ? (
            <Orders
              orders={orders.data}
              admin={admin}
              options={options}
              track={track}
            />
          ) : (
            'Loading orders...'
          )
        ) : page === 'inventory' ? (
          <>
            {stock.error && <p role="alert">{stock.error.message}</p>}
            {stock.data ? (
              <Suspense fallback="Loading inventory...">
                <Inventory rows={stock.data} track={track} />
              </Suspense>
            ) : (
              'Loading inventory...'
            )}
          </>
        ) : (
          <>
            <div className="row">
              <h1>
                {admin
                  ? 'All shipments'
                  : actor.role === 'delivery'
                    ? 'Assigned shipments'
                    : 'My shipments'}
              </h1>
              {admin && (
                <button
                  disabled={!options}
                  onClick={() => {
                    setOpen(!open);
                    save.reset();
                  }}
                >
                  {open ? (
                    'Cancel'
                  ) : (
                    <>
                      <Plus size={17} />
                      New shipment
                    </>
                  )}
                </button>
              )}
            </div>
            {open && options && (
              <form
                className="create"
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
                <label>
                  From
                  <input readOnly value="Bengaluru · Mill & warehouse" />
                </label>
                <label>
                  Destination
                  <select name="destination">
                    {Object.keys(options.routes).map((city) => (
                      <option key={city} value={city}>
                        {city === 'Mumbai' ? city : 'Sriperumbudur (Chennai)'}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Customer
                  <select required name="customer">
                    {options.people
                      .filter((p) => p.role === 'customer')
                      .map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  ETA (local time)
                  <input required name="eta" type="datetime-local" />
                </label>
                <label>
                  Paper
                  <select value={sku} onChange={(e) => setSku(e.target.value)}>
                    <option value="">Tracking only</option>
                    {stock.data
                      ?.filter((r) => r.site === 'Bengaluru')
                      .map((r) => (
                        <option key={r.sku} value={r.sku}>
                          {r.size} / {r.gsm} GSM ({r.available} free)
                        </option>
                      ))}
                  </select>
                </label>
                {sku && (
                  <label>
                    Reams
                    <input
                      type="number"
                      name="reams"
                      min="1"
                      max="1000000"
                      required
                    />
                  </label>
                )}
                <button disabled={save.isPending}>Create shipment</button>
              </form>
            )}
            {(error || list.error || save.error) && (
              <p role="alert">{(error || list.error || save.error)?.message}</p>
            )}
            {actor.role === 'delivery' && (
              <DriverStops items={list.data ?? []} track={track} />
            )}
            <div className="grid">
              <aside>
                <input
                  placeholder="Search tracking ID or destination"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
                {rows.map((s) => (
                  <button
                    key={s._id}
                    className={current === s ? 'active' : ''}
                    onClick={() => {
                      select(s._id);
                      save.reset();
                    }}
                  >
                    <b>
                      <Truck size={17} /> {s.stops[0]} → {s.stops.at(-1)}
                    </b>
                    <code>{s._id}</code>
                    <span>
                      {s.transfer ? 'Transfer / ' : ''}
                      {s.receivedAt ? 'Received' : s.status}
                    </span>
                  </button>
                ))}
              </aside>
              {current ? (
                <Tracking
                  key={current._id}
                  item={current}
                  actor={actor}
                  options={options}
                  busy={save.isPending}
                  update={(body) => save.mutate({ id: current._id, body })}
                />
              ) : (
                <article>
                  {list.isPending
                    ? 'Loading shipments…'
                    : search
                      ? 'No matching shipments.'
                      : 'No shipments yet.'}
                </article>
              )}
            </div>
          </>
        )}
      </main>
    </>
  );
}
