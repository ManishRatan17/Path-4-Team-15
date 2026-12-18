import { useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  MapPin,
  Package,
  Share2,
  Truck,
  User,
} from 'lucide-react';
import { RoadMap } from './RoadMap';
import { Lifecycle, StageAction } from './Lifecycle';
import type { Actor, Options, Shipment } from '../services';
import {
  Badge,
  Button,
  Select,
  ShipmentTimeline,
  StatusPill,
} from '@/components';
import { useNotifications } from '@/contexts/NotificationContext';
import { cn } from '@/lib/utils';

const time = (value: string) =>
  new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'medium',
  });

export default function Tracking({
  item,
  actor,
  options,
  busy,
  update,
}: {
  item: Shipment;
  actor: Actor;
  options?: Options;
  busy: boolean;
  update: (body: unknown) => void;
}) {
  const { flashedIds } = useNotifications();
  const [copied, setCopied] = useState(false);

  const { stops, position, status, history } = item;
  const awaiting = status === 'Out for Delivery' && item.gps?.progress === 100;
  const cities = item.cities;
  const currentCity = cities?.filter((c) => c.status === 'reached').at(-1);
  const nextCity = cities?.find((c) => c.status === 'pending');
  const next = stops[position + 1];
  const progress =
    item.gps?.progress ??
    Math.round((position * 100) / Math.max(1, stops.length - 1));

  const driverName =
    options?.people.find((p) => p._id === item.driver)?.name ??
    (item.driver ? 'Assigned driver' : 'Unassigned');

  const customerName = item.transfer
    ? stops.at(-1) + ' warehouse'
    : (options?.people.find((p) => p._id === item.customer)?.name ??
      item.cod?.company);

  function copyTrackingId() {
    navigator.clipboard?.writeText(item._id).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  }

  const timelineSteps = cities?.length
    ? cities.map((c) => ({
        label: c.name,
        at: c.reachedAt,
        done: !!c.reachedAt,
        current: nextCity === c,
      }))
    : stops.map((city, i) => ({
        label: city,
        done: i <= position,
        current: i === position + 1,
      }));

  return (
    <article
      className={cn(
        'rounded-2xl border border-border/80 bg-card p-5 shadow-card space-y-5 sm:p-6',
        flashedIds.has(item._id) && 'live-flash',
      )}
    >
      {/* Top Route Header */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/70 pb-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-extrabold text-foreground sm:text-2xl">
              {stops[0]} → {stops.at(-1)}
            </h2>
            <StatusPill
              status={item.receivedAt ? 'Received' : status}
              pulse={status === 'In Transit' || status === 'Out for Delivery'}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Keep first <code> in <article> strictly as item._id for test assertions */}
            <code className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
              {item._id}
            </code>
            <button
              type="button"
              onClick={copyTrackingId}
              className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-emerald-500" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Share ID
                </>
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="info" className="gap-1.5 py-1 px-3">
            <Clock className="h-3.5 w-3.5" />
            {status === 'Delivered'
              ? 'Delivered'
              : awaiting
                ? 'Arrived · Awaiting confirm'
                : `ETA ${new Date(item.estimate?.arrival ?? item.eta).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}
          </Badge>
        </div>
      </div>

      {/* COD / Order Metadata Strip */}
      {item.cod && (
        <div className="advice rounded-xl border border-border/80 bg-paper-soft/70 p-4 dark:bg-navy-900/50 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <b className="font-display text-sm font-bold text-foreground">
              {item.cod.company} / COD INR{' '}
              {item.cod.total.toLocaleString('en-IN')}
            </b>
            <Badge variant="accent">
              <Share2 className="h-3 w-3" />
              COD Consignment
            </Badge>
          </div>
          <p className="font-mono text-xs text-muted-foreground">
            {item.cod.id} /{' '}
            {item.cod.lines.map((l) => l.sku + ' x ' + l.quantity).join(', ')}
          </p>
          <p className="text-xs text-foreground">
            {item.cod.contact} / {item.cod.phone}
          </p>
          <p className="text-xs font-medium text-foreground">
            {item.cod.address} {item.cod.pin}
          </p>
        </div>
      )}

      {/* Big Live Map */}
      {!item.cod?.routeState &&
        status !== 'Cancelled' &&
        ['Mumbai', 'Sriperumbudur'].includes(stops.at(-1)!) && (
          <RoadMap id={stops.at(-1)!} state="ready" shipment={item} />
        )}
      {item.cod?.routeState && status !== 'Cancelled' && (
        <RoadMap id={item.cod.id} state={item.cod.routeState} shipment={item} />
      )}

      {/* ETA & Driver Summary Sheet Card */}
      <section className="grid grid-cols-1 gap-3 rounded-xl border border-border/80 bg-muted/35 p-4 sm:grid-cols-3">
        <div className="space-y-1">
          <small className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            <MapPin className="h-3 w-3 text-emerald-500" />
            Current checkpoint
          </small>
          <div className="font-display text-sm font-bold text-foreground">
            {cities?.length
              ? (currentCity?.name ?? 'Awaiting pickup')
              : (item.itinerary?.filter((t) => t.done).at(-1)?.label ??
                stops[position])}
          </div>
        </div>
        <div className="space-y-1">
          <small className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            <Truck className="h-3 w-3 text-signal" />
            Next checkpoint
          </small>
          <div className="font-display text-sm font-bold text-foreground">
            {cities?.length
              ? (nextCity?.name ?? 'End of route')
              : (item.itinerary?.find((t) => !t.done)?.label ??
                next ??
                'End of route')}
          </div>
        </div>
        <div className="space-y-1">
          <small className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            <Clock className="h-3 w-3 text-blue-500" />
            {status === 'Delivered'
              ? 'Delivered at'
              : awaiting
                ? 'Simulated arrival'
                : item.estimate?.multiplier
                  ? 'Simulated ETA'
                  : 'Estimated arrival'}
          </small>
          <div className="font-display text-sm font-bold text-foreground">
            {time(
              status === 'Delivered'
                ? history[
                    item.receivedAt ? history.length - 2 : history.length - 1
                  ].at
                : (item.estimate?.arrival ?? item.eta),
            )}
          </div>
        </div>
      </section>

      {/* Driver / Cargo Info Bar */}
      {(options || item.sku || item.deadline) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/60 px-4 py-2.5 text-xs text-muted-foreground">
          {options && (
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <User className="h-3.5 w-3.5 text-signal" />
              {customerName} · {driverName}
            </span>
          )}
          {item.sku && (
            <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
              <Package className="h-3.5 w-3.5 text-signal" />
              {item.transfer ? 'Warehouse transfer' : 'Customer order'} /{' '}
              {item.sku} / {item.quantity} reams
            </span>
          )}
          {item.deadline && (
            <span>Delivery deadline · {time(item.deadline)}</span>
          )}
        </div>
      )}

      {/* Shared Trip Stops */}
      {item.itinerary && (
        <div className="space-y-2.5 rounded-xl border border-border/80 bg-muted/20 p-4">
          <h3 className="font-display text-base font-bold">Shared trip stops</h3>
          {item.waiting && status !== 'Delivered' && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {item.waiting}
            </p>
          )}
          <ol className="space-y-2 text-xs">
            {item.itinerary.map((t, i) => (
              <li
                key={i}
                className={cn(
                  'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2',
                  t.done
                    ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-200'
                    : 'border-border/70 bg-card text-foreground',
                )}
              >
                <span>
                  {t.kind === 'drop'
                    ? 'Delivery'
                    : t.kind === 'pickup'
                      ? 'Pickup'
                      : 'Checkpoint'}{' '}
                  · {t.label}{' '}
                  {t.own && <b className="text-signal">· This shipment</b>}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {t.done ? 'Completed' : time(t.eta)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}

      {/* Warehouse Transfer Receipt */}
      {item.transfer && status === 'Delivered' && !item.receivedAt && (
        <div className="advice flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/70 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/30">
          <p className="text-sm font-medium text-emerald-950 dark:text-emerald-200">
            Awaiting receipt at {stops.at(-1)}. Confirm only after counting the
            delivery.
          </p>
          {actor.role === 'admin' && (
            <Button
              variant="success"
              disabled={busy}
              onClick={() => update({ action: 'receive' })}
            >
              Confirm warehouse receipt
            </Button>
          )}
        </div>
      )}

      {awaiting && (
        <p
          className="advice rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200"
          role="status"
        >
          Route complete. Awaiting confirmation from the assigned delivery
          person.
        </p>
      )}

      {/* Admin Assign Driver */}
      {options && status === 'Created' && (
        <form
          className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/40 p-3.5"
          onSubmit={(e) => {
            e.preventDefault();
            update({
              action: 'assign',
              driver: new FormData(e.currentTarget).get('driver'),
            });
          }}
        >
          <Select
            name="driver"
            required
            aria-label="Delivery person"
            defaultValue=""
            className="flex-1 min-w-[200px]"
          >
            <option disabled value="">
              Select delivery person
            </option>
            {options.people
              .filter((p) => p.role === 'delivery')
              .map((p) => (
                <option value={p._id} key={p._id}>
                  {p.name}
                </option>
              ))}
          </Select>
          <Button type="submit" variant="accent" disabled={busy}>
            Assign
          </Button>
        </form>
      )}

      {/* Role Stage Actions */}
      {item.cod?.origin ? (
        <div className="space-y-4">
          <StageAction item={item} actor={actor} busy={busy} update={update} />
          <div className="space-y-2">
            <h3 className="font-display text-base font-bold">Order timeline</h3>
            <Lifecycle shipment={item} createdAt={history[0].at} />
          </div>
        </div>
      ) : (
        actor.role === 'delivery' &&
        status !== 'Cancelled' &&
        status !== 'Delivered' && (
          <Button
            variant="accent"
            size="lg"
            className="w-full sm:w-auto"
            disabled={busy}
            onClick={() =>
              update(
                status === 'Assigned'
                  ? { action: 'dispatch' }
                  : next
                    ? { action: 'reach', city: next }
                    : { action: 'deliver' },
              )
            }
          >
            {status === 'Assigned'
              ? 'Start transit'
              : next
                ? 'Reached ' + next
                : 'Confirm delivery'}
          </Button>
        )
      )}

      {/* Animated Shipment Progress & Moving Truck Timeline */}
      <div className="space-y-3 rounded-xl border border-border/80 bg-background/60 p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-base font-bold">Route progress</h3>
          <b className="font-mono text-sm font-extrabold text-foreground tabular-nums">
            {progress}%
          </b>
        </div>
        <ShipmentTimeline
          steps={timelineSteps}
          progress={progress}
          compact={!cities?.length && !!item.itinerary}
        />
        {cities?.length && cities.some((c) => c.distanceMarker) && (
          <small className="block text-[11px] text-muted-foreground">
            Distance markers show road progress where a place name is
            unavailable.
          </small>
        )}
        {cities && cities.length > 2 && (
          <small className="block text-[11px] text-muted-foreground">
            City data ©{' '}
            <a
              href="https://www.openstreetmap.org/copyright"
              className="underline hover:text-foreground"
            >
              OpenStreetMap contributors
            </a>
          </small>
        )}
      </div>

      {/* Tracking History Log */}
      <div className="space-y-2">
        <h3 className="font-display text-base font-bold">Tracking history</h3>
        <div className="divide-y divide-border/70 rounded-xl border border-border/80 bg-muted/20 px-4">
          {[...history].reverse().map((event, i) => (
            <div
              className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              key={i}
            >
              <span className="font-medium text-foreground">{event.label}</span>
              <time className="font-mono text-[11px] text-muted-foreground">
                {time(event.at)}
              </time>
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}
