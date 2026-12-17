import { randomUUID } from 'crypto';
import { User } from '../auth/auth.model.js';
import type { Actor } from '../auth/auth.service.js';
import { Shipment } from './shipments.model.js';
import { create, change, routes } from './shipments.schema.js';

export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function scope(user: Actor) {
  return user.role === 'admin'
    ? {}
    : user.role === 'customer'
      ? { customer: user.id }
      : { driver: user.id };
}
export async function register(body: unknown) {
  const input = create.parse(body);
  if (!(await User.exists({ _id: input.customer, role: 'customer' })))
    throw new Failure(400, 'Invalid customer.');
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
  if (user.role !== (input.action === 'assign' ? 'admin' : 'delivery'))
    throw new Failure(403, 'Access denied.');
  const item = await Shipment.findOne({ _id: id, ...scope(user) });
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
  } else throw new Failure(409, 'Shipment changed or checkpoint out of order.');
  item.history.push({ label });
  // Optimistic concurrency makes the state and history a single conditional write.
  return item.save();
}
