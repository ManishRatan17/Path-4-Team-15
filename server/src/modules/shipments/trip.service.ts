import { cityPlan, reachCities } from './cities.js';
import { randomUUID } from 'node:crypto';
import { Schema, model } from 'mongoose';
import { env } from '../../config/env.js';
import { Failure } from '../../common/failure.js';
import { atomic } from '../../config/db.js';
import { getSocketServer } from '../../config/socket.js';
import { User } from '../auth/auth.model.js';
import { Order, type Purchase } from '../orders/orders.model.js';
import { Product } from '../inventory/inventory.model.js';
import { Shipment } from './shipments.model.js';
import { roadPoint } from './gps.route.js';
import {
  readClock,
  virtualTime,
  playback,
  routeProgress,
  type Clock,
} from './simulation.js';
import {
  type Stop,
  stop,
  insertStops,
  routeStops,
  distance,
  checkCapacity,
  checkDeadlines,
  checkDetour,
} from './trip.plan.js';

const stopSchema = new Schema(
  {
    key: { type: String, required: true },
    kind: {
      type: String,
      enum: ['pickup', 'drop', 'via'] as const,
      required: true,
    },
    point: { type: [Number], required: true },
    label: { type: String, required: true },
    metres: { type: Number, required: true },
    ms: { type: Number, required: true },
  },
  { _id: false },
);
// A shared trip replaces all member timers. Its primary key is the driver.
export const Trip = model(
  'DriverTrip',
  new Schema(
    {
      _id: { type: String, required: true },
      tripId: { type: String, required: true },
      road: { type: String, required: true },
      total: { type: Number, required: true },
      stops: [stopSchema],
      past: { type: [Number], default: [] },
      cursor: { type: Number, default: 0 },
      metres: { type: Number, default: 0 },
      elapsed: { type: Number, default: 0 },
      virtualAt: { type: Number, required: true },
      simulatedAt: { type: Date, required: true },
      revision: { type: Number, required: true },
      due: Date,
    },
    { timestamps: true, optimisticConcurrency: true },
  ),
);
type Run = InstanceType<typeof Trip>;
const moving = ['Dispatched', 'In Transit', 'Out for Delivery'];
const quantity = (o: Purchase) =>
  o.lines.reduce((sum, l) => sum + l.quantity, 0);
const active = { status: { $nin: ['Delivered', 'Cancelled'] } };
export async function lockDriver(id: string, preview = false) {
  // Every assignment path writes the same driver document inside its transaction.
  const filter = {
    _id: id,
    role: 'delivery',
    disabled: { $ne: true },
    'driver.available': { $ne: false },
  };
  const driver = preview
    ? await User.findOne(filter)
    : await User.findOneAndUpdate(filter, { $inc: { __v: 1 } }, { new: true });
  if (!driver)
    throw new Failure(400, 'Invalid or unavailable delivery person.');
  if (
    (await Shipment.exists({ driver: id, ...active })) ||
    (await Product.exists({
      shipments: { $elemMatch: { driver: id, ...active } },
    }))
  )
    throw new Failure(
      409,
      'Driver has an active manual trip. A live route is required to combine stops.',
    );
  const orders = await Order.find({
    state: 'Accepted',
    'shipment.driver': id,
    'shipment.status': active.status,
  }).select('+road');
  return {
    driver,
    orders,
    capacity: driver.driver?.capacityReams ?? env.VEHICLE_CAPACITY_REAMS,
  };
}
export async function exclusiveDriver(id: string, load: number) {
  const { driver, orders, capacity } = await lockDriver(id);
  if (orders.length)
    throw new Failure(409, 'Driver is already assigned to a delivery trip.');
  if (load > capacity)
    throw new Failure(409, 'Vehicle capacity is ' + capacity + ' reams.');
  return driver;
}
function members(id: string) {
  return Order.find({
    'shipment.tripId': id,
    state: 'Accepted',
    'shipment.status': active.status,
  });
}
function schedule(run: Run, orders: Purchase[], clock: Clock, now: Date) {
  const target = run.stops[run.cursor];
  const waiting =
    target && target.metres <= run.metres + 0.001 && target.kind !== 'via';
  const [lat, lng] = roadPoint(run.road, run.metres / run.total);
  const prior = run.stops[run.cursor - 1];
  const legStartMs =
    (prior?.ms ?? 0) +
    (prior?.kind === 'via' ? env.ETA_STOP_MINUTES * 60000 : 0);
  const dwelling = legStartMs > run.elapsed;
  const itinerary = run.stops.map((s, i) => ({
    kind: s.kind,
    label: s.label,
    point: s.point,
    done: i < run.cursor,
    eta: new Date(+run.simulatedAt + s.ms - run.elapsed),
  }));
  for (const o of orders) {
    const s = o.shipment!;
    const drop = run.stops.find((x) => x.key === o._id && x.kind === 'drop')!;
    const remainingMs = Math.max(0, drop.ms - run.elapsed);
    const arrived = waiting && target.key === o._id && target.kind === 'drop';
    const loaded = moving.includes(s.status);
    if (!o.cities?.length || o.isModified('shipment.routeVersion')) {
      const start =
        run.stops.find((x) => x.key === o._id && x.kind === 'pickup')?.metres ??
        0;
      const plan = cityPlan(
        run.road,
        run.total,
        o.origin!,
        o.destination,
        [],
        start,
        drop.metres,
        o.cities ?? [],
      );
      o.cityStart = start;
      o.set('cities', plan);
      o.cityDue = drop.metres > start ? now : undefined;
      s.stops = [o.origin!, o.destination];
    }
    if (loaded && o.cities) {
      for (const label of reachCities(o.cities, run.metres, now, arrived))
        s.history.push({ label, at: now });
    }
    const eta = new Date(+run.simulatedAt + remainingMs);
    s.eta = eta;
    o.set(
      'shipment.itinerary',
      itinerary.map((stop, i) => ({
        ...stop,
        own: run.stops[i].key === o._id,
        atStop: !!waiting && i === run.cursor,
      })),
    );
    s.waiting = waiting
      ? (target.kind === 'pickup'
          ? 'Awaiting dispatch at '
          : 'Awaiting driver confirmation at ') + target.label
      : undefined;
    const left = Math.max(0, drop.metres - run.metres);
    const legStart = run.stops[run.cursor - 1];
    const speed = target
      ? ((target.metres - (legStart?.metres ?? 0)) * 3600) /
        Math.max(1, target.ms - legStartMs)
      : 0;
    const estimate = {
      totalMetres: drop.metres,
      coveredMetres: Math.min(run.metres, drop.metres),
      remainingMetres: left,
      currentKph: dwelling || waiting || clock.paused ? 0 : speed,
      estimatedKph: remainingMs ? (left * 3600) / remainingMs : 0,
      mode: arrived ? 'arrived' : waiting || dwelling ? 'stopped' : 'recent',
      at: run.simulatedAt,
      arrival: eta,
      ...playback(clock, now, remainingMs),
    };
    if (waiting && !arrived) estimate.demoEndsAt = null;
    o.set('estimate', estimate);
    if (
      !loaded &&
      !orders.some((other) => moving.includes(other.shipment!.status)) &&
      run.metres === 0
    )
      continue;
    const status =
      arrived ||
      (target?.key === o._id &&
        target.kind === 'drop' &&
        left <= drop.metres * 0.1)
        ? 'Out for Delivery'
        : 'In Transit';
    if (loaded && status !== s.status) {
      s.status = status;
      s.history.push({ label: status, at: now });
    }
    const step = (s.gps?.step ?? 0) + 1;
    o.set('shipment.gps', {
      step,
      lat,
      lng,
      at: now,
      simulatedAt: run.simulatedAt,
      progress: arrived
        ? 100
        : Math.min(
            99.99,
            Math.floor((10000 * run.metres) / Math.max(1, drop.metres)) / 100,
          ),
    });
    if (
      arrived &&
      s.history.at(-1)?.label !==
        'Route complete · Awaiting driver confirmation'
    )
      s.history.push({
        label: 'Route complete · Awaiting driver confirmation',
        at: now,
      });
  }
  run.revision = clock.revision;
  run.due = waiting ? undefined : new Date(+now + env.GPS_INTERVAL_MS);
}
function advanceRun(run: Run, clock: Clock, now: Date) {
  const virtual = virtualTime(clock, now);
  const delta = Math.max(0, virtual - run.virtualAt);
  run.virtualAt = virtual;
  if (!run.due) return;
  const goal = run.elapsed + delta;
  while (
    run.stops[run.cursor]?.kind === 'via' &&
    run.stops[run.cursor].ms <= goal
  )
    run.cursor++;
  const next = run.stops[run.cursor];
  const prev = run.stops[run.cursor - 1];
  const before =
    (prev?.ms ?? 0) + (prev?.kind === 'via' ? env.ETA_STOP_MINUTES * 60000 : 0);
  run.elapsed = Math.min(goal, next.ms);
  run.simulatedAt = new Date(
    +run.simulatedAt + delta - Math.max(0, goal - next.ms),
  );
  const fraction =
    run.elapsed < before
      ? 0
      : next.ms <= before
        ? 1
        : (run.elapsed - before) / (next.ms - before);
  run.metres =
    (prev?.metres ?? 0) + fraction * (next.metres - (prev?.metres ?? 0));
}
export async function groupOrder(order: Purchase, preview = false) {
  const shipment = order.shipment!;
  const id = shipment.driver!;
  const { orders, capacity } = await lockDriver(id, preview);
  if (quantity(order) > capacity)
    throw new Failure(409, 'Vehicle capacity is ' + capacity + ' reams.');
  if (!orders.length) {
    if (
      shipment.deadline &&
      (!order.roadMetres || shipment.eta > shipment.deadline)
    )
      throw new Failure(
        409,
        'The initial route cannot meet the delivery deadline.',
      );
    return;
  }
  const first = orders[0];
  if (
    [order, ...orders].some(
      (o) => !o.pickup || !o.dropoff || o.routeState !== 'ready',
    ) ||
    !first.road
  )
    throw new Failure(
      409,
      'Driver is busy. Both orders need a verified OSRM route.',
    );
  // Fence GPS writes while checking OSRM so a slow response cannot commit an obsolete plan.
  // $currentDate also serializes concurrent handoffs on an existing trip.
  const existing = preview
    ? await Trip.findById(id)
    : await Trip.findOneAndUpdate(
        { _id: id },
        { $currentDate: { updatedAt: true } },
        { new: true },
      );
  if (!preview)
    await Order.updateMany(
      { _id: { $in: orders.map((o) => o._id) } },
      { $currentDate: { updatedAt: true } },
    );

  if (orders.some((o) => o.shipment!.tripId !== existing?.tripId))
    throw new Failure(409, 'Resolve conflicting active assignments first.');
  const clock = await readClock(preview),
    now = new Date();
  if (existing) advanceRun(existing, clock, now);
  const s = first.shipment!;
  const road = existing?.road ?? first.road;
  const total = existing?.total ?? first.roadMetres!;
  const elapsed =
    first.simulationStart != null
      ? Math.max(0, virtualTime(clock, now) - first.simulationStart)
      : 0;
  const solo =
    !existing && first.simulationDriveMs
      ? routeProgress(
          elapsed,
          first.simulationDriveMs,
          first.simulationDwellPoints ??
            first.cities
              ?.slice(1, -1)
              .filter((c) => !c.distanceMarker)
              .map((c) => c.progress) ??
            [],
          first.simulationStopMs ?? undefined,
        )
      : null;
  const covered =
    existing?.metres ??
    Math.max(first.estimate?.coveredMetres ?? 0, (solo?.fraction ?? 0) * total);
  if (covered >= total || orders.some((o) => o.shipment?.gps?.progress === 100))
    throw new Failure(409, 'Driver is awaiting delivery confirmation.');
  const here =
    !covered && !moving.includes(s.status)
      ? first.pickup!
      : roadPoint(road, covered / total);
  const current = existing
    ? existing.stops.slice(existing.cursor).map((x) => x.toObject() as Stop)
    : [
        ...(!moving.includes(s.status)
          ? [stop('pickup', first._id, first.origin!, first.pickup!)]
          : []),
        {
          ...stop('drop', first._id, first.destination, first.dropoff!),
          metres: total,
        },
      ];
  const pickup = stop('pickup', order._id, order.origin!, order.pickup!);
  const drop = stop('drop', order._id, order.destination, order.dropoff!);
  const stops = insertStops(
    road,
    total,
    covered,
    current,
    pickup,
    drop,
    existing?.past.reduce<number[][]>((points, n, i, arr) => {
      if (i % 2 === 0) points.push([n, arr[i + 1]]);
      return points;
    }, []),
  );
  const all = [...orders, order];
  checkCapacity(stops, new Map(all.map((o) => [o._id, quantity(o)])), capacity);
  const extended =
    stops.at(-1)?.key === order._id &&
    distance(drop.point, current.at(-1)!.point) > 100;
  const baseline = await routeStops(here, extended ? [pickup, drop] : current);
  const proposed = await routeStops(here, stops);
  const detail = checkDetour(
    proposed.total - baseline.total,
    proposed.ms - baseline.ms,
  );
  const sim =
    existing?.simulatedAt ??
    (solo && first.simulationDeparture
      ? new Date(+first.simulationDeparture + solo.elapsed)
      : (s.gps?.simulatedAt ?? now));
  checkDeadlines(
    proposed.stops,
    new Map(
      all.map((o) => [
        o._id,
        o.shipment!.deadline ?? new Date(8640000000000000),
      ]),
    ),
    +sim,
    detail,
  );
  if (preview) {
    const remaining = extended ? await routeStops(here, current) : baseline;
    return {
      existingKm: remaining.total / 1000,
      existingMinutes: remaining.ms / 60000,
      km: (proposed.total - remaining.total) / 1000,
      minutes: (proposed.ms - remaining.ms) / 60000,
      detail,
      shared: orders.map((o) => o._id).sort(),
      stops: proposed.stops.map((t) => t.kind + ' ' + t.label),
    };
  }
  const tripId = existing?.tripId ?? randomUUID();
  const version = randomUUID();
  const run = existing ?? new Trip({ _id: id, tripId });
  const past = [...(existing?.past ?? [])];
  if (covered > 0)
    for (let i = 0; i <= 128; i++)
      past.push(...roadPoint(road, ((covered / total) * i) / 128));
  run.set({
    ...proposed,
    past,
    virtualAt: virtualTime(clock, now),
    simulatedAt: sim,
    revision: clock.revision,
    cursor: 0,
    metres: 0,
    elapsed: 0,
  });
  for (const o of all) {
    const item = o.shipment!;
    item.tripId = tripId;
    item.position = 0;
    item.routeVersion = version;
    item.history.push({ label: 'Shared trip planned. ' + detail, at: now });
    o.nextFixAt = undefined;
    o.road = run.road;
    o.roadMetres = run.total;
  }
  schedule(run, all, clock, now);
  await run.save();
  for (const o of orders) await o.save();
}

export async function releaseStop(
  o: Purchase,
  action: 'confirmDispatch' | 'deliver' | 'cancel',
) {
  const s = o.shipment!;
  if (!s.tripId) return;
  const run = await Trip.findOne({ _id: s.driver, tripId: s.tripId }).orFail();
  const now = new Date(),
    clock = await readClock();
  const others = await members(run.tripId);
  if (action === 'deliver') {
    await Order.updateOne(
      { _id: o._id },
      {
        $unset: { 'shipment.waiting': 1 },
        $set: {
          'shipment.itinerary': s.itinerary
            ?.slice(0, run.cursor + 1)
            .map((t) => ({
              kind: t.kind,
              label: t.label,
              point: t.point,
              eta: t.eta,
              own: t.own,
              done: true,
            })),
          'shipment.position': s.stops.length - 1,
        },
      },
    );
  }
  if (action === 'cancel') {
    if (!others.length) {
      await run.deleteOne();
      return;
    }
    const here = roadPoint(run.road, run.metres / run.total);
    const remaining = run.stops
      .slice(run.cursor)
      .filter((t) => t.key !== o._id)
      .map((t) => t.toObject() as Stop);
    const plan = await routeStops(here, remaining);
    run.set({ ...plan, cursor: 0, elapsed: 0, metres: 0 });
    const version = randomUUID();
    for (const a of others) {
      a.road = plan.road;
      a.roadMetres = plan.total;
      a.shipment!.routeVersion = version;
    }
  } else {
    const next = run.stops[run.cursor];
    if (
      next?.kind === 'pickup' &&
      action === 'confirmDispatch' &&
      next.key !== o._id
    ) {
      const i = run.stops.findIndex(
        (t, j) =>
          j > run.cursor &&
          t.key === o._id &&
          t.kind === 'pickup' &&
          t.metres === next.metres,
      );
      if (
        i >= 0 &&
        run.stops.slice(run.cursor, i).every((t) => t.kind === 'pickup')
      ) {
        const swap = run.stops[i].key;
        run.stops[i].key = next.key;
        next.key = swap;
      }
    }
    if (
      !next ||
      next.key !== o._id ||
      next.kind !== (action === 'deliver' ? 'drop' : 'pickup') ||
      next.metres > run.metres + 0.001
    )
      throw new Failure(
        409,
        'Truck must reach the scheduled ' +
          (action === 'deliver' ? 'delivery' : 'pickup') +
          ' stop first. Next: ' +
          (next?.label ?? 'end of trip'),
      );
    run.cursor++;
    if (!others.length) {
      await run.deleteOne();
      return;
    }
  }
  if (!run.elapsed && run.simulatedAt < now) run.simulatedAt = now;
  if (action === 'confirmDispatch') {
    checkDeadlines(
      run.stops.slice(run.cursor) as Stop[],
      new Map(
        others
          .filter((a) => a.shipment!.deadline)
          .map((a) => [a._id, a.shipment!.deadline!]),
      ),
      +run.simulatedAt - run.elapsed,
      'Dispatch delayed.',
    );
  }
  run.virtualAt = virtualTime(clock, now);
  schedule(run, others, clock, now);
  await run.save();
  for (const item of others) await item.save();
}
export async function notifyTrip(tripId?: string | null) {
  if (!tripId) return;
  const orders = await members(tripId);
  const channel = getSocketServer().to([
    'admin',
    ...orders.flatMap((o) => [o.customer, o.shipment!.driver!]),
  ]);
  channel.emit('orders:changed');
  channel.emit('shipments:changed');
}
export async function advanceTrips(clock: Clock, now: Date) {
  const due = await Trip.find({
    $or: [
      { revision: { $lt: clock.revision } },
      ...(clock.paused
        ? []
        : [{ revision: clock.revision, due: { $lte: now } }]),
    ],
  }).select('_id __v');
  for (const row of due) {
    const updated = await atomic(async () => {
      const run = await Trip.findOne({ _id: row._id, __v: row.__v });
      if (!run) return;
      const orders = await members(run.tripId);
      const cursor = run.cursor;
      advanceRun(run, clock, now);
      schedule(run, orders, clock, now);
      await run.save();
      for (const o of orders) {
        if (o.shipment!.gps) {
          for (const t of run.stops.slice(cursor, run.cursor))
            if (t.kind === 'via')
              o.shipment!.history.push({
                label: 'Reached ' + t.label,
                at: now,
              });
          const gps = o.shipment!.gps!;
          await Order.updateOne(
            { _id: o._id },
            {
              $push: {
                gpsLog: {
                  lat: gps.lat,
                  lng: gps.lng,
                  step: gps.step,
                  at: now,
                  simulatedAt: gps.simulatedAt,
                  metres: run.metres,
                  drivingMs: run.elapsed,
                },
              },
            },
          );
        }
        await o.save();
      }
      return {
        orders,
        refresh:
          cursor !== run.cursor ||
          !run.due ||
          orders.some((o) => +o.shipment!.history.at(-1)!.at === +now),
      };
    });
    if (!updated) continue;
    for (const o of updated.orders) {
      const s = o.shipment!;
      const channel = getSocketServer().to(['admin', s.driver!, o.customer]);
      if (s.gps)
        channel.emit('gps:position', {
          id: s._id,
          gps: s.gps,
          estimate: o.estimate,
        });
      if (updated.refresh) {
        channel.emit('orders:changed');
        channel.emit('shipments:changed');
      }
    }
  }
}
