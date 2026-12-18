import { exclusiveDriver, releaseStop } from './trip.service.js';
import { playback, readClock, virtualTime } from './simulation.js';
import { env } from '../../config/env.js';
import { initialEstimate, plannedStops } from './gps.eta.js';
import { Order } from '../orders/orders.model.js';
import { finish, tracking } from '../orders/orders.service.js';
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

const activeStatuses = [
  'Dispatched',
  'In Transit',
  'Out for Delivery',
  'In transit',
  'Arrived',
];
export async function list(user: Actor, activeOnly = false) {
  const filter = {
    ...scope(user),
    ...(activeOnly ? { status: { $in: activeStatuses } } : {}),
  };
  const legacy = await Shipment.find(filter);
  const products = await Product.find(
    { shipments: { $elemMatch: filter } },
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
  const orders = await Order.find({
    ...(activeOnly
      ? {
          $or: [
            { 'shipment.status': { $in: activeStatuses } },
            {
              'shipment.tripId': { $exists: true },
              'shipment.gps.at': { $exists: true },
              'shipment.status': { $nin: ['Delivered', 'Cancelled'] },
            },
          ],
        }
      : {}),
    state: { $in: activeOnly ? ['Accepted'] : ['Accepted', 'Cancelled'] },
    'shipment._id': { $exists: true },
    ...(user.role === 'admin'
      ? {}
      : user.role === 'customer'
        ? { customer: user.id }
        : { 'shipment.driver': user.id }),
  });
  return [...legacy, ...linked, ...orders.map(tracking)]
    .filter(
      (s) =>
        !activeOnly ||
        activeStatuses.includes(s.status) ||
        (s.tripId && s.gps && !['Cancelled', 'Delivered'].includes(s.status)),
    )
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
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
  if (
    !(await User.exists({
      _id: input.customer,
      role: 'customer',
      disabled: { $ne: true },
    }))
  )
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
    ([
      'assign',
      'cancel',
      'receive',
      'process',
      'ready',
      'confirmDispatch',
    ].includes(input.action)
      ? 'admin'
      : 'delivery')
  )
    throw new Failure(403, 'Access denied.');
  const product = await Product.findOne({ 'shipments._id': id });
  const linked = product?.shipments.id(id);
  const order = linked
    ? null
    : await Order.findOne({ 'shipment._id': id, state: 'Accepted' });
  const standalone =
    order || linked
      ? null
      : await Shipment.findOne({ _id: id, ...scope(user) });
  const item = order?.shipment ?? linked ?? standalone;
  if (item && user.role === 'delivery' && item.driver !== user.id)
    throw new Failure(404, 'Shipment unavailable.');
  if (!item) throw new Failure(404, 'Shipment unavailable.');
  const pickup = input.action === 'pickup';
  if (
    pickup &&
    (!order?.origin || !order.routeState || !order.shipment?.tripId)
  )
    throw new Failure(409, 'Driver pickup requires a shared GPS trip.');
  if (input.action === 'cancel') {
    if (order || !['Created', 'Assigned'].includes(item.status))
      throw new Failure(
        409,
        'Cancel the parent order or an undispatched shipment.',
      );
    item.status = 'Cancelled';
    item.history.push({ label: 'Cancelled', actor: user.id });
    if (product && linked) {
      product.movements.push({
        site: 'Bengaluru',
        kind: 'release',
        actor: user.id,
        reference: id,
        quantity: linked.quantity!,
      });
      await product.save();
      return linked;
    }
    return standalone!.save();
  }
  if (order?.origin && order.shipment) {
    if (order.routeState && user.role === 'delivery' && !pickup) {
      if (input.action !== 'deliver')
        throw new Failure(409, 'Simulated GPS controls route progress.');
      if (order.shipment.gps?.progress !== 100 || order.nextFixAt)
        throw new Failure(409, 'Wait until the truck reaches the destination.');
    }
    const shipment = order.shipment;
    const status = shipment.status;
    let label: string;
    if (input.action === 'process' && status === 'Confirmed')
      label = shipment.status = 'Processing';
    else if (input.action === 'ready' && status === 'Processing')
      label = shipment.status = 'Ready for Dispatch';
    else if (
      (pickup || input.action === 'confirmDispatch') &&
      status === 'Ready for Dispatch'
    ) {
      if (pickup)
        shipment.history.push({
          label: 'Pickup confirmed at ' + order.origin,
          actor: user.id,
        });
      label = shipment.status = 'Dispatched';
      order.state = 'Dispatching';
      const departure = new Date();
      if (order.cities?.length && !shipment.tripId) {
        order.cities[0].status = 'reached';
        order.cities[0].reachedAt = departure;
      }
      const clock =
        order.routeState && !shipment.tripId ? await readClock() : null;
      if (clock) {
        order.simulationStart = virtualTime(clock, departure);
        order.simulationDeparture = departure;
        order.simulationElapsedMs = 0;
        order.simulationRevision = clock.revision;
      }
      if (order.roadMetres && !shipment.tripId) {
        const initial = initialEstimate(
          order.roadMetres,
          departure,
          order.driveSeconds,
          plannedStops(order),
        );
        if (clock) {
          order.simulationDriveMs =
            (order.roadMetres * 3600) / initial.estimatedKph;
          order.simulationStopMs = env.ETA_STOP_MINUTES * 60000;
          Object.assign(
            initial,
            playback(clock, departure, +initial.arrival - +departure),
          );
        }
        if (shipment.deadline && initial.arrival > shipment.deadline)
          throw new Failure(409, 'Dispatch would miss the delivery deadline.');
        order.set('estimate', initial);
        shipment.eta = initial.arrival;
      }
      if (clock) order.nextFixAt = new Date(Date.now() + env.GPS_INTERVAL_MS);
    } else if (input.action === 'transit' && status === 'Dispatched')
      label = shipment.status = 'In Transit';
    else if (
      input.action === 'reach' &&
      status === 'In Transit' &&
      shipment.position < shipment.stops.length - 2 &&
      input.city === shipment.stops[shipment.position + 1]
    ) {
      shipment.position++;
      label = 'Reached ' + input.city;
    } else if (
      input.action === 'out' &&
      status === 'In Transit' &&
      shipment.position === shipment.stops.length - 2
    ) {
      shipment.position++;
      label = shipment.status = 'Out for Delivery';
    } else if (input.action === 'deliver' && status === 'Out for Delivery')
      label = shipment.status = 'Delivered';
    else throw new Failure(409, 'Shipment changed or stage out of order.');
    shipment.history.push({ label, actor: user.id });
    order.operator = user.id;
    await order.save();
    await finish(order);
    const handoff = pickup ? 'confirmDispatch' : input.action;
    if (
      shipment.tripId &&
      (handoff === 'confirmDispatch' || handoff === 'deliver')
    ) {
      await releaseStop(order, handoff);
      return tracking(await Order.findById(order._id).orFail());
    }
    return tracking(order);
  }
  let label: string;
  if (input.action === 'assign' && item.status === 'Created') {
    const driver = await exclusiveDriver(input.driver, item.quantity ?? 0);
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
  item.history.push({ label, actor: user.id });
  // Optimistic concurrency makes the state and history a single conditional write.
  if (order) {
    order.operator = user.id;
    if (input.action === 'dispatch') order.state = 'Dispatching';
    await order.save();
    await finish(order);
    return tracking(order);
  }
  if (product && linked) {
    recordShipment(product, linked, user.name + ' / ' + user.id, input.action);
    await product.save();
    return linked;
  }
  return standalone!.save();
}
