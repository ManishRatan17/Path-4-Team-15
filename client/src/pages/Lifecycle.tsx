import { useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import {
  Check,
  ChevronsRight,
  Clock,
  ExternalLink,
  MapPin,
  Navigation,
  Package,
  Power,
  Truck,
} from 'lucide-react';
import type { Actor, Shipment } from '../services';
import {
  AnimatedCheckmark,
  Badge,
  Button,
  Card,
  CardContent,
  StatusPill,
  SuccessBurst,
} from '@/components';
import { cn } from '@/lib/utils';

const stages = [
  'Order Placed',
  'Confirmed',
  'Processing',
  'Ready for Dispatch',
  'Dispatched',
  'In Transit',
  'Out for Delivery',
  'Delivered',
];

export function Lifecycle({
  shipment,
  createdAt,
}: {
  shipment?: Shipment;
  createdAt: string;
}) {
  return (
    <ol className="lifecycle relative space-y-2.5 pl-6">
      <div
        className="absolute left-[11px] top-2 bottom-2 w-0.5 bg-border"
        aria-hidden="true"
      />
      {stages.map((stage) => {
        const at =
          stage === 'Order Placed'
            ? createdAt
            : shipment?.history.find((h) => h.label === stage)?.at;
        const done = !!at;
        return (
          <li
            key={stage}
            className={cn(
              'relative flex flex-wrap items-center justify-between gap-2 text-xs',
              done ? 'done text-foreground' : 'text-muted-foreground',
            )}
          >
            <span
              className={cn(
                'absolute -left-6 flex h-5 w-5 items-center justify-center rounded-full border-2',
                done
                  ? 'border-emerald-500 bg-emerald-500 text-white'
                  : 'border-border bg-card text-muted-foreground',
              )}
              aria-hidden="true"
            >
              {done ? (
                <Check className="h-3 w-3" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-current" />
              )}
            </span>
            <b className="font-semibold">{stage}</b>
            <time className="font-mono text-[11px]">
              {at ? new Date(at).toLocaleString('en-IN') : 'Pending'}
            </time>
          </li>
        );
      })}
    </ol>
  );
}

function SlideToConfirmButton({
  label,
  busy,
  isDelivery = false,
  onConfirm,
}: {
  label: string;
  busy: boolean;
  isDelivery?: boolean;
  onConfirm: () => void;
}) {
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const [confirmed, setConfirmed] = useState(false);

  function trigger() {
    if (busy || confirmed) return;
    setConfirmed(true);
    onConfirm();
    window.setTimeout(() => setConfirmed(false), 1800);
  }

  return (
    <div className="relative space-y-2">
      <div
        ref={trackRef}
        className={cn(
          'relative flex h-14 w-full items-center overflow-hidden rounded-2xl border p-1.5 shadow-sm transition-colors',
          confirmed
            ? 'border-emerald-500 bg-emerald-600 text-white'
            : 'border-amber-400/70 bg-navy-800 text-white dark:bg-navy-900',
        )}
      >
        {/* Draggable thumb for touch/pointer swipe */}
        {!confirmed && (
          <motion.div
            drag={reduced ? false : 'x'}
            dragConstraints={trackRef}
            dragElastic={0.05}
            dragSnapToOrigin
            onDragEnd={(_, info) => {
              const width = trackRef.current?.offsetWidth ?? 260;
              if (info.offset.x > width * 0.42) {
                trigger();
              }
            }}
            className="z-10 flex h-11 w-12 shrink-0 cursor-grab active:cursor-grabbing items-center justify-center rounded-xl bg-signal text-navy-900 shadow-md"
            aria-hidden="true"
            title="Swipe right or tap to confirm"
          >
            <ChevronsRight className="h-5 w-5" />
          </motion.div>
        )}

        {/* Full-width accessible button preserving exact text for keyboard & tests */}
        <button
          type="button"
          disabled={busy}
          onClick={trigger}
          className="relative z-10 flex h-full flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold tracking-wide text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal disabled:opacity-60"
        >
          {confirmed ? (
            <>
              <AnimatedCheckmark size={20} className="text-white" />
              <span>Confirmed!</span>
            </>
          ) : (
            <span>{busy ? 'Confirming…' : label}</span>
          )}
        </button>
      </div>

      {isDelivery && <SuccessBurst show={confirmed} />}

      <p className="text-center text-[11px] text-muted-foreground">
        Slide arrow or tap button to {label.toLowerCase()}
      </p>
    </div>
  );
}

export function StageAction({
  item,
  actor,
  busy,
  update,
}: {
  item: Shipment;
  actor: Actor;
  busy: boolean;
  update: (body: unknown) => void;
}) {
  if (
    actor.role === 'delivery' &&
    item.driver === actor.id &&
    item.tripId &&
    item.status === 'Ready for Dispatch' &&
    item.itinerary?.some((t) => t.own && t.atStop && t.kind === 'pickup')
  ) {
    return (
      <SlideToConfirmButton
        label="Confirm pickup"
        busy={busy}
        onConfirm={() => update({ action: 'pickup' })}
      />
    );
  }

  if (
    item.cod?.routeState &&
    actor.role === 'delivery' &&
    (item.driver !== actor.id ||
      item.status !== 'Out for Delivery' ||
      item.gps?.progress !== 100)
  ) {
    return null;
  }

  const next = item.stops[item.position + 1];
  const steps: Record<string, [string, string, string]> = {
    Confirmed: ['admin', 'process', 'Start processing'],
    Processing: ['admin', 'ready', 'Mark ready for dispatch'],
    'Ready for Dispatch': ['admin', 'confirmDispatch', 'Confirm dispatch'],
    Dispatched: ['delivery', 'transit', 'Start transit'],
    'In Transit':
      item.position < item.stops.length - 2
        ? ['delivery', 'reach', 'Reached ' + next]
        : ['delivery', 'out', 'Out for delivery'],
    'Out for Delivery': ['delivery', 'deliver', 'Confirm delivery'],
  };

  const step = steps[item.status];
  if (!step || actor.role !== step[0]) return null;

  const payload =
    step[1] === 'reach' ? { action: 'reach', city: next } : { action: step[1] };

  if (actor.role === 'delivery' && step[1] === 'deliver') {
    return (
      <SlideToConfirmButton
        label={step[2]}
        busy={busy}
        isDelivery
        onConfirm={() => update(payload)}
      />
    );
  }

  return (
    <Button
      variant="accent"
      size={actor.role === 'delivery' ? 'lg' : 'md'}
      className={actor.role === 'delivery' ? 'w-full' : undefined}
      disabled={busy}
      onClick={() => update(payload)}
    >
      {step[2]}
    </Button>
  );
}

function mapsDirectionUrl(destination: string, point?: [number, number]) {
  const target = point ? `${point[0]},${point[1]}` : destination;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(target)}`;
}

export function DriverStops({
  items,
  track,
}: {
  items: Shipment[];
  track: (id: string) => void;
}) {
  const [onDuty, setOnDuty] = useState(true);

  const active = items.filter(
    (s) =>
      s.tripId &&
      s.itinerary?.length &&
      !['Delivered', 'Cancelled'].includes(s.status),
  );
  const trip = active[0];

  const nonDelivered = items.filter(
    (s) => !['Delivered', 'Cancelled'].includes(s.status),
  );
  const primaryShipment = nonDelivered[0];

  const itinerary = trip?.itinerary ?? [];
  const remainingStops = itinerary
    .map((stop, i) => ({ stop, i }))
    .filter(({ stop }) => !stop.done && stop.kind !== 'via');
  const completedCount = itinerary.filter(
    (s) => s.done && s.kind !== 'via',
  ).length;
  const totalStopsCount = itinerary.filter((s) => s.kind !== 'via').length;
  const tripPct =
    totalStopsCount > 0
      ? Math.round((completedCount / totalStopsCount) * 100)
      : primaryShipment
        ? Math.round(
            primaryShipment.gps?.progress ??
              (primaryShipment.position * 100) /
                Math.max(1, primaryShipment.stops.length - 1),
          )
        : 0;

  const nextStopEntry = remainingStops[0];
  const nextShipment = nextStopEntry
    ? active.find(
        (s) =>
          s.tripId === trip.tripId &&
          s.routeVersion === trip.routeVersion &&
          s.itinerary?.[nextStopEntry.i]?.own,
      )
    : primaryShipment;

  return (
    <div className="space-y-4">
      {/* Driver Status & Trip Summary Header */}
      <Card className="border-navy-200/80 bg-gradient-to-br from-navy-800 to-navy-900 text-white shadow-elevated">
        <CardContent className="pt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-signal text-navy-900">
                <Truck className="h-5 w-5" />
              </span>
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Today&apos;s Route
                </h2>
                <p className="text-xs text-navy-200">
                  {nonDelivered.length} active{' '}
                  {nonDelivered.length === 1 ? 'shipment' : 'shipments'} ·{' '}
                  {items.length} total assigned
                </p>
              </div>
            </div>

            {/* Online / On-duty Toggle */}
            <button
              type="button"
              role="switch"
              aria-checked={onDuty}
              onClick={() => setOnDuty((d) => !d)}
              className={cn(
                'inline-flex min-h-[40px] items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal',
                onDuty
                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/20 bg-white/10 text-navy-200',
              )}
            >
              <Power className="h-3.5 w-3.5" />
              {onDuty ? 'On Duty' : 'Off Duty'}
            </button>
          </div>

          {/* Trip Progress Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-navy-200">
              <span>Trip completion</span>
              <span className="font-mono font-bold text-amber-300 tabular-nums">
                {tripPct}%
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/15">
              <div
                className="h-full rounded-full bg-signal transition-all duration-500"
                style={{ width: `${Math.max(4, tripPct)}%` }}
              />
            </div>
          </div>

          {primaryShipment?.estimate && (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded-xl bg-white/10 px-3 py-2">
                <span className="text-navy-200">Remaining</span>
                <div className="font-display text-sm font-bold text-white">
                  {(primaryShipment.estimate.remainingMetres / 1000).toFixed(1)}{' '}
                  km
                </div>
              </div>
              <div className="rounded-xl bg-white/10 px-3 py-2">
                <span className="text-navy-200">Est. arrival</span>
                <div className="font-display text-sm font-bold text-amber-300">
                  {new Date(primaryShipment.estimate.arrival).toLocaleTimeString(
                    'en-IN',
                    { hour: '2-digit', minute: '2-digit' },
                  )}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Highlighted Next Stop Card for Single/Manual Shipments when no shared trip */}
      {!trip && primaryShipment && (
        <Card className="border-signal/60 shadow-card">
          <CardContent className="pt-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <Badge variant="accent">Next stop</Badge>
              <StatusPill status={primaryShipment.status} pulse />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-foreground">
                {primaryShipment.cod?.address ??
                  primaryShipment.stops[primaryShipment.position + 1] ??
                  primaryShipment.stops.at(-1)}
              </h3>
              <p className="text-xs text-muted-foreground">
                {primaryShipment.stops[0]} → {primaryShipment.stops.at(-1)}
              </p>
            </div>
            {primaryShipment.cod && (
              <div className="rounded-xl bg-muted/40 p-3 text-xs space-y-1">
                <div className="flex items-center gap-1.5 font-semibold text-foreground">
                  <Package className="h-3.5 w-3.5 text-signal" />
                  {primaryShipment.cod.lines
                    .map((l) => `${l.sku} × ${l.quantity} reams`)
                    .join(', ')}
                </div>
                <p className="text-muted-foreground">
                  COD ₹{primaryShipment.cod.total.toLocaleString('en-IN')} ·{' '}
                  {primaryShipment.cod.contact} ({primaryShipment.cod.phone})
                </p>
              </div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <a
                href={mapsDirectionUrl(
                  primaryShipment.cod?.address ??
                    primaryShipment.stops.at(-1) ??
                    'Mumbai',
                  primaryShipment.gps
                    ? [primaryShipment.gps.lat, primaryShipment.gps.lng]
                    : undefined,
                )}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted"
              >
                <Navigation className="h-4 w-4 text-blue-600" />
                Navigate
                <ExternalLink className="h-3 w-3 opacity-60" />
              </a>
              <Button
                variant="accent"
                size="lg"
                onClick={() => track(primaryShipment._id)}
              >
                Open Stop
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Shared Trip Next Stops Card Stack (preserves aria-label="Driver itinerary" & exact labels) */}
      {trip && (
        <section
          className="driver-stops rounded-2xl border border-border/80 bg-card p-4 shadow-card space-y-3 sm:p-5"
          aria-label="Driver itinerary"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-bold text-foreground">
                Next stops
              </h3>
              <p className="text-xs text-muted-foreground">
                {trip.waiting ?? 'On the way'} · {active.length} active{' '}
                {active.length === 1 ? 'shipment' : 'shipments'}
              </p>
            </div>
            <Badge variant="info">{remainingStops.length} remaining</Badge>
          </div>

          {nextStopEntry && (
            <div className="rounded-xl border border-signal/70 bg-amber-50/70 p-4 dark:bg-amber-950/30 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Badge variant="accent">Next stop</Badge>
                <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                  <Clock className="h-3.5 w-3.5 text-signal" />
                  {nextStopEntry.stop.atStop
                    ? 'At stop'
                    : 'ETA ' +
                      new Date(nextStopEntry.stop.eta).toLocaleString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                </span>
              </div>
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-signal" />
                <div>
                  <div className="font-display text-base font-bold text-foreground">
                    {nextStopEntry.stop.kind === 'pickup'
                      ? 'Collect'
                      : 'Deliver'}{' '}
                    · {nextStopEntry.stop.label}
                  </div>
                  {nextShipment?.cod && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {nextShipment.cod.lines
                        .map((l) => `${l.sku} × ${l.quantity} reams`)
                        .join(', ')}{' '}
                      · COD ₹{nextShipment.cod.total.toLocaleString('en-IN')}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <a
                  href={mapsDirectionUrl(
                    nextStopEntry.stop.label,
                    nextStopEntry.stop.point,
                  )}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-bold text-foreground hover:bg-muted"
                >
                  <Navigation className="h-4 w-4 text-blue-600" />
                  Navigate
                  <ExternalLink className="h-3 w-3 opacity-60" />
                </a>
                {nextShipment && (
                  <Button
                    variant="accent"
                    size="lg"
                    onClick={() => track(nextShipment._id)}
                  >
                    Open stop details
                  </Button>
                )}
              </div>
            </div>
          )}

          <ol className="divide-y divide-border/70">
            {trip.itinerary!.map((stop, i) => {
              if (stop.done || stop.kind === 'via') return null;
              const item = active.find(
                (s) =>
                  s.tripId === trip.tripId &&
                  s.routeVersion === trip.routeVersion &&
                  s.itinerary?.[i]?.own,
              );
              return (
                <li
                  key={i}
                  className={cn(
                    'flex flex-wrap items-center justify-between gap-2 py-3 text-sm',
                    i === nextStopEntry?.i && 'font-semibold',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <b className="block text-foreground">
                      {stop.kind === 'pickup' ? 'Collect' : 'Deliver'} ·{' '}
                      {stop.label}
                    </b>
                    <span className="text-xs text-muted-foreground">
                      {stop.atStop
                        ? 'At stop'
                        : 'ETA ' +
                          new Date(stop.eta).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                    </span>
                  </div>
                  {item && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="min-h-[40px]"
                      onClick={() => track(item._id)}
                    >
                      Open {item._id}
                    </Button>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
