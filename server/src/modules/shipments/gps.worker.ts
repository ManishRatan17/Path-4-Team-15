import { cityPlan, placesFor, reachCities } from './cities.js';
import { advanceTrips } from './trip.service.js';
import { Order, type Purchase } from '../orders/orders.model.js';
import { env } from '../../config/env.js';
import { getSocketServer } from '../../config/socket.js';
import { initialEstimate, liveEstimate } from './gps.eta.js';
import {
  readClock,
  virtualTime,
  routeProgress,
  playback,
} from './simulation.js';
import { roadFor, roadPoint, steps } from './gps.route.js';

function broadcast(order: Purchase) {
  const rooms = ['admin', order.customer];
  if (order.shipment?.driver) rooms.push(order.shipment.driver);
  const channel = getSocketServer().to(rooms);
  channel.emit('orders:changed');
  if (order.shipment) channel.emit('shipments:changed');
}
// A time-limited MongoDB claim lets another process resume an interrupted OSRM request.
export async function routeNext() {
  const lease = new Date(Date.now() + 60000);
  const order = await Order.findOneAndUpdate(
    { state: { $in: ['Pending', 'Accepted'] }, routeDue: { $lte: new Date() } },
    { $set: { routeDue: lease } },
    { sort: { routeDue: 1 }, new: true, timestamps: false },
  );
  if (!order) return;
  const filter = {
    _id: order._id,
    routeDue: lease,
    state: { $in: ['Pending', 'Accepted'] },
  };
  let road;
  try {
    road = await roadFor(order);
  } catch {
    const failed = await Order.findOneAndUpdate(
      filter,
      { $set: { routeState: 'retry', routeDue: new Date(Date.now() + 60000) } },
      { new: true },
    );
    if (failed) broadcast(failed);
    return;
  }
  const places = await placesFor(road.road, road.roadMetres);
  const cities = cityPlan(
    road.road,
    road.roadMetres,
    order.origin!,
    order.destination,
    places,
  );
  const estimate = initialEstimate(
    road.roadMetres,
    new Date(),
    road.driveSeconds,
    cities.slice(1, -1).filter((c) => !c.distanceMarker).length,
  );
  // Assignment may have occurred while OSRM or Overpass was responding.
  const assigned =
    order.shipment ||
    (await Order.exists({ ...filter, 'shipment._id': { $exists: true } }));
  const saved = await Order.findOneAndUpdate(
    filter,
    {
      $set: {
        ...road,
        cities,
        estimate,
        ...(assigned
          ? {
              'shipment.eta': estimate.arrival,
              'shipment.stops': cities.map((c) => c.name),
            }
          : {}),
        routeState: 'ready',
      },
      // Force an initial snapshot even if routing finished during a pause.
      $unset: { routeDue: 1, simulationRevision: 1 },
    },
    { new: true },
  );
  if (saved) broadcast(saved);
}

export async function advanceDue(now = new Date()) {
  const clock = await readClock();
  if (+now < +clock.anchor) return;
  await advanceTrips(clock, now);
  const due = await Order.find({
    'shipment.tripId': { $exists: false },
    state: 'Accepted',
    routeState: 'ready',
    nextFixAt: { $exists: true },
    $or: [
      { simulationRevision: { $lt: clock.revision } },
      { simulationRevision: { $exists: false } },
      ...(clock.paused
        ? []
        : [{ simulationRevision: clock.revision, nextFixAt: { $lte: now } }]),
    ],
    'shipment.status': {
      $in: ['Dispatched', 'In Transit', 'Out for Delivery'],
    },
  })
    .select('+road +gpsLog')
    .slice('gpsLog', -5)
    .sort({ nextFixAt: 1 })
    .limit(100);
  for (const order of due) {
    const shipment = order.shipment!;
    if (!order.road || !order.roadMetres) continue;
    const total = order.roadMetres;
    const cities =
      order.cities ??
      cityPlan(order.road, total, order.origin!, order.destination);
    const stops =
      order.simulationDwellPoints ??
      (order.cities
        ? cities
            .slice(1, -1)
            .filter((c) => !c.distanceMarker)
            .map((c) => c.progress)
        : []);
    const dwell = order.simulationStopMs ?? env.ETA_STOP_MINUTES * 60000;
    const departure =
      order.simulationDeparture ??
      shipment.history.find((h) => h.label === 'Dispatched')?.at ??
      now;
    const driveMs =
      order.simulationDriveMs ??
      (total * 3600) /
        initialEstimate(total, departure, order.driveSeconds).estimatedKph;
    const virtual = virtualTime(clock, now);
    // Older active orders stored progress as an index in the 60-point route.
    const legacy = (shipment.gps?.step ?? 0) / steps;
    const start =
      order.simulationStart ??
      virtual -
        legacy * driveMs -
        stops.filter((f) => f <= legacy).length * dwell -
        Math.max(
          0,
          virtual - virtualTime(clock, shipment.gps?.at ?? departure),
        );
    const progress = routeProgress(virtual - start, driveMs, stops, dwell);
    if (progress.elapsed < (order.simulationElapsedMs ?? 0)) continue;
    const complete = progress.fraction === 1;
    const [lat, lng] = roadPoint(order.road, progress.fraction);
    const simulatedAt = new Date(+departure + Math.round(progress.elapsed));
    const gps = {
      step: (shipment.gps?.step ?? 0) + 1,
      lat,
      lng,
      progress: complete
        ? 100
        : Math.min(99.99, Math.floor(progress.fraction * 10000) / 100),
      at: now,
      simulatedAt,
    };
    const fix = {
      lat,
      lng,
      metres: total * progress.fraction,
      drivingMs: progress.driving,
      simulatedAt,
    };
    const recent = (order.gpsLog ?? []).flatMap((f) =>
      f.lat != null &&
      f.lng != null &&
      f.metres != null &&
      f.drivingMs != null &&
      f.simulatedAt
        ? [
            {
              lat: f.lat,
              lng: f.lng,
              metres: f.metres,
              drivingMs: f.drivingMs,
              simulatedAt: f.simulatedAt,
            },
          ]
        : [],
    );
    if (!recent.length) {
      const [lat, lng] = roadPoint(order.road, 0);
      recent.push({
        lat,
        lng,
        metres: 0,
        drivingMs: 0,
        simulatedAt: departure,
      });
    }
    const estimate = {
      ...liveEstimate(
        total,
        driveMs,
        order.road,
        [...recent, fix],
        progress.remainingStopMs,
        progress.stopped,
        order.simulationStart == null ? undefined : order.estimate,
      ),
      ...playback(clock, now, progress.remainingMs),
    };
    if (estimate.paused) estimate.currentKph = 0;

    const events: string[] = [];

    let status = shipment.status;
    if (status === 'Dispatched' && progress.elapsed > 0) {
      status = 'In Transit';
      events.push(status);
    }
    reachCities(cities, 0, departure, false);
    events.push(
      ...reachCities(cities, total * progress.fraction, now, complete),
    );
    const position = Math.max(
      0,
      cities.filter((c) => c.status === 'reached').length - 1,
    );
    if (
      progress.fraction >= 0.9 &&
      position >= cities.length - 2 &&
      status === 'In Transit'
    ) {
      status = 'Out for Delivery';
      events.push(status);
    }

    if (complete) events.push('Route complete · Awaiting driver confirmation');
    // Compare the persisted version and deadline. Concurrent ticks cannot append twice.
    const saved = await Order.findOneAndUpdate(
      {
        _id: order._id,
        __v: order.__v,
        nextFixAt: order.nextFixAt,
        state: 'Accepted',
        'shipment.status': shipment.status,
      },
      {
        $inc: { __v: 1 },
        $set: {
          simulationStart: start,
          simulationDeparture: departure,
          simulationRevision: clock.revision,
          simulationElapsedMs: progress.elapsed,
          simulationDriveMs: driveMs,
          simulationStopMs: dwell,
          'shipment.gps': gps,
          estimate,
          'shipment.eta': estimate.arrival,
          'shipment.status': status,
          cities,
          'shipment.stops': cities.map((c) => c.name),
          'shipment.position': position,
          'shipment.updatedAt': now,
          ...(!complete
            ? { nextFixAt: new Date(now.getTime() + env.GPS_INTERVAL_MS) }
            : {}),
        },
        ...(complete ? { $unset: { nextFixAt: 1 } } : {}),
        $push: {
          gpsLog: { ...fix, step: gps.step, at: now },
          ...(events.length
            ? {
                'shipment.history': {
                  $each: events.map((label) => ({ label, at: now })),
                },
              }
            : {}),
        },
      },
      { new: true, runValidators: true },
    );
    if (!saved) continue;
    const rooms = ['admin', saved.customer, saved.shipment!.driver!];
    getSocketServer()
      .to(rooms)
      .emit('gps:position', { id: shipment._id, gps, estimate });
    if (events.length) broadcast(saved);
  }
}
// Shared plans are committed before external place discovery. Recheck the route
// version and the latest truck progress after the network request.
export async function enrichTrip() {
  const lease = new Date(Date.now() + 30000);
  const job = await Order.findOneAndUpdate(
    {
      state: { $in: ['Pending', 'Accepted'] },
      cityDue: { $lte: new Date() },
      'shipment.status': { $nin: ['Delivered', 'Cancelled'] },
    },
    { $set: { cityDue: lease } },
    { new: true, timestamps: false },
  ).select('+road');
  if (!job?.road || !job.roadMetres) return;
  const places = await placesFor(job.road, job.roadMetres);
  const current = await Order.findOne({
    _id: job._id,
    cityDue: lease,
    'shipment.routeVersion': job.shipment?.routeVersion,
    state: { $in: ['Pending', 'Accepted'] },
    'shipment.status': { $nin: ['Delivered', 'Cancelled'] },
  });
  if (!current) return;
  const before = current.cities?.map((c) => c.toObject()) ?? [];
  const solo = !current.shipment?.tripId;
  const cities = cityPlan(
    job.road,
    job.roadMetres,
    current.origin!,
    current.destination,
    places,
    current.cityStart ?? 0,
    before.at(-1)?.metres ?? job.roadMetres,
    before,
    solo,
  );
  if (!current.shipment) {
    const estimate = initialEstimate(
      job.roadMetres,
      new Date(),
      job.driveSeconds,
      cities.slice(1, -1).filter((c) => !c.distanceMarker).length,
    );
    const updated = await Order.findOneAndUpdate(
      { _id: job._id, state: 'Pending', cityDue: lease, __v: current.__v },
      { $inc: { __v: 1 }, $set: { cities, estimate }, $unset: { cityDue: 1 } },
      { new: true },
    );
    if (updated) broadcast(updated);
    return;
  }
  const loaded = ['In Transit', 'Out for Delivery', 'Dispatched'].includes(
    current.shipment.status,
  );
  const now = new Date();
  const events = loaded
    ? reachCities(
        cities,
        current.estimate?.coveredMetres ?? 0,
        now,
        current.shipment.gps?.progress === 100,
      )
    : [];
  const saved = await Order.findOneAndUpdate(
    { _id: current._id, cityDue: lease, __v: current.__v },
    {
      $inc: { __v: 1 },
      $set: {
        cities,
        ...(solo
          ? {
              'shipment.stops': cities.map((c) => c.name),
              'shipment.position': Math.max(
                0,
                cities.filter((c) => c.status === 'reached').length - 1,
              ),
              ...(loaded
                ? {
                    simulationDwellPoints:
                      current.simulationDwellPoints ??
                      before
                        .slice(1, -1)
                        .filter((c) => !c.distanceMarker)
                        .map((c) => c.progress),
                  }
                : {}),
            }
          : {}),
      },
      $unset: { cityDue: 1 },
      ...(events.length
        ? {
            $push: {
              'shipment.history': {
                $each: events.map((label) => ({ label, at: now })),
              },
            },
          }
        : {}),
    },
    { new: true },
  );
  if (saved) broadcast(saved);
}
let stopWorker: (() => void) | undefined;
export function startTracking() {
  if (stopWorker) return stopWorker;
  function loop(task: () => Promise<void>, ms: number) {
    let running = false;
    const timer = setInterval(async () => {
      if (running) return;
      running = true;
      try {
        await task();
      } catch (e) {
        console.error(
          'Tracking worker retry',
          e instanceof Error ? e.name : 'Database error',
        );
      } finally {
        running = false;
      }
    }, ms);
    timer.unref();
    return timer;
  }
  const routing = loop(routeNext, 1500);
  const discovery = loop(enrichTrip, 2500);
  const movement = loop(advanceDue, Math.min(env.GPS_INTERVAL_MS, 500));
  stopWorker = () => {
    stopWorker = undefined;
    clearInterval(routing);
    clearInterval(discovery);
    clearInterval(movement);
  };
  return stopWorker;
}
