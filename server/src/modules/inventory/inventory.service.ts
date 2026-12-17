import { randomUUID } from 'node:crypto';
import { Failure } from '../../common/failure.js';
import { routes } from '../shipments/shipments.schema.js';
import { Product, type Stock, type Load } from './inventory.model.js';
import { sites, type Site, operation } from './inventory.schema.js';
import { DAY, indiaDay, forecast } from './inventory.forecast.js';

export function snapshot(product: Stock, now = Date.now()) {
  const day = indiaDay(now);
  const rows = sites.map((site) => {
    const moves = product.movements.filter((m) => m.site === site);
    const first = moves[0];
    const start = first ? indiaDay(first.at.getTime()) : '';
    const demand = Array.from({ length: 14 }, (_, i) =>
      indiaDay(now - (13 - i) * DAY),
    )
      .filter((d) => start && d >= start)
      .map((date) => ({ date, quantity: 0 }));
    let onHand = 0,
      reserved = 0;
    for (const move of moves) {
      const q = move.quantity;
      switch (move.kind) {
        case 'customerDispatch':
        case 'sale': {
          if (move.kind === 'customerDispatch') reserved -= q;
          const bin = demand.find(
            (d) => d.date === indiaDay(move.at.getTime()),
          );
          if (bin) bin.quantity += q;
          onHand -= q;
          break;
        }
        case 'reserve':
          reserved += q;
          break;
        case 'dispatch':
          reserved -= q;
          onHand -= q;
          break;
        default:
          onHand += q;
      }
    }
    const available = onHand - reserved;
    const pending = product.shipments.find(
      (s) => s.transfer && !s.receivedAt && s.stops.at(-1) === site,
    );
    const incoming = pending?.quantity ?? 0;
    const transit =
      pending && ['In transit', 'Arrived', 'Delivered'].includes(pending.status)
        ? incoming
        : 0;
    const lead = site === 'Bengaluru' ? 5 : site === 'Mumbai' ? 3 : 2;
    const prediction = forecast(
      demand.map((d) => d.quantity),
      available,
      incoming,
      lead,
      now,
    );
    return {
      site,
      sku: product._id,
      size: product.size,
      gsm: product.gsm,
      version: product.__v,
      simulated: product.simulated,
      day,
      onHand,
      reserved,
      available,
      incoming,
      transit,
      pending: pending
        ? { id: pending._id, status: pending.status, eta: pending.eta }
        : null,
      demand,
      ...prediction,
      movements: moves.slice().reverse(),
    };
  });
  const mill = rows[0];
  return rows.map((row) => {
    const surplus = Math.max(0, mill.available - mill.reorder);
    const quantity =
      row.site !== 'Bengaluru' && !row.pending
        ? Math.min(row.needed, surplus)
        : 0;
    return { ...row, quantity, source: quantity ? 'Bengaluru' : null, surplus };
  });
}
export async function stock(sku: string) {
  const product = await Product.findById(sku);
  if (!product) throw new Failure(404, 'Unknown paper product.');
  return product;
}
export async function reserve(
  product: Stock,
  destination: keyof typeof routes,
  quantity: number,
  eta: Date,
  actor: string,
  customer?: string,
  requestId?: string,
) {
  if (requestId && product.movements.some((m) => m.requestId === requestId))
    throw new Failure(409, 'Reservation already recorded.');
  if (snapshot(product)[0].available < quantity)
    throw new Failure(409, 'Insufficient available stock at Bengaluru.');
  const id = 'DM-' + randomUUID().toUpperCase();
  product.shipments.push({
    _id: id,
    customer,
    sku: product._id,
    transfer: !customer,
    quantity,
    eta,
    stops: routes[destination],
    history: [{ label: 'Reserved at Bengaluru mill' }],
  });
  product.movements.push({
    site: 'Bengaluru',
    kind: 'reserve',
    quantity,
    actor,
    reference: id,
    requestId,
  });
  await product.save();
  return product.shipments.id(id)!;
}
export async function modify(body: unknown, actor: string) {
  const input = operation.parse(body);
  if (input.action === 'create') {
    const result = await Product.updateOne(
      { _id: input.size + '-' + input.gsm },
      {
        $setOnInsert: {
          size: input.size,
          gsm: input.gsm,
          shipments: [],
          __v: 0,
          movements: sites.map((site) => ({
            site,
            kind: 'opening',
            quantity: 0,
            actor,
          })),
        },
      },
      { upsert: true },
    );
    if (!result.upsertedCount)
      throw new Failure(409, 'Product already exists.');
    return;
  }
  const product = await stock(input.sku);
  const row = snapshot(product).find((r) => r.site === input.site)!;
  if (input.version !== row.version)
    throw new Failure(409, 'Stock changed. Review the updated forecast.');
  if (input.action === 'approve') {
    if (
      input.site === 'Bengaluru' ||
      input.day !== row.day ||
      input.quantity !== row.quantity
    )
      throw new Failure(409, 'Recommendation no longer available.');
    return reserve(
      product,
      input.site,
      input.quantity,
      new Date(Date.now() + row.lead * DAY),
      actor,
    );
  }
  if (product.movements.some((m) => m.reference === input.requestId))
    throw new Failure(409, 'Already recorded.');
  if (input.action === 'sale' && input.quantity > row.available)
    throw new Failure(409, 'Insufficient available stock.');
  product.movements.push({
    site: input.site,
    actor,
    kind: input.action,
    quantity: input.quantity,
    reference: input.requestId,
  });
  await product.save();
}
export function recordShipment(
  product: Stock,
  item: Load,
  actor: string,
  action: string,
) {
  const common = { quantity: item.quantity!, reference: item._id, actor };
  if (action === 'dispatch') {
    product.movements.push({
      ...common,
      site: 'Bengaluru',
      kind: item.transfer ? 'dispatch' : 'customerDispatch',
    });
  }
  if (action === 'receive') {
    const site = item.stops.at(-1) as Site;
    product.movements.push({ ...common, site, kind: 'receipt' });
  }
}
