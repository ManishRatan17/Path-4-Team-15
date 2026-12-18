import { initialEstimate, plannedStops } from '../shipments/gps.eta.js';
import { createHash, randomUUID } from 'node:crypto';
import { Warehouse } from '../inventory/warehouse.model.js';
import { Cart } from './cart.model.js';
import { Failure } from '../../common/failure.js';
import type { Actor } from '../auth/auth.service.js';
import { groupOrder, releaseStop } from '../shipments/trip.service.js';
import { Product, type Stock } from '../inventory/inventory.model.js';
import { stock, unitPrice } from '../inventory/inventory.service.js';
import { routes } from '../shipments/shipments.schema.js';
import { Order, type Purchase } from './orders.model.js';
import { checkout, decision } from './orders.schema.js';

import { destinationFor, eligible, customerRoute } from './orders.routing.js';
import { sites, type Site } from '../inventory/inventory.schema.js';
class InsufficientStock extends Failure {
  constructor() {
    super(409, 'Out of Stock. Review your cart.');
  }
}
export function listing(p: Stock, nearest?: Site) {
  const balances = p.inventory;
  const candidates = nearest ? eligible(nearest) : sites;
  const supply = candidates.map((site) => ({
    site,
    available: balances.find((row) => row.site === site)!.available,
  }));
  const price = unitPrice(p);
  return {
    sku: p._id,
    name:
      p.size +
      ' ' +
      (p.gsm >= 210
        ? 'cardstock'
        : p.gsm >= 120
          ? 'brochure paper'
          : p.gsm < 60
            ? 'lightweight paper'
            : 'printing paper'),
    gsm: p.gsm,
    price,
    available: Math.max(...supply.map((s) => s.available)),
    supply: nearest ? supply : [],
    nearest,
    simulated: p.simulated,
  };
}
export async function catalog(pin?: string) {
  const region = pin === undefined ? undefined : await destinationFor(pin);
  return (await Product.find({ archived: { $ne: true } }).sort({ _id: 1 })).map(
    (p) => ({ ...listing(p, region?.nearest), pinCenter: region?.pinCenter }),
  );
}

export async function move(
  order: Purchase,
  kind: 'reserve' | 'release' | 'customerDispatch',
) {
  const site = order.origin ?? 'Bengaluru';
  for (const line of order.lines) {
    const p = await stock(line.sku);
    const events = p.movements.filter(
      (m) => m.reference === order._id && m.site === site,
    );
    if (events.some((m) => m.kind === kind)) continue;
    if (kind === 'release' && !events.length) continue;
    if (kind === 'reserve') {
      const available = p.inventory.find((r) => r.site === site)!.available;
      if (available < line.quantity) throw new InsufficientStock();
      if (unitPrice(p) !== line.price)
        throw new Failure(
          409,
          line.sku + ' stock or price changed. Review your cart.',
        );
    } else if (!events.some((m) => m.kind === 'reserve') || events.length !== 1)
      throw new Failure(409, 'Reservation unavailable.');
    p.movements.push({
      site,
      kind,
      quantity: line.quantity,
      actor: order.operator,
      reference: order._id,
    });
    await p.save();
  }
}
export async function finish(order: Purchase) {
  if (order.state === 'Reserving') {
    await move(order, 'release');
    order.state = 'Failed';
  } else if (order.state === 'Releasing') {
    await move(order, 'release');
    order.state = 'Rejected';
  } else if (order.state === 'Dispatching') {
    await move(order, 'customerDispatch');
    order.state = 'Accepted';
  } else return;
  await order.save();
}
export async function recoverOrders() {
  for (const order of await Order.find({
    state: { $in: ['Reserving', 'Releasing', 'Dispatching'] },
  }))
    await finish(order);
}
export async function place(user: Actor, body: unknown) {
  const data = checkout.parse(body);
  const id =
    'PO-' +
    createHash('sha256')
      .update(user.id + data.requestId)
      .digest('hex')
      .slice(0, 24)
      .toUpperCase();
  const existing = await Order.findById(id);
  if (existing) {
    if (
      ['Pending', 'Accepted', 'Rejected', 'Cancelled'].includes(existing.state)
    ) {
      const same =
        existing.contact === data.contact &&
        existing.phone === data.phone &&
        existing.address === data.address &&
        existing.pin === data.pin &&
        JSON.stringify(existing.dropoff) ===
          JSON.stringify(data.dropoff ?? existing.pinCenter) &&
        existing.lines.length === data.lines.length &&
        existing.lines.every(
          (l, i) =>
            l.sku === data.lines[i].sku &&
            l.quantity === data.lines[i].quantity &&
            l.price === data.lines[i].price,
        );
      if (!same)
        throw new Failure(
          409,
          'This cart has already been submitted. Check Orders before changing the cart.',
        );
      return existing;
    }
    throw new Failure(
      409,
      'Checkout unavailable. Check your orders before retrying.',
    );
  }
  const cart = await Cart.findById(user.id);
  if (
    cart?.lines.length &&
    (cart.lines.length !== data.lines.length ||
      cart.lines.some(
        (line) =>
          !data.lines.some(
            (item) => item.sku === line.sku && item.quantity === line.quantity,
          ),
      ))
  )
    throw new Failure(
      409,
      'Cart changed in another session. Review your cart.',
    );
  const route = await destinationFor(data.pin);
  const products = await Product.find({
    archived: { $ne: true },
    _id: { $in: data.lines.map((l) => l.sku) },
  });
  const offers = new Map(
    products.map((p) => [p._id, listing(p, route.nearest)]),
  );
  const lines = data.lines.map((line) => {
    const item = offers.get(line.sku);
    if (!item) throw new Failure(400, 'Unknown paper product.');
    if (item.price !== line.price)
      throw new Failure(
        409,
        line.sku + ' stock or price changed. Review your cart.',
      );
    return { ...line, name: item.name, price: item.price };
  });
  const origin = eligible(route.nearest).find((site) =>
    lines.every((line) =>
      offers
        .get(line.sku)!
        .supply.some(
          (row) => row.site === site && row.available >= line.quantity,
        ),
    ),
  );
  if (!origin) throw new InsufficientStock();
  const source = await Warehouse.findById(origin);
  if (!source?.active) throw new Failure(409, 'Warehouse inactive.');
  const dropoff = data.dropoff ?? route.pinCenter;
  if (
    Math.hypot(
      dropoff[0] - route.pinCenter[0],
      dropoff[1] - route.pinCenter[1],
    ) > 0.25
  )
    throw new Failure(400, 'Select a location near your delivery PIN.');
  const order = await Order.create({
    ...route,
    origin,
    ...data,
    dropoff,
    pickup: [source.latitude, source.longitude],
    routeState: 'queued',
    routeDue: new Date(),
    _id: id,
    lines,
    customer: user.id,
    company: user.name,
    operator: user.id,
    state: 'Reserving',
    total: lines.reduce((s, l) => s + l.price * l.quantity, 0),
  });
  await move(order, 'reserve');
  if (cart) await Cart.deleteOne({ _id: user.id });
  order.state = 'Pending';
  return order.save();
}
export async function cancel(user: Actor, id: string) {
  if (user.role === 'delivery') throw new Failure(403, 'Access denied.');
  const order = await Order.findOne({
    _id: id,
    ...(user.role === 'customer' ? { customer: user.id } : {}),
  });
  if (!order) throw new Failure(404, 'Order unavailable.');
  if (
    order.state !== 'Pending' &&
    !(
      user.role === 'admin' &&
      order.state === 'Accepted' &&
      order.shipment &&
      ['Assigned', 'Confirmed', 'Processing', 'Ready for Dispatch'].includes(
        order.shipment.status,
      )
    )
  )
    throw new Failure(
      409,
      'Only pending or pre-dispatch orders can be cancelled.',
    );
  order.operator = user.id;
  await move(order, 'release');
  if (order.shipment) {
    order.shipment.status = 'Cancelled';
    order.shipment.history.push({ label: 'Cancelled', actor: user.id });
  }
  order.state = 'Cancelled';
  await order.save();
  if (order.shipment?.tripId) await releaseStop(order, 'cancel');
  return order;
}
export async function decide(user: Actor, id: string, body: unknown) {
  const input = decision.parse(body);
  const order = await Order.findOne({ _id: id, state: 'Pending' });
  if (!order) throw new Failure(409, 'Order already handled or unavailable.');
  order.operator = user.id;
  if (input.action === 'reject') {
    order.state = 'Releasing';
    await order.save();
    await finish(order);
  } else {
    order.state = 'Accepted';
    if (!order.roadMetres && !input.eta)
      throw new Failure(400, 'Enter an ETA or wait for the driving route.');
    if (order.roadMetres)
      order.set(
        'estimate',
        initialEstimate(
          order.roadMetres,
          new Date(),
          order.driveSeconds,
          plannedStops(order),
        ),
      );
    order.set('shipment', {
      _id: 'DM-' + randomUUID().toUpperCase(),
      customer: order.customer,
      driver: input.driver,
      deadline: input.deadline,
      status: order.origin ? 'Confirmed' : 'Assigned',
      eta: order.estimate?.arrival ?? input.eta,
      stops: order.origin
        ? customerRoute(order.origin, order.destination)
        : routes[order.destination as keyof typeof routes],
      history: order.origin
        ? [
            { label: 'Order Placed', at: order.createdAt },
            { label: 'Confirmed' },
          ]
        : [{ label: 'Order accepted and assigned' }],
    });
    if (order.cities?.length)
      order.shipment!.stops = order.cities.map((c) => c.name);
    if (order.routeState === 'ready' && (order.cities?.length ?? 0) < 5)
      order.cityDue = new Date();
    await groupOrder(order);
    await order.save();
  }
  return order;
}
export function tracking(order: Purchase) {
  return {
    ...order.toObject().shipment!,
    cities: order.cities,
    estimate: order.estimate,
    cod: {
      id: order._id,
      routeState: order.routeState,
      pickup: order.pickup,
      origin: order.origin,
      nearest: order.nearest,
      pin: order.pin,
      company: order.company,
      contact: order.contact,
      phone: order.phone,
      address: order.address,
      total: order.total,
      lines: order.lines,
    },
  };
}
