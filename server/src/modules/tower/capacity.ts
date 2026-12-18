import { Failure } from '../../common/failure.js';
import { primary, type Store } from '../procurement/store.js';
import { totals } from '../procurement/models.js';
import type { Site } from '../inventory/inventory.schema.js';
export const defaultLimit = (site: string) =>
  site === 'Bengaluru' ? 3000000 : 1000000;
export const materialKg: Record<string, number> = {
  kg: 1,
  g: 0.001,
  L: 1,
  mL: 0.001,
  tonne: 1000,
  piece: 1,
};
export function reamKg(size: string, gsm: number) {
  return (size === 'A3' ? 0.125 : size === 'A5' ? 0.03125 : 0.0625) * gsm * 0.5;
}
export async function loadStock(db = primary) {
  const sites = await db.Warehouse.find();
  const products = await db.Product.find();
  const materials = await db.Material.find();
  const batches = await db.Batch.find({ status: 'Reserved' });
  const purchases = await db.PO.find({
    status: { $in: ['Approved', 'Partial', 'Inspection'] },
  });
  return { sites, products, materials, batches, purchases };
}
export type StockData = Awaited<ReturnType<typeof loadStock>>;
export function outstanding(p: StockData['purchases'][number]) {
  const t = totals(p);
  return p.quantity - t.inspected;
}
export function capacities({
  sites,
  products,
  materials,
  batches,
  purchases,
}: StockData) {
  return sites.map((w) => {
    const site = w._id as Site;
    let occupied = 0,
      reserved = 0,
      incoming = 0;
    for (const m of materials) {
      const bin = m.bins.find((b) => b.site === site);
      const kg = materialKg[m.unit] ?? 1;
      occupied += (bin?.onHand ?? 0) * kg;
      reserved += (bin?.reserved ?? 0) * kg;
      for (const p of purchases)
        if (p.site === site && p.material === m._id)
          incoming += outstanding(p) * kg;
    }
    for (const p of products) {
      const kg = reamKg(p.size, p.gsm);
      const bin = p.inventory.find((b) => b.site === site);
      occupied += (bin?.onHand ?? 0) * kg;
      reserved += (bin?.reserved ?? 0) * kg;
      for (const t of p.shipments)
        if (
          t.transfer &&
          !t.receivedAt &&
          t.status !== 'Cancelled' &&
          t.stops.at(-1) === site
        )
          incoming += (t.quantity ?? 0) * kg;
      for (const b of batches)
        if (b.site === site && b.sku === p._id) incoming += b.quantity * kg;
    }
    const limit = w.capacityKg ?? defaultLimit(site);
    return {
      site,
      limit,
      occupied,
      reserved,
      incoming,
      free: limit - occupied - incoming,
      percent: (100 * (occupied + incoming)) / limit,
      revision: w.capacityRevision,
      active: w.active,
    };
  });
}
// All capacity-increasing paths share a write fence, even across unrelated SKUs.
// Outgoing holds are already included in physical occupancy.
export async function checkSpace(db: Store = primary) {
  await db.Warehouse.updateMany(
    {},
    { $inc: { capacityRevision: 1 } },
    { timestamps: false },
  );
  for (const w of capacities(await loadStock(db)))
    if (w.free < -1e-6)
      throw new Failure(
        409,
        w.site +
          ' capacity exceeded by ' +
          Math.ceil(-w.free) +
          ' kg equivalent. Reduce quantity or increase capacity.',
      );
}
export async function guarded<T>(work: () => Promise<T>) {
  const result = await work();
  await checkSpace();
  return result;
}
