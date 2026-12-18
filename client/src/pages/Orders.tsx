import { RoadMap, DropPoint } from './RoadMap';
import { Lifecycle } from './Lifecycle';
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  Clock,
  Eye,
  FileText,
  Layers,
  MapPin,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  ShoppingCart,
  Trash2,
  Truck,
  Warehouse,
} from 'lucide-react';
import { api, type Actor, type Options, type Shipment } from '../services';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardSkeleton,
  EmptyState,
  Input,
  Select,
  Sheet,
  StaggerItem,
  StaggerList,
  StatusPill,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
} from '@/components';
import { useNotifications } from '@/contexts/NotificationContext';
import { cn } from '@/lib/utils';

const warehouse = (name: string) =>
  name === 'Sriperumbudur' ? 'Chennai (Sriperumbudur)' : name;

type Paper = {
  pinCenter?: [number, number];
  nearest?: string;
  supply: { site: string; available: number }[];
  name: string;
  sku: string;
  gsm: number;
  price: number;
  available: number;
  simulated: boolean;
};

type Line = { sku: string; quantity: number; price: number; name: string };

export type Purchase = {
  cities?: Shipment['cities'];
  routeState?: string;
  origin?: string;
  nearest?: string;
  pin?: string;
  _id: string;
  company: string;
  contact: string;
  phone: string;
  address: string;
  destination: string;
  state: string;
  total: number;
  lines: Line[];
  shipment?: Shipment;
  estimate?: Shipment['estimate'];
  createdAt: string;
};

const money = (amount: number) => '₹' + amount.toLocaleString('en-IN');
type Cart = Record<string, number>;

const CUSTOMER_STEPS = [
  'Placed',
  'Packed',
  'Dispatched',
  'Out for delivery',
  'Delivered',
] as const;

function resolveStepIndex(order: Purchase): number {
  const st = order.shipment?.status;
  if (!st || order.state === 'Pending') return 0;
  if (st === 'Confirmed' || st === 'Processing' || st === 'Ready for Dispatch')
    return 1;
  if (st === 'Dispatched' || st === 'In Transit') return 2;
  if (st === 'Out for Delivery') return 3;
  if (st === 'Delivered') return 4;
  return 0;
}

function CustomerProgressStepper({ order }: { order: Purchase }) {
  if (['Rejected', 'Cancelled'].includes(order.state)) return null;
  const activeIdx = resolveStepIndex(order);
  return (
    <div className="rounded-xl border border-border/70 bg-muted/35 p-3.5">
      <div className="grid grid-cols-5 gap-1.5">
        {CUSTOMER_STEPS.map((label, idx) => {
          const done = idx <= activeIdx;
          const current = idx === activeIdx;
          return (
            <div key={label} className="flex flex-col items-center text-center gap-1.5">
              <div className="flex w-full items-center">
                <div
                  className={cn(
                    'h-1 flex-1 rounded-full',
                    idx === 0
                      ? 'bg-transparent'
                      : idx <= activeIdx
                        ? 'bg-emerald-500'
                        : 'bg-border',
                  )}
                />
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-colors',
                    done
                      ? 'bg-emerald-500 text-white'
                      : 'border border-border bg-card text-muted-foreground',
                    current &&
                      order.shipment?.status !== 'Delivered' &&
                      'ring-2 ring-signal ring-offset-1 ring-offset-background',
                  )}
                >
                  {done && idx < activeIdx ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    idx + 1
                  )}
                </span>
                <div
                  className={cn(
                    'h-1 flex-1 rounded-full',
                    idx === CUSTOMER_STEPS.length - 1
                      ? 'bg-transparent'
                      : idx < activeIdx
                        ? 'bg-emerald-500'
                        : 'bg-border',
                  )}
                />
              </div>
              <span
                className={cn(
                  'text-[10px] font-semibold leading-tight sm:text-[11px]',
                  done ? 'text-foreground' : 'text-muted-foreground',
                )}
              >
                {label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function Shop({
  actor,
  live,
  complete,
}: {
  actor: Actor;
  live: boolean;
  complete: () => void;
}) {
  const cache = useQueryClient();
  const reduced = useReducedMotion();
  const [justAdded, setJustAdded] = useState<string>('');
  const key = 'cart:' + actor.id;

  const basket = useQuery({
    queryKey: ['cart'],
    refetchInterval: live ? false : 5000,
    queryFn: async () => {
      const saved = await api<{ items: Cart; exists: boolean }>('/cart');
      const old = sessionStorage.getItem(key);
      if (old && !saved.exists) {
        const items = JSON.parse(old) as Cart;
        const migrated = await api<{ items: Cart }>('/cart', 'PUT', { items });
        sessionStorage.removeItem(key);
        return migrated.items;
      }
      sessionStorage.removeItem(key);
      return saved.items;
    },
  });

  const persist = useMutation({
    scope: { id: key },
    mutationFn: (items: Cart) =>
      api<{ items: Cart }>('/cart', 'PUT', {
        items: Object.fromEntries(
          Object.entries(items).filter(([, q]) => q > 0),
        ),
      }),
    onSuccess: (saved) => cache.setQueryData(['cart'], saved.items),
    onSettled: () => cache.invalidateQueries({ queryKey: ['cart'] }),
  });

  const cart = (persist.isPending ? persist.variables : basket.data) ?? {};
  const [pin, setPin] = useState(
    () => sessionStorage.getItem(key + ':pin') ?? '',
  );
  const [dropoff, setDropoff] = useState<[number, number]>();
  const validPin = /^[1-9]\d{5}$/.test(pin);
  const requestKey = key + ':checkout';

  const { data: all, error: catalogError } = useQuery({
    queryKey: ['catalog', 'all'],
    queryFn: () => api<Paper[]>('/orders/catalog'),
    refetchInterval: live ? false : 5000,
  });
  const { data: local, error } = useQuery({
    enabled: validPin,
    retry: false,
    queryKey: ['catalog', pin],
    queryFn: () => api<Paper[]>('/orders/catalog?pin=' + pin),
    refetchInterval: live ? false : 5000,
  });

  function update(next: Cart) {
    persist.mutate(next);
    sessionStorage.removeItem(requestKey);
  }

  const submit = useMutation({
    mutationFn: (body: unknown) => api('/orders', 'POST', body),
    onSuccess: () => {
      cache.setQueryData(['cart'], {});
      sessionStorage.removeItem(requestKey);
      complete();
    },
    onError: (e) => {
      if (
        e.message.includes('Review your cart') ||
        e.message.includes('Checkout unavailable')
      )
        sessionStorage.removeItem(requestKey);
    },
    onSettled: () => {
      cache.invalidateQueries({ queryKey: ['cart'] });
      cache.invalidateQueries({ queryKey: ['catalog'] });
      cache.invalidateQueries({ queryKey: ['orders'] });
    },
  });

  const data = local ?? all;
  if (basket.error)
    return (
      <p
        role="alert"
        className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
      >
        {basket.error.message}
      </p>
    );
  if (!data || basket.isPending)
    return (
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {catalogError?.message ?? 'Loading products…'}
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <CardSkeleton lines={3} />
          <CardSkeleton lines={3} />
          <CardSkeleton lines={3} />
        </div>
      </div>
    );

  const items = data.filter((p) => p.sku in cart);
  const origin =
    local &&
    items[0]?.supply.find((s) =>
      items.every((p) =>
        p.supply.some((v) => v.site === s.site && v.available >= cart[p.sku]),
      ),
    )?.site;
  const invalid =
    !!error ||
    !origin ||
    items.some((p) => cart[p.sku] < 1 || cart[p.sku] > p.available);
  const total = items.reduce((sum, p) => sum + cart[p.sku] * p.price, 0);
  const totalReams = items.reduce((sum, p) => sum + cart[p.sku], 0);

  return (
    <div className="store space-y-6">
      {/* Header + PIN Checker */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            Paper shop
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Sold by the ream (500 sheets){' '}
            {data.some((p) => p.simulated) && '· Includes simulated stock'}
          </p>
        </div>

        <Card className="w-full md:w-auto md:min-w-[390px] border-signal/40">
          <CardContent className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center">
            <label className="flex-1 space-y-1 text-xs font-semibold text-foreground">
              <span>Delivery PIN code</span>
              <div className="relative">
                <MapPin className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-signal" />
                <Input
                  className="pl-8 font-mono"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  placeholder="Enter 6 digits"
                  maxLength={6}
                  disabled={submit.isPending}
                  value={pin}
                  onChange={(e) => {
                    const value = e.target.value.replace(/\D/g, '');
                    setPin(value);
                    setDropoff(undefined);
                    sessionStorage.setItem(key + ':pin', value);
                    sessionStorage.removeItem(requestKey);
                    submit.reset();
                  }}
                />
              </div>
            </label>
            <div className="flex-1 text-xs">
              {error ? (
                <p role="alert" className="font-medium text-destructive">
                  {error.message}
                </p>
              ) : local?.[0]?.nearest ? (
                <p className="text-emerald-700 dark:text-emerald-300 font-medium">
                  Nearest warehouse: {warehouse(local[0].nearest)}. One
                  warehouse ships the whole cart.
                </p>
              ) : (
                <p className="text-muted-foreground">
                  Enter your PIN to check local availability.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {persist.error && (
        <p
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"
        >
          {persist.error.message}
        </p>
      )}

      <div className="shopping grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        {/* Product Catalogue Grid */}
        <div className="papers lg:col-span-7 xl:col-span-8 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {data.length === 0 && (
            <div className="sm:col-span-2">
              <EmptyState
                icon={ShoppingBag}
                title="No paper products available."
              />
            </div>
          )}
          {data.map((p) => {
            const qty = cart[p.sku] ?? 0;
            const outOfStock = p.available < 1;
            const isHighlighted = justAdded === p.sku;
            return (
              <motion.article
                key={p.sku}
                whileHover={reduced ? undefined : { y: -2 }}
                transition={{ duration: 0.16 }}
                className="flex flex-col justify-between rounded-2xl border border-border/80 bg-card p-5 shadow-card transition-shadow hover:shadow-elevated"
              >
                <div className="space-y-3">
                  {/* Visual Paper Spec Banner */}
                  <div className="flex items-center justify-between rounded-xl bg-paper-soft px-3.5 py-2.5 dark:bg-navy-900/70">
                    <div className="flex items-center gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-navy-800 text-amber-400 dark:bg-signal dark:text-navy-900">
                        <Layers className="h-4 w-4" />
                      </span>
                      <span className="font-mono text-xs font-semibold text-muted-foreground">
                        {p.sku}
                      </span>
                    </div>
                    <span className="badge inline-flex items-center rounded-full border border-amber-300/80 bg-amber-100/90 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/60 dark:text-amber-300">
                      {p.gsm} GSM
                    </span>
                  </div>

                  <div>
                    <h3 className="font-display text-lg font-bold text-foreground">
                      {p.name}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      500 sheets / ream · High-opacity B2B mill stock
                    </p>
                  </div>

                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-sm text-muted-foreground">
                      <strong className="font-display text-xl font-extrabold text-foreground">
                        {money(p.price)}
                      </strong>{' '}
                      / ream
                    </div>
                    <StatusPill
                      status={
                        outOfStock
                          ? 'Out of Stock'
                          : p.available + ' reams available'
                      }
                    />
                  </div>

                  {p.supply.length > 1 && (
                    <p className="rounded-lg bg-muted/50 px-2.5 py-1.5 text-[11px] text-muted-foreground">
                      {p.supply
                        .map((s) => warehouse(s.site) + ' ' + s.available)
                        .join(' · ')}
                    </p>
                  )}
                </div>

                <div className="mt-4 pt-3 border-t border-border/60 flex items-center gap-2">
                  {qty > 0 && (
                    <div className="inline-flex items-center rounded-lg border border-border bg-muted/40">
                      <button
                        type="button"
                        aria-label={'Decrease ' + p.sku}
                        disabled={submit.isPending}
                        onClick={() => {
                          const next = { ...cart };
                          if (qty <= 1) delete next[p.sku];
                          else next[p.sku] = qty - 1;
                          update(next);
                        }}
                        className="flex h-9 w-8 items-center justify-center text-foreground hover:bg-muted rounded-l-lg"
                      >
                        <Minus className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[2rem] text-center font-mono text-xs font-bold tabular-nums">
                        {qty}
                      </span>
                      <button
                        type="button"
                        aria-label={'Increase ' + p.sku}
                        disabled={submit.isPending || qty >= p.available}
                        onClick={() => update({ ...cart, [p.sku]: qty + 1 })}
                        className="flex h-9 w-8 items-center justify-center text-foreground hover:bg-muted rounded-r-lg disabled:opacity-40"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}

                  <Button
                    variant={isHighlighted ? 'success' : 'accent'}
                    className="flex-1"
                    disabled={
                      submit.isPending || outOfStock || qty >= p.available
                    }
                    onClick={() => {
                      update({ ...cart, [p.sku]: qty + 1 });
                      setJustAdded(p.sku);
                      window.setTimeout(() => {
                        setJustAdded((curr) => (curr === p.sku ? '' : curr));
                      }, 900);
                    }}
                  >
                    {outOfStock ? 'Out of Stock' : 'Add to cart'}
                  </Button>
                </div>
              </motion.article>
            );
          })}
        </div>

        {/* Sticky Cart Drawer / Panel (preserves .cart form > button selector!) */}
        <article className="cart lg:col-span-5 xl:col-span-4 rounded-2xl border border-border/90 bg-card p-5 shadow-elevated lg:sticky lg:top-20 space-y-4">
          <div className="flex items-center justify-between border-b border-border/70 pb-3">
            <h2 className="flex items-center gap-2 font-display text-lg font-bold">
              <ShoppingCart className="h-5 w-5 text-signal" />
              Your cart
            </h2>
            {totalReams > 0 && (
              <Badge variant="accent">{totalReams} reams</Badge>
            )}
          </div>

          {!items.length ? (
            <div className="py-8 text-center space-y-2">
              <FileText className="mx-auto h-8 w-8 text-muted-foreground/60" />
              <p className="text-sm text-muted-foreground">
                Add paper to start an order.
              </p>
            </div>
          ) : (
            <form
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (invalid) return;
                const request =
                  sessionStorage.getItem(requestKey) ?? crypto.randomUUID();
                sessionStorage.setItem(requestKey, request);
                submit.mutate({
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                  pin,
                  dropoff,
                  requestId: request,
                  payment: 'COD',
                  lines: items.map((p) => ({
                    sku: p.sku,
                    price: p.price,
                    quantity: cart[p.sku],
                  })),
                });
              }}
            >
              <div className="space-y-2.5">
                {items.map((p) => (
                  <div
                    className="rounded-xl border border-border/70 bg-muted/30 p-3 space-y-2"
                    key={p.sku}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <b className="text-xs font-bold text-foreground">
                        {p.name} · {p.gsm} GSM
                      </b>
                      <span className="font-mono text-xs font-bold text-foreground">
                        {money(cart[p.sku] * p.price)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Input
                        aria-label={'Reams ' + p.sku}
                        type="number"
                        min="1"
                        required
                        max={p.available}
                        value={cart[p.sku] || ''}
                        disabled={submit.isPending}
                        onChange={(e) =>
                          update({ ...cart, [p.sku]: Number(e.target.value) })
                        }
                        className="h-8 w-24 font-mono text-xs"
                      />
                      <Button
                        className="remove"
                        variant="softDestructive"
                        size="icon"
                        aria-label={'Remove ' + p.sku}
                        type="button"
                        disabled={submit.isPending}
                        onClick={() => {
                          const next = { ...cart };
                          delete next[p.sku];
                          update(next);
                        }}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                    {cart[p.sku] > p.available && (
                      <p role="alert" className="text-xs font-medium text-destructive">
                        Only {p.available} available. Adjust or remove this
                        item.
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between rounded-xl bg-navy-800 px-4 py-3 text-white dark:bg-navy-900">
                <b className="text-xs font-semibold uppercase tracking-wider text-navy-200">
                  Total · COD
                </b>
                <strong className="font-display text-lg font-extrabold text-amber-300">
                  {money(total)}
                </strong>
              </div>

              <div className="space-y-3 border-t border-border/70 pt-3">
                <h3 className="font-display text-sm font-bold">
                  Deliver to {actor.name}
                </h3>

                <label className="block space-y-1 text-xs font-semibold text-foreground">
                  <span>Contact name</span>
                  <Input
                    name="contact"
                    required
                    minLength={2}
                    maxLength={100}
                    autoComplete="name"
                    placeholder="Receiving manager"
                  />
                </label>

                <label className="block space-y-1 text-xs font-semibold text-foreground">
                  <span>Phone</span>
                  <Input
                    type="tel"
                    name="phone"
                    required
                    autoComplete="tel"
                    maxLength={19}
                    placeholder="10-digit mobile"
                  />
                </label>

                {origin ? (
                  <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">
                    Ships from <b>{warehouse(origin)}</b>
                    {origin !== items[0].nearest
                      ? ' (regional stock insufficient)'
                      : ''}{' '}
                    to {pin}
                  </p>
                ) : local ? (
                  <p
                    role="alert"
                    className="rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300"
                  >
                    Out of Stock. No eligible warehouse can fill this cart.
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Enter a valid delivery PIN above.
                  </p>
                )}

                <label className="block space-y-1 text-xs font-semibold text-foreground">
                  <span>Delivery address</span>
                  <Textarea
                    name="address"
                    required
                    minLength={8}
                    maxLength={400}
                    autoComplete="street-address"
                    placeholder="Street, loading dock, city"
                  />
                </label>

                {local?.[0]?.pinCenter && (
                  <DropPoint
                    key={pin}
                    center={local[0].pinCenter}
                    point={dropoff}
                    select={(point) => {
                      setDropoff(point);
                      sessionStorage.removeItem(requestKey);
                    }}
                  />
                )}
              </div>

              <p className="text-[11px] text-muted-foreground">
                Cash on delivery only
              </p>

              {submit.error && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {submit.error.message}
                </p>
              )}

              {/* Direct child <button> inside .cart form preserved for Playwright! */}
              <button
                type="submit"
                disabled={invalid || submit.isPending || persist.isPending}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-signal px-5 text-sm font-bold text-navy-900 shadow-sm transition hover:bg-signal-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
              >
                {submit.isPending ? 'Placing order…' : 'Place COD order'}
              </button>
            </form>
          )}
        </article>
      </div>
    </div>
  );
}

export function Orders({
  orders,
  admin,
  options,
  track,
}: {
  orders: Purchase[];
  admin: boolean;
  options?: Options;
  track: (id: string) => void;
}) {
  const { flashedIds } = useNotifications();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('All');
  const [inspectOrder, setInspectOrder] = useState<Purchase | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const st =
        o.shipment?.status ??
        (o.state === 'Pending' ? 'Order Placed' : o.state);
      const matchStatus =
        statusFilter === 'All' ||
        (statusFilter === 'Pending' && o.state === 'Pending') ||
        (statusFilter === 'Active' &&
          !['Delivered', 'Cancelled', 'Rejected'].includes(st) &&
          o.state !== 'Pending') ||
        st === statusFilter;
      const matchText =
        !q ||
        (o._id + ' ' + o.company + ' ' + o.destination + ' ' + o.contact)
          .toLowerCase()
          .includes(q);
      return matchStatus && matchText;
    });
  }, [orders, search, statusFilter]);

  const pendingOrders = admin
    ? filtered.filter((o) => o.state === 'Pending')
    : [];
  const otherOrders = admin
    ? filtered.filter((o) => o.state !== 'Pending')
    : filtered;

  return (
    <div className="purchases space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            {admin ? 'Customer orders' : 'My orders'}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {admin
              ? 'Review pending B2B orders, inspect road plans, and assign drivers.'
              : 'Track fulfillment stages, delivery ETAs, and shipment progress.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search order or company…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <Select
            aria-label="Filter order status"
            className="w-40"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            {['All', 'Pending', 'Active', 'Delivered', 'Cancelled'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </div>
      </div>

      {!orders.length && (
        <article>
          <EmptyState
            icon={Package}
            title="No orders yet."
            description="Orders placed from the Dunder Mifflin paper shop will appear here."
          />
        </article>
      )}

      {/* Pending Queue (always immediately accessible for Admin 1-click assignment) */}
      {admin && pendingOrders.length > 0 && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-bold">
              Pending dispatch assignment
            </h2>
            <Badge variant="warning">{pendingOrders.length}</Badge>
          </div>
          <div className="space-y-4">
            {pendingOrders.map((o) => (
              <OrderCard
                key={o._id}
                order={o}
                admin={admin}
                options={options}
                track={track}
                flashed={flashedIds.has(o._id)}
              />
            ))}
          </div>
        </div>
      )}

      {/* Admin Data Table for Processed / Active / Historical Orders */}
      {admin && otherOrders.length > 0 && (
        <Card>
          <CardContent className="pt-5 space-y-3">
            <h2 className="font-display text-lg font-bold">All orders</h2>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>Items</TableHead>
                  <TableHead>Origin → Dest</TableHead>
                  <TableHead>COD Total</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {otherOrders.map((o) => {
                  const statusLabel =
                    o.shipment?.status ??
                    (o.state === 'Pending' ? 'Order Placed' : o.state);
                  return (
                    <TableRow
                      key={o._id}
                      className={cn(flashedIds.has(o._id) && 'live-flash')}
                    >
                      <TableCell>
                        <code className="font-mono text-xs">{o._id.slice(-8)}</code>
                        <div className="text-[11px] text-muted-foreground">
                          {new Date(o.createdAt).toLocaleDateString('en-IN')}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="font-semibold text-foreground">
                          {o.company}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {o.contact}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs">
                        {o.lines
                          .map((l) => `${l.sku} × ${l.quantity}`)
                          .join(', ')}
                      </TableCell>
                      <TableCell className="text-xs">
                        {o.origin ? warehouse(o.origin) : '—'} → {o.destination}
                      </TableCell>
                      <TableCell className="font-mono font-semibold tabular-nums">
                        {money(o.total)}
                      </TableCell>
                      <TableCell>
                        <StatusPill status={statusLabel} />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setInspectOrder(o)}
                          >
                            <Eye className="h-3.5 w-3.5" />
                            Details
                          </Button>
                          {o.shipment && (
                            <Button
                              size="sm"
                              variant="accent"
                              onClick={() => track(o.shipment!._id)}
                            >
                              Track shipment
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Customer Orders List */}
      {!admin && filtered.length > 0 && (
        <StaggerList className="space-y-4">
          {filtered.map((o) => (
            <StaggerItem key={o._id}>
              <OrderCard
                order={o}
                admin={admin}
                options={options}
                track={track}
                flashed={flashedIds.has(o._id)}
              />
            </StaggerItem>
          ))}
        </StaggerList>
      )}

      {/* Admin Side Sheet for Inspecting Any Order */}
      <Sheet
        open={!!inspectOrder}
        onClose={() => setInspectOrder(null)}
        title={
          inspectOrder ? `${inspectOrder.company} · ${money(inspectOrder.total)}` : ''
        }
        description={inspectOrder ? `Order ${inspectOrder._id}` : undefined}
      >
        {inspectOrder && (
          <OrderCard
            order={inspectOrder}
            admin={admin}
            options={options}
            track={(id) => {
              setInspectOrder(null);
              track(id);
            }}
          />
        )}
      </Sheet>
    </div>
  );
}

function OrderCard({
  order: o,
  admin,
  options,
  track,
  flashed = false,
}: {
  order: Purchase;
  admin: boolean;
  options?: Options;
  track: (id: string) => void;
  flashed?: boolean;
}) {
  const cache = useQueryClient();
  const [driverId, setDriverId] = useState('');
  const [reject, setReject] = useState(false);

  const cancel = useMutation({
    mutationFn: () => api('/orders/' + o._id, 'DELETE'),
    onSettled: () => cache.invalidateQueries({ queryKey: ['orders'] }),
  });

  const decide = useMutation({
    mutationFn: (body: unknown) => api('/orders/' + o._id, 'PATCH', body),
    onSettled: () => {
      cache.invalidateQueries({ queryKey: ['orders'] });
      cache.invalidateQueries({ queryKey: ['shipments'] });
    },
  });

  const statusText =
    o.shipment?.status ?? (o.state === 'Pending' ? 'Order Placed' : o.state);

  return (
    <article
      className={cn(
        'rounded-2xl border border-border/80 bg-card p-5 shadow-card space-y-4 sm:p-6',
        flashed && 'live-flash',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-foreground sm:text-xl">
            {o.company} · {money(o.total)} COD
          </h2>
          <code className="mt-1 block font-mono text-xs text-muted-foreground">
            {o._id} · {new Date(o.createdAt).toLocaleString('en-IN')}
          </code>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {o.shipment &&
            o.estimate &&
            o.estimate.remainingMetres > 0 &&
            o.shipment.status !== 'Cancelled' &&
            o.shipment.status !== 'Delivered' && (
              <Badge variant="info" className="gap-1">
                <Clock className="h-3 w-3" />
                ETA{' '}
                {new Date(o.estimate.arrival).toLocaleTimeString('en-IN', {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </Badge>
            )}
          <StatusPill
            status={statusText}
            pulse={
              statusText === 'In Transit' || statusText === 'Out for Delivery'
            }
          />
        </div>
      </div>

      {/* Customer 5-Step Progress Stepper */}
      {!admin && <CustomerProgressStepper order={o} />}

      {/* Line Items */}
      <div className="divide-y divide-border/70 rounded-xl border border-border/70 bg-muted/25 px-4">
        {o.lines.map((l) => (
          <div
            className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
            key={l.sku}
          >
            <b className="font-semibold text-foreground">
              {l.name} · {l.sku}
            </b>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {l.quantity} × {money(l.price)} ={' '}
              <strong className="text-foreground">
                {money(l.quantity * l.price)}
              </strong>
            </span>
          </div>
        ))}
      </div>

      {/* Address & Warehouse Meta */}
      <div className="grid grid-cols-1 gap-2 rounded-xl bg-muted/35 p-3.5 text-xs text-muted-foreground sm:grid-cols-2">
        <div>
          <span className="font-semibold text-foreground">Recipient:</span>{' '}
          {o.contact} · {o.phone}
        </div>
        <div>
          <span className="font-semibold text-foreground">Destination:</span>{' '}
          {o.address} · {o.destination} {o.pin}
        </div>
        {o.origin && (
          <div className="sm:col-span-2 flex items-center gap-1.5">
            <Warehouse className="h-3.5 w-3.5 text-signal" />
            <span>
              Warehouse: <strong className="text-foreground">{warehouse(o.origin)}</strong>
              {o.nearest && o.nearest !== o.origin
                ? ' (fallback from ' + warehouse(o.nearest) + ')'
                : ''}
            </span>
          </div>
        )}
      </div>

      {o.origin && !['Rejected', 'Cancelled'].includes(o.state) && (
        <details className="rounded-xl border border-border/70 bg-background/50 px-4 py-2.5">
          <summary className="cursor-pointer text-xs font-semibold text-foreground">
            Order timeline
          </summary>
          <div className="mt-3">
            <Lifecycle shipment={o.shipment} createdAt={o.createdAt} />
          </div>
        </details>
      )}

      {o.routeState && o.state === 'Pending' && (
        <RoadMap
          cities={o.cities}
          id={o._id}
          state={o.routeState}
          estimate={o.estimate}
        />
      )}

      {o.shipment &&
        o.estimate &&
        o.estimate.remainingMetres > 0 &&
        o.shipment.status !== 'Cancelled' &&
        o.shipment.status !== 'Delivered' && (
          <p className="text-xs font-medium text-muted-foreground">
            {o.estimate.multiplier ? 'Simulated ETA' : 'Estimated arrival'} ·{' '}
            {new Date(o.estimate.arrival).toLocaleString()}
            {o.estimate.multiplier && (
              <>
                {' '}
                · Demo finish ·{' '}
                {o.estimate.paused
                  ? 'Paused'
                  : o.estimate.demoEndsAt
                    ? new Date(o.estimate.demoEndsAt).toLocaleString()
                    : 'Pending'}
              </>
            )}
          </p>
        )}

      <div className="flex flex-wrap items-center gap-2.5">
        {o.shipment && (
          <Button variant="accent" onClick={() => track(o.shipment!._id)}>
            <Truck className="h-4 w-4" />
            Track shipment
          </Button>
        )}

        {((!admin && o.state === 'Pending') ||
          (admin &&
            o.shipment &&
            [
              'Assigned',
              'Confirmed',
              'Processing',
              'Ready for Dispatch',
            ].includes(o.shipment.status))) && (
          <Button
            className="remove"
            variant="softDestructive"
            disabled={cancel.isPending}
            onClick={() => {
              if (
                window.confirm(
                  'Cancel this order and release the reserved stock?',
                )
              )
                cancel.mutate();
            }}
          >
            Cancel order
          </Button>
        )}
      </div>

      {/* Admin Route-Aware Driver Assignment */}
      {admin &&
        o.state === 'Pending' &&
        (reject ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 dark:border-red-900/60 dark:bg-red-950/30">
            <b className="mr-auto text-sm text-red-800 dark:text-red-200">
              Reject and release stock?
            </b>
            <Button
              variant="destructive"
              size="sm"
              disabled={decide.isPending}
              onClick={() => decide.mutate({ action: 'reject' })}
            >
              Confirm rejection
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReject(false)}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <form
            className="movement grid grid-cols-1 gap-3 rounded-xl border border-border bg-muted/40 p-4 sm:grid-cols-2 lg:grid-cols-4 items-end"
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              decide.mutate({
                action: 'accept',
                driver: data.get('driver'),
                deadline: data.get('deadline')
                  ? new Date(String(data.get('deadline'))).toISOString()
                  : undefined,
                eta: data.get('eta')
                  ? new Date(String(data.get('eta'))).toISOString()
                  : undefined,
              });
            }}
          >
            <label className="space-y-1 text-xs font-semibold text-foreground">
              <span>Delivery person</span>
              <Select
                required
                name="driver"
                defaultValue=""
                onChange={(e) => setDriverId(e.target.value)}
              >
                <option value="">Select driver</option>
                {options?.people
                  .filter((p) => p.role === 'delivery')
                  .map((p) => (
                    <option key={p._id} value={p._id}>
                      {p.name}
                    </option>
                  ))}
              </Select>
            </label>
            {o.routeState && (
              <label className="space-y-1 text-xs font-semibold text-foreground">
                <span>Delivery deadline (optional)</span>
                <Input name="deadline" type="datetime-local" />
              </label>
            )}
            {!o.estimate && (
              <label className="space-y-1 text-xs font-semibold text-foreground">
                <span>ETA (local time)</span>
                <Input type="datetime-local" required name="eta" />
              </label>
            )}
            <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-2">
              <Button
                type="submit"
                variant="accent"
                disabled={decide.isPending}
                className="flex-1"
              >
                Accept and assign
              </Button>
              <Button
                className="remove"
                variant="softDestructive"
                type="button"
                disabled={decide.isPending}
                onClick={() => setReject(true)}
              >
                Reject
              </Button>
            </div>
            {driverId && options?.limits && (
              <p className="sm:col-span-2 lg:col-span-4 text-xs text-muted-foreground">
                Capacity ·{' '}
                {options.people.find((p) => p._id === driverId)?.driver
                  ?.capacityReams ?? options.limits.capacity}{' '}
                reams. Maximum extra travel · {options.limits.km} km and{' '}
                {options.limits.minutes} min.
              </p>
            )}
          </form>
        ))}

      {cancel.error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {cancel.error.message}
        </p>
      )}
      {decide.error && (
        <p role="alert" className="text-xs font-medium text-destructive">
          {decide.error.message}
        </p>
      )}
    </article>
  );
}
