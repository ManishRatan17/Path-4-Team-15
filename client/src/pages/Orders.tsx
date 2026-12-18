import { RoadMap, DropPoint } from './RoadMap';
import { Lifecycle } from './Lifecycle';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Layers, ShoppingCart, Trash2 } from 'lucide-react';
import { api, type Actor, type Options, type Shipment } from '../services';
import './orders.css';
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
  const key = 'cart:' + actor.id;
  const basket = useQuery({
    queryKey: ['cart'],
    refetchInterval: live ? false : 5000,
    queryFn: async () => {
      const saved = await api<{ items: Cart; exists: boolean }>('/cart');
      // Import a cart from the pre-migration client once, without replacing a saved cart.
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
  if (basket.error) return <p role="alert">{basket.error.message}</p>;
  if (!data || basket.isPending)
    return <p>{catalogError?.message ?? 'Loading products…'}</p>;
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
  return (
    <div className="store">
      <h1>Paper shop</h1>
      {persist.error && <p role="alert">{persist.error.message}</p>}
      <p>
        Sold by the ream{' '}
        {data.some((p) => p.simulated) && '· Includes simulated stock'}
      </p>
      <div className="movement">
        <label style={{ maxWidth: 230 }}>
          Delivery PIN code
          <input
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
        </label>
        {error ? (
          <p role="alert">{error.message}</p>
        ) : local?.[0]?.nearest ? (
          <p>
            Nearest warehouse: {warehouse(local[0].nearest)}. One warehouse
            ships the whole cart.
          </p>
        ) : (
          <p>Enter your PIN to check local availability.</p>
        )}
      </div>
      <div className="shopping">
        <div className="papers">
          {data.length === 0 && <p>No paper products available.</p>}
          {data.map((p) => (
            <article key={p.sku}>
              <div className="row">
                <Layers color="#078674" />
                <span className="badge">{p.gsm} GSM</span>
              </div>
              <h3>{p.name}</h3>
              <div>
                <strong>{money(p.price)}</strong> / ream
              </div>
              <p>
                {p.available > 0
                  ? p.available + ' reams available'
                  : 'Out of Stock'}
              </p>
              {p.supply.length > 1 && (
                <p>
                  {p.supply
                    .map((s) => warehouse(s.site) + ' ' + s.available)
                    .join(' · ')}
                </p>
              )}
              <button
                disabled={
                  submit.isPending ||
                  p.available < 1 ||
                  (cart[p.sku] ?? 0) >= p.available
                }
                onClick={() =>
                  update({ ...cart, [p.sku]: (cart[p.sku] ?? 0) + 1 })
                }
              >
                {p.available > 0 ? 'Add to cart' : 'Out of Stock'}
              </button>
            </article>
          ))}
        </div>
        <article className="cart">
          <h2>
            <ShoppingCart size={21} /> Your cart
          </h2>
          {!items.length ? (
            <p>Add paper to start an order.</p>
          ) : (
            <form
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
              {items.map((p) => (
                <div className="event" key={p.sku}>
                  <b>
                    {p.name} · {p.gsm} GSM
                  </b>
                  <div className="row">
                    <input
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
                    />
                    {money(cart[p.sku] * p.price)}
                    <button
                      className="remove"
                      aria-label={'Remove ' + p.sku}
                      type="button"
                      disabled={submit.isPending}
                      onClick={() => {
                        const next = { ...cart };
                        delete next[p.sku];
                        update(next);
                      }}
                    >
                      <Trash2 size={17} />
                    </button>
                  </div>
                  {cart[p.sku] > p.available && (
                    <p role="alert">
                      Only {p.available} available. Adjust or remove this item.
                    </p>
                  )}
                </div>
              ))}
              <div className="row">
                <b>Total · COD</b>
                <strong>{money(total)}</strong>
              </div>
              <h3>Deliver to {actor.name}</h3>
              <label>
                Contact name
                <input
                  name="contact"
                  required
                  minLength={2}
                  maxLength={100}
                  autoComplete="name"
                />
              </label>
              <label>
                Phone
                <input
                  type="tel"
                  name="phone"
                  required
                  autoComplete="tel"
                  maxLength={19}
                />
              </label>
              {origin ? (
                <p>
                  Ships from <b>{warehouse(origin)}</b>
                  {origin !== items[0].nearest
                    ? ' (regional stock insufficient)'
                    : ''}{' '}
                  to {pin}
                </p>
              ) : local ? (
                <p role="alert">
                  Out of Stock. No eligible warehouse can fill this cart.
                </p>
              ) : (
                <p>Enter a valid delivery PIN above.</p>
              )}
              <label>
                Delivery address
                <textarea
                  name="address"
                  required
                  minLength={8}
                  maxLength={400}
                  autoComplete="street-address"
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
              <p>Cash on delivery only</p>
              {submit.error && <p role="alert">{submit.error.message}</p>}
              <button
                disabled={invalid || submit.isPending || persist.isPending}
              >
                Place COD order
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
  return (
    <div className="purchases">
      <h1>{admin ? 'Customer orders' : 'My orders'}</h1>
      {!orders.length && <article>No orders yet.</article>}
      {orders.map((o) => (
        <OrderCard
          key={o._id}
          order={o}
          admin={admin}
          options={options}
          track={track}
        />
      ))}
    </div>
  );
}
function OrderCard({
  order: o,
  admin,
  options,
  track,
}: {
  order: Purchase;
  admin: boolean;
  options?: Options;
  track: (id: string) => void;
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
  return (
    <article>
      <div className="row">
        <h2>
          {o.company} · {money(o.total)} COD
        </h2>
        <strong className="badge">
          {o.shipment?.status ??
            (o.state === 'Pending' ? 'Order Placed' : o.state)}
        </strong>
      </div>
      <code>
        {o._id} · {new Date(o.createdAt).toLocaleString('en-IN')}
      </code>
      {o.lines.map((l) => (
        <div className="row event" key={l.sku}>
          <b>
            {l.name} · {l.sku}
          </b>
          <span>
            {l.quantity} × {money(l.price)} = {money(l.quantity * l.price)}
          </span>
        </div>
      ))}
      <p>
        {o.contact} · {o.phone}
      </p>
      <p>
        {o.address} · {o.destination} {o.pin}
      </p>
      {o.origin && (
        <p>
          Warehouse: <strong>{warehouse(o.origin)}</strong>
          {o.nearest && o.nearest !== o.origin
            ? ' (fallback from ' + warehouse(o.nearest) + ')'
            : ''}
        </p>
      )}
      {o.origin && !['Rejected', 'Cancelled'].includes(o.state) && (
        <details>
          <summary>Order timeline</summary>
          <Lifecycle shipment={o.shipment} createdAt={o.createdAt} />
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
          <p>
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
      {o.shipment && (
        <button onClick={() => track(o.shipment!._id)}>Track shipment</button>
      )}
      {admin &&
        o.state === 'Pending' &&
        (reject ? (
          <div className="row">
            <b>Reject and release stock?</b>
            <button
              disabled={decide.isPending}
              onClick={() => decide.mutate({ action: 'reject' })}
            >
              Confirm rejection
            </button>
            <button onClick={() => setReject(false)}>Cancel</button>
          </div>
        ) : (
          <form
            className="movement"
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
            <label>
              Delivery person
              <select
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
              </select>
            </label>
            {o.routeState && (
              <label>
                Delivery deadline (optional)
                <input name="deadline" type="datetime-local" />
              </label>
            )}
            {driverId && options?.limits && (
              <p>
                Capacity ·{' '}
                {options.people.find((p) => p._id === driverId)?.driver
                  ?.capacityReams ?? options.limits.capacity}{' '}
                reams. Maximum extra travel · {options.limits.km} km and{' '}
                {options.limits.minutes} min.
              </p>
            )}
            {!o.estimate && (
              <label>
                ETA (local time)
                <input type="datetime-local" required name="eta" />
              </label>
            )}
            <button disabled={decide.isPending}>Accept and assign</button>
            <button
              className="remove"
              type="button"
              disabled={decide.isPending}
              onClick={() => setReject(true)}
            >
              Reject
            </button>
          </form>
        ))}
      {((!admin && o.state === 'Pending') ||
        (admin &&
          o.shipment &&
          [
            'Assigned',
            'Confirmed',
            'Processing',
            'Ready for Dispatch',
          ].includes(o.shipment.status))) && (
        <button
          className="remove"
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
        </button>
      )}
      {cancel.error && <p role="alert">{cancel.error.message}</p>}
      {decide.error && <p role="alert">{decide.error.message}</p>}
    </article>
  );
}
