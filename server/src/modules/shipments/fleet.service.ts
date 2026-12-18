import type { Actor } from '../auth/auth.service.js';
import { User } from '../auth/auth.model.js';
import { env } from '../../config/env.js';
import { waypoints } from './gps.route.js';
import { list } from './shipments.service.js';

// Include dispatched loads awaiting their first fix and arrivals awaiting handoff.
export async function fleet(actor: Actor) {
  const loads = await list(actor, true);
  const drivers = await User.find(
    { _id: { $in: [...new Set(loads.map((s) => s.driver).filter(Boolean))] } },
    'name',
  ).lean();
  const names = new Map(drivers.map((d) => [String(d._id), d.name]));
  const seen = new Set<string>();
  return loads
    .sort(
      (a, b) =>
        Number(!!b.gps?.progress && b.gps.progress === 100) -
          Number(!!a.gps?.progress && a.gps.progress === 100) ||
        +a.eta - +b.eta,
    )
    .filter((s) => {
      if (!s.tripId) return true;
      if (seen.has(s.tripId)) return false;
      seen.add(s.tripId);
      return true;
    })
    .map((s) => {
      const cod = 'cod' in s ? s.cod : undefined;
      const gps = s.gps;
      const valid =
        gps &&
        gps.lat != null &&
        gps.lng != null &&
        Math.abs(gps.lat) <= 90 &&
        Math.abs(gps.lng) <= 180 &&
        gps.at;
      const origin = s.stops[0];
      const destination = s.stops.at(-1);
      const dispatchedAt = s.history.find(
        (h) => h.label === 'Dispatched' || h.label.startsWith('Departed '),
      )?.at;
      const checkpoint =
        s.position === 0 && cod?.pickup?.length === 2
          ? cod.pickup
          : waypoints[s.stops[s.position]];
      return {
        _id: s._id,
        tripId: s.tripId,
        routeVersion: s.routeVersion,
        itinerary: s.itinerary,
        waiting: s.waiting,
        members: s.tripId
          ? loads
              .filter((m) => m.tripId === s.tripId)
              .map((m) => ({ id: m._id, destination: m.stops.at(-1) }))
          : undefined,
        origin,
        destination,
        dispatchedAt,
        progress: Math.round(
          (100 * s.position) / Math.max(1, s.stops.length - 1),
        ),
        status: s.status,
        driverName: names.get(s.driver ?? '') ?? 'Unassigned',
        gps: valid ? gps : undefined,
        checkpoint,
        source: cod?.routeState ? 'simulated' : valid ? 'real' : 'checkpoint',
        eta: s.eta,
        estimate: 'estimate' in s ? s.estimate : undefined,
        orderId: cod?.routeState ? cod.id : undefined,
        routeReady: cod?.routeState
          ? cod.routeState === 'ready'
          : destination === 'Mumbai' || destination === 'Sriperumbudur',
        staleAfterMs: Math.max(15000, env.GPS_INTERVAL_MS * 4),
      };
    });
}
