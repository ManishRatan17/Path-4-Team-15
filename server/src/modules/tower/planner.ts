import { z } from 'zod';
import { Failure } from '../../common/failure.js';
import { Order, type Purchase } from '../orders/orders.model.js';
import { User } from '../auth/auth.model.js';
import type { Actor } from '../auth/auth.service.js';
import { Product } from '../inventory/inventory.model.js';
import { warehouses } from '../inventory/warehouse.model.js';
import type { Site } from '../inventory/inventory.schema.js';
import { eligible } from '../orders/orders.routing.js';
import { move, decide } from '../orders/orders.service.js';
import { initialEstimate, plannedStops } from '../shipments/gps.eta.js';
import { roadFor } from '../shipments/gps.route.js';
import { groupOrder } from '../shipments/trip.service.js';
import { fingerprint, type Scenario } from './health.js';
export const settings = z
  .object({
    order: z.string().min(1).max(100),
    fuel: z.number().min(0).max(10000).default(95),
    economy: z.number().min(0.1).max(100).default(5),
    hourly: z.number().min(0).max(100000).default(300),
    fixed: z.number().min(0).max(100000).default(250),
    deadline: z
      .string()
      .datetime()
      .refine((d) => +new Date(d) > Date.now())
      .optional(),
  })
  .strict();
type Input = z.infer<typeof settings>;
export const drivers = () =>
  User.find(
    {
      role: 'delivery',
      disabled: { $ne: true },
      'driver.available': { $ne: false },
    },
    'name',
  )
    .sort({ _id: 1 })
    .lean();
type Plan = {
  site: Site;
  driver: string;
  name: string;
  km: number;
  minutes: number;
  trips: number;
  cost: number;
  shared: string[];
  existing: { km: number; minutes: number; cost: number; trips: number };
  detail: string;
  stops: string[];
  key: string;
};
export function savings(
  a: Pick<Plan, 'km' | 'minutes' | 'cost' | 'trips'>,
  b: typeof a,
) {
  const diff = (before: number, after: number) => ({
    before,
    after,
    saved: before - after,
    percent: before ? (100 * (before - after)) / before : null,
  });
  return {
    km: diff(a.km, b.km),
    minutes: diff(a.minutes, b.minutes),
    cost: diff(a.cost, b.cost),
    trips: diff(a.trips, b.trips),
  };
}
async function source(
  o: Purchase,
  w: Awaited<ReturnType<typeof warehouses>>[number],
) {
  if (
    o.origin === w._id &&
    o.road &&
    o.roadMetres &&
    o.driveSeconds &&
    o.routeState === 'ready'
  )
    return;
  o.origin = w._id;
  o.pickup = [w.latitude, w.longitude];
  const road = await roadFor(o);
  if (!road.driveSeconds || !road.roadMetres)
    throw new Failure(503, 'OSRM duration or distance unavailable.');
  o.set({
    ...road,
    routeState: 'ready',
    cities: [],
    cityStart: 0,
    cityDue: new Date(),
    routeDue: undefined,
  });
}
export async function options(input: Input) {
  const order = await Order.findOne({
    _id: input.order,
    state: 'Pending',
  }).select('+road');
  if (!order?.dropoff || !order.origin || !order.nearest)
    throw new Failure(
      409,
      'Select a pending order with a mapped delivery PIN.',
    );
  const stock = await Product.find({
    _id: { $in: order.lines.map((l) => l.sku) },
    archived: { $ne: true },
  });
  const people = await drivers();
  const plans: Plan[] = [],
    blocked: string[] = [];
  for (const w of await warehouses()) {
    const site = w._id;
    if (!eligible(order.nearest).includes(site)) continue;
    if (
      !order.lines.every((l) => {
        const p = stock.find((p) => p._id === l.sku);
        if (!p) return false;
        if (site !== order.origin)
          return (
            p.price === l.price &&
            p.inventory.some(
              (b) => b.site === site && b.available >= l.quantity,
            )
          );
        const events = p.movements.filter(
          (m) => m.reference === order._id && m.site === site,
        );
        return (
          events.length === 1 &&
          events[0].kind === 'reserve' &&
          events[0].quantity === l.quantity
        );
      })
    ) {
      blocked.push(site + ' · insufficient stock or invalid reservation');
      continue;
    }
    const o = order.$clone();
    try {
      await source(o, w);
    } catch {
      blocked.push(site + ' · OSRM route unavailable');
      continue;
    }
    const now = new Date();
    const eta = initialEstimate(
      o.roadMetres!,
      now,
      o.driveSeconds,
      plannedStops(o),
    ).arrival;
    for (const driver of people) {
      const id = String(driver._id);
      o.set('shipment', {
        driver: id,
        deadline: input.deadline,
        eta,
        status: 'Confirmed',
      });
      try {
        const extra = await groupOrder(o, true);
        const km = extra?.km ?? o.roadMetres! / 1000,
          minutes = extra?.minutes ?? (+eta - +now) / 60000,
          trips = extra ? 0 : 1;
        const shared = extra?.shared ?? [];
        const cost =
          (km * input.fuel) / input.economy +
          (minutes * input.hourly) / 60 +
          trips * input.fixed;
        const stops = extra?.stops ?? [site, o.destination];
        const key = fingerprint([
          input,
          site,
          id,
          shared,
          stops,
          order.__v,
          Math.round(km * 10),
          Math.round(minutes),
        ]);
        plans.push({
          site,
          driver: id,
          name: driver.name,
          km,
          minutes,
          trips,
          cost,
          shared,
          existing: extra
            ? {
                km: extra.existingKm,
                minutes: extra.existingMinutes,
                trips: 1,
                cost:
                  (extra.existingKm * input.fuel) / input.economy +
                  (extra.existingMinutes * input.hourly) / 60,
              }
            : { km: 0, minutes: 0, cost: 0, trips: 0 },
          detail: extra?.detail ?? 'Separate vehicle',
          stops,
          key,
        });
      } catch (e) {
        if (!(e instanceof Failure)) throw e;
        blocked.push(site + ' · ' + driver.name + ' · ' + e.message);
      }
    }
  }
  return { plans, blocked, origin: order.origin };
}
export function rank(all: Awaited<ReturnType<typeof options>>, s: Scenario) {
  const plans = all.plans
    .filter((p) => !s.unavailable.includes(p.driver) && p.site !== s.shortage)
    .sort((a, b) => a.cost - b.cost || a.km - b.km || a.minutes - b.minutes);
  const original =
    plans.find((p) => p.trips && p.site === all.origin) ??
    plans.find((p) => p.trips);
  const best = plans[0];
  // Include the unaffected remainder in both plans so percentages reflect
  // the total work, even though ranking uses incremental cost.
  const combined = (p: Plan) => ({
    km: p.km + best.existing.km,
    minutes: p.minutes + best.existing.minutes,
    trips: p.trips + best.existing.trips,
    cost: p.cost + best.existing.cost,
  });
  return {
    plans,
    blocked: [
      ...all.blocked,
      ...all.plans
        .filter(
          (p) => s.unavailable.includes(p.driver) || p.site === s.shortage,
        )
        .map((p) => p.site + ' · ' + p.name + ' excluded by scenario'),
    ],
    original,
    best,
    report:
      original && best ? savings(combined(original), combined(best)) : null,
  };
}
export async function assign(actor: Actor, input: Input, plan: Plan) {
  const order = await Order.findOne({
    _id: input.order,
    state: 'Pending',
  }).select('+road');
  const w = (await warehouses()).find((w) => w._id === plan.site);
  if (!order || !w) throw new Failure(409, 'Order or warehouse unavailable.');
  order.operator = actor.id;
  const changed = order.origin !== plan.site;
  if (changed) await move(order, 'release');
  await source(order, w);
  if (changed) await move(order, 'reserve');
  await order.save();
  const accepted = await decide(actor, order._id, {
    action: 'accept',
    driver: plan.driver,
    deadline: input.deadline,
  });
  const members = accepted.shipment?.tripId
    ? (
        await Order.find({
          'shipment.tripId': accepted.shipment.tripId,
          state: 'Accepted',
          _id: { $ne: order._id },
          'shipment.status': { $nin: ['Delivered', 'Cancelled'] },
        }).distinct('_id')
      ).sort()
    : [];
  if (JSON.stringify(members) !== JSON.stringify(plan.shared))
    throw new Failure(409, 'Trip changed. Review the new route.');
  return accepted;
}
