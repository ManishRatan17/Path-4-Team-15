import { createHash } from 'node:crypto';
import { z } from 'zod';
import { sites, type Site } from '../inventory/inventory.schema.js';
import { snapshot } from '../inventory/inventory.service.js';
import { forecast, DAY, indiaDay } from '../inventory/inventory.forecast.js';
import { primary } from '../procurement/store.js';
import { risk } from '../procurement/analytics.js';
import {
  capacities,
  loadStock,
  materialKg,
  outstanding,
  reamKg,
} from './capacity.js';
export const scenario = z
  .object({
    demand: z.number().int().min(0).max(500).default(0),
    shortage: z.enum(sites).optional(),
    delay: z.number().int().min(0).max(180).default(0),
    unavailable: z
      .array(z.string().regex(/^[a-f0-9]{24}$/))
      .max(500)
      .default([]),
  })
  .strict();
export type Scenario = z.infer<typeof scenario>;
export const fingerprint = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
type Action = {
  kind: 'Transfer' | 'Manufacture' | 'Procure';
  site: Site;
  item: string;
  quantity: number;
  version: number;
  day?: string;
  supplier?: string;
  price?: number;
  lead?: number;
};
type Row = {
  site: Site;
  name: string;
  unit: string;
  available: number;
  reserved: number;
  incoming: number;
  transit: number | null;
  safety: number;
  health: string;
  note: string;
  action?: Action;
};
export async function data() {
  const stock = await loadStock();
  const formulas = await primary.Formula.find();
  const suppliers = await primary.Supplier.find({
    active: true,
    deletedAt: null,
  });
  const drafts = await primary.PO.find({ status: 'Draft' });
  const closed = await primary.PO.find({ status: 'Closed' });
  const usage = await primary.Movement.find({
    kind: { $in: ['Consume', 'Waste'] },
    at: { $gte: new Date(Date.now() - 14 * DAY) },
  });
  return {
    ...stock,
    formulas,
    suppliers,
    drafts,
    closed,
    usage,
    now: new Date(),
  };
}
export function health(d: Awaited<ReturnType<typeof data>>, s: Scenario) {
  const capacity = capacities(d);
  const room = (site: string) =>
    capacity.find((w) => w.site === site && w.active)?.free ?? 0;
  const rows: Row[] = [];
  const ingredients = new Map<string, number>();
  const factor = 1 + s.demand / 100;
  for (const p of d.products.filter((p) => !p.archived)) {
    const bins = snapshot(p, +d.now, d.sites).map((r) => {
      const available = s.shortage === r.site ? 0 : r.available;
      const output = d.batches
        .filter((b) => b.sku === p._id && b.site === r.site)
        .reduce((n, b) => n + b.quantity, 0);
      const incoming = r.incoming + output;
      return {
        ...r,
        available,
        incoming,
        ...forecast(
          r.demand.map((x) => x.quantity * factor),
          available,
          incoming,
          r.lead,
          +d.now,
        ),
      };
    });
    for (const r of bins) {
      if (!capacity.some((w) => w.site === r.site && w.active)) continue;
      const row: Row = {
        site: r.site,
        name: p._id,
        unit: 'ream',
        available: r.available,
        reserved: r.reserved,
        incoming: r.incoming,
        transit: r.transit,
        safety: r.safety,
        health:
          r.daily && r.available + r.incoming > r.reorder + r.daily * 28
            ? 'Overstock'
            : r.risk,
        note: 'Reorder at ' + r.reorder,
      };
      rows.push(row);
      if (!r.needed) continue;
      if (r.incoming) {
        row.note = 'Recheck after pending supply';
        continue;
      }
      const mill = bins[0];
      const transfer = r.site !== 'Bengaluru';
      const quantity = transfer
        ? Math.min(r.needed, Math.max(0, mill.available - mill.reorder))
        : Math.min(100000, r.needed);
      if (
        !quantity ||
        s.shortage === 'Bengaluru' ||
        !capacity.some((w) => w.site === 'Bengaluru' && w.active)
      ) {
        row.note = 'No mill surplus for transfer';
        continue;
      }
      if (room(r.site) < quantity * reamKg(p.size, p.gsm)) {
        row.note = 'Insufficient storage';
        continue;
      }
      if (transfer) {
        row.note = 'From Bengaluru surplus';
        row.action = {
          kind: 'Transfer',
          site: r.site,
          item: p._id,
          quantity,
          version: r.version,
          day: r.day,
        };
      } else {
        const f = d.formulas.find((f) => f.sku === p._id);
        if (!f) {
          row.note = 'Define bill of materials';
          continue;
        }
        for (const i of f.inputs)
          ingredients.set(
            i.material,
            (ingredients.get(i.material) ?? 0) + quantity * i.quantity,
          );
        if (
          !f.inputs.every((i) => {
            const b = d.materials
              .find((m) => m.active && m._id === i.material)
              ?.bins.find((b) => b.site === r.site);
            return b && b.onHand - b.reserved >= quantity * i.quantity;
          })
        ) {
          row.note = 'Insufficient ingredients';
          continue;
        }
        row.note = 'Reserve mill batch';
        row.action = {
          kind: 'Manufacture',
          site: r.site,
          item: p._id,
          quantity,
          version: f.__v,
        };
      }
    }
  }
  for (const m of d.materials.filter((m) => m.active))
    for (const b of m.bins) {
      const site = b.site;
      if (!capacity.some((w) => w.site === site && w.active)) continue;
      const available = s.shortage === site ? 0 : b.onHand - b.reserved;
      const pending = d.purchases.filter(
        (p) => p.material === m._id && p.site === site,
      );
      const incoming = pending.reduce((n, p) => n + outstanding(p), 0);
      const use =
        (d.usage
          .filter((x) => x.site === site && x.material === m._id)
          .reduce((n, x) => n + Math.abs(x.quantity), 0) *
          factor) /
        14;
      const offers = d.suppliers
        .flatMap((v) =>
          v.offers
            .filter((o) => o.material === m._id && o.available >= o.minimum)
            .map((o) => ({ supplier: v, offer: o })),
        )
        .sort(
          (a, b) =>
            a.offer.price - b.offer.price || a.offer.lead - b.offer.lead,
        );
      const lead = (offers[0]?.offer.lead ?? 0) + s.delay;
      const planned = site === 'Bengaluru' ? (ingredients.get(m._id) ?? 0) : 0;
      // Near-term planned batches and the run rate can describe the same demand.
      const required = (days: number) =>
        m.minimum + Math.max(planned, Math.ceil(use * days));
      const target = required(lead);
      const need = target - available - incoming;
      const late = pending.some(
        (p) =>
          +p.due + s.delay * DAY >
          +d.now +
            (Math.max(0, available - m.minimum) / Math.max(0.001, use)) * DAY,
      );
      const row: Row = {
        site,
        name: m.name,
        unit: m.unit,
        available,
        reserved: b.reserved,
        incoming,
        transit: null,
        safety: m.minimum,
        health:
          need > 0
            ? 'Shortage'
            : late
              ? 'Supply risk'
              : target && available > 3 * target
                ? 'Overstock'
                : 'Healthy',
        note:
          'Target ' + target + (planned ? ' including planned batches' : ''),
      };
      rows.push(row);
      if (need <= 0) continue;
      if (
        pending.length ||
        d.drafts.some((p) => p.site === site && p.material === m._id)
      ) {
        row.note = 'Review existing PO';
        continue;
      }
      const match = offers.find(
        ({ offer: o }) =>
          o.available >=
          Math.max(o.minimum, required(o.lead + s.delay) - available),
      );
      if (!match) {
        row.note = 'No qualified offer';
        continue;
      }
      const { supplier, offer } = match;
      const quantity = Math.max(
        offer.minimum,
        required(offer.lead + s.delay) - available,
      );
      if (quantity * (materialKg[m.unit] ?? 1) > room(site)) {
        row.note = 'Insufficient storage';
        continue;
      }
      row.note =
        supplier.name +
        ' · ' +
        (offer.lead + s.delay) +
        ' days · ₹' +
        (offer.price / 100).toFixed(2) +
        '/unit';
      row.action = {
        kind: 'Procure',
        site,
        item: m._id,
        quantity,
        version: m.__v,
        supplier: supplier._id,
        price: offer.price,
        lead: offer.lead + s.delay,
      };
    }
  const alerts = d.purchases
    .map((p) => {
      const prediction = risk(
        p,
        d.closed.filter((o) => o.supplier === p.supplier),
        d.now,
        false,
      );
      return {
        id: p._id,
        ...prediction,
        late: +p.due < +d.now,
        delayed: s.delay > 0,
      };
    })
    .filter((p) => p.late || p.percent >= 50 || p.delayed);
  return {
    capacity,
    rows: rows.map(({ action, ...r }) => ({
      ...r,
      plan: action
        ? {
            ...action,
            key: fingerprint([
              action,
              indiaDay(+d.now),
              r.available,
              r.incoming,
            ]),
          }
        : null,
    })),
    alerts,
    batches: d.batches.length,
    open: d.purchases.length,
  };
}
