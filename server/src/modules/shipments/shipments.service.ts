import { randomUUID } from 'crypto';
import { User } from '../auth/auth.model.js';
import type { Actor } from '../auth/auth.service.js';
import { Shipment } from './shipments.model.js';
import { create, change, routes } from './shipments.schema.js';

import { Failure } from '../../common/failure.js';
import { Product } from '../inventory/inventory.model.js';
import {
  stock,
  reserve,
  recordShipment,
} from '../inventory/inventory.service.js';

export async function list(user: Actor) {
  const legacy = await Shipment.find(scope(user));
  const products = await Product.find(
    { 'shipments.0': { $exists: true } },
    'shipments',
  );
  const linked = products.flatMap((p) =>
    p.shipments.filter(
      (s) =>
        user.role === 'admin' ||
        (user.role === 'customer'
          ? s.customer === user.id
          : s.driver === user.id),
    ),
  );
  return [...legacy, ...linked].sort(
    (a, b) => b.updatedAt.getTime() - a.updatedAt.getTime(),
  );
}
export function scope(user: Actor) {
  return user.role === 'admin'
    ? {}
    : user.role === 'customer'
      ? { customer: user.id }
      : { driver: user.id };
}
export async function register(body: unknown, user: Actor) {
  const input = create.parse(body);
  if (!(await User.exists({ _id: input.customer, role: 'customer' })))
    throw new Failure(400, 'Invalid customer.');
  if (input.cargo)
    return reserve(
      await stock(input.cargo.sku),
      input.destination,
      input.cargo.quantity,
      new Date(input.eta),
      user.name + ' / ' + user.id,
      input.customer,
      input.cargo.requestId,
    );
  return Shipment.create({
    _id: 'DM-' + randomUUID().toUpperCase(),
    customer: input.customer,
    eta: input.eta,
    stops: routes[input.destination],
    history: [{ label: 'Created at Bengaluru mill' }],
  });
}
export async function advance(user: Actor, id: string, body: unknown) {
  const input = change.parse(body);
  if (
    user.role !==
    (input.action === 'assign' || input.action === 'receive'
      ? 'admin'
      : 'delivery')
  )
    throw new Failure(403, 'Access denied.');
  const product = await Product.findOne({ 'shipments._id': id });
  const linked = product?.shipments.id(id);
  const item = linked ?? (await Shipment.findOne({ _id: id, ...scope(user) }));
  if (linked && user.role === 'delivery' && linked.driver !== user.id)
    throw new Failure(404, 'Shipment unavailable.');
  if (!item) throw new Failure(404, 'Shipment unavailable.');
  let label: string;
  if (input.action === 'assign' && item.status === 'Created') {
    const driver = await User.findOne({ _id: input.driver, role: 'delivery' });
    if (!driver) throw new Failure(400, 'Invalid delivery person.');
    item.driver = input.driver;
    item.status = 'Assigned';
    label = 'Assigned to ' + driver.name;
  } else if (input.action === 'dispatch' && item.status === 'Assigned') {
    item.status = 'In transit';
    label = 'Departed Bengaluru';
  } else if (
    input.action === 'reach' &&
    item.status === 'In transit' &&
    item.stops[item.position + 1] === input.city
  ) {
    item.position++;
    if (item.position === item.stops.length - 1) item.status = 'Arrived';
    label = 'Reached ' + input.city;
  } else if (input.action === 'deliver' && item.status === 'Arrived') {
    item.status = 'Delivered';
    label = 'Delivery confirmed';
  } else if (
    input.action === 'receive' &&
    item.transfer &&
    item.status === 'Delivered' &&
    !item.receivedAt
  ) {
    item.receivedAt = new Date();
    label = 'Receipt confirmed at ' + item.stops.at(-1);
  } else throw new Failure(409, 'Shipment changed or checkpoint out of order.');
  item.history.push({ label });
  // Optimistic concurrency makes the state and history a single conditional write.
  if (product && linked) {
    recordShipment(product, linked, user.name + ' / ' + user.id, input.action);
    await product.save();
    return linked;
  }
  return item.save();
}
