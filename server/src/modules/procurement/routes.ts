import { Router } from 'express';
import { z } from 'zod';
import { authorize } from '../auth/auth.service.js';
import { getSocketServer } from '../../config/socket.js';
import { totals, demoName } from './models.js';
import { storeFor } from './store.js';
import { env } from '../../config/env.js';
import { score, risk, modelInfo } from './analytics.js';
import { run } from './commands.js';
import { snapshot } from '../inventory/inventory.service.js';
const router = Router();
router.use(authorize('admin'));
const query = z
  .object({
    source: z.enum(['auto', 'synthetic', 'operational']).default('operational'),
    page: z.coerce.number().int().min(1).max(1000000).default(1),
    search: z.string().trim().max(100).default(''),
    status: z
      .enum([
        'All',
        'Draft',
        'Approved',
        'Partial',
        'Inspection',
        'Closed',
        'Cancelled',
        'Pending inspection',
        'Outstanding',
        'Open',
      ])
      .default('All'),
    material: z.string().max(80).optional(),
    quantity: z.coerce.number().int().min(1).max(10000000).default(1),
    ledger: z.coerce.number().int().min(1).max(1000000).default(1),
  })
  .strict();
router.get('/', async (req, res, next) => {
  try {
    const q = query.parse(req.query);
    const {
      Supplier,
      Material,
      PO,
      Formula,
      Batch,
      Movement,
      Product,
      Warehouse,
      connection,
    } = await storeFor(q.source);
    const synthetic = connection.name === demoName;
    const suppliers = await Supplier.find({ deletedAt: null })
      .sort({ name: 1 })
      .lean();
    const materials = await Material.find({ deletedAt: null })
      .sort({ name: 1 })
      .lean();
    const orders = await PO.find().sort({ createdAt: -1, _id: 1 }).lean();
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) =>
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5 + i, 1))
        .toISOString()
        .slice(0, 7),
    );
    const closed = orders.filter((o) => o.status === 'Closed');
    const benchmarks = new Map(materials.map((m) => [m._id, m.price]));
    const profiles = suppliers
      .map((s) => {
        const rows = closed.filter((p) => p.supplier === s._id);
        return {
          ...s,
          score: score(rows, benchmarks),
          trend: months.map(
            (month) =>
              score(
                rows.filter((p) => p.closedAt?.toISOString().startsWith(month)),
                benchmarks,
              )?.total ?? null,
          ),
        };
      })
      .sort((a, b) => (b.score?.total ?? -1) - (a.score?.total ?? -1));
    const chosen =
      materials.find((m) => m._id === q.material && m.active) ??
      materials.find((m) => m.active);
    const qualified = profiles
      .flatMap((s) => {
        const offer = s.offers.find((o) => o.material === chosen?._id);
        if (
          !chosen ||
          !s.active ||
          !offer ||
          offer.available < Math.max(q.quantity, offer.minimum)
        )
          return [];
        const quantity = Math.max(q.quantity, offer.minimum);
        const reliability = s.score?.total ?? 50;
        const rank = Math.round(
          0.45 * reliability +
            30 * Math.min(1, chosen.price / offer.price) +
            15 * Math.min(1, 7 / offer.lead) +
            10 * Math.min(1, offer.available / (quantity * 2)),
        );
        return [
          {
            ...offer,
            quantity,
            rank,
            supplier: s._id,
            name: s.name,
            reliability: s.score?.total ?? null,
          },
        ];
      })
      .sort((a, b) => b.rank - a.rank || a.price - b.price);
    const labels = new Map(
      [...materials, ...suppliers].map((x) => [x._id, x.name]),
    );
    const full = orders.map((o) => ({
      ...o,
      ...totals(o),
      supplierName: labels.get(o.supplier),
      materialName: labels.get(o.material),
    }));
    const open = full.filter((o) => ['Approved', 'Partial'].includes(o.status));
    const prediction = (o: (typeof full)[number]) =>
      risk(
        o,
        closed.filter((p) => p.supplier === o.supplier),
        now,
        synthetic,
      );
    const alerts = open
      .map((o) => ({
        id: o._id,
        name: o.supplierName,
        due: o.due,
        overdue: o.due < now,
        ...prediction(o),
      }))
      .filter((a) => a.overdue || a.percent >= 50)
      .sort(
        (a, b) =>
          Number(b.overdue) - Number(a.overdue) || b.percent - a.percent,
      );
    const filtered = full.filter(
      (o) =>
        (q.status === 'All' ||
          o.status === q.status ||
          (q.status === 'Pending inspection' && o.inspected < o.received) ||
          (q.status === 'Outstanding' && o.outstanding > 0) ||
          (q.status === 'Open' && open.includes(o))) &&
        [o._id, o.supplierName, o.materialName, o.site]
          .join(' ')
          .toLowerCase()
          .includes(q.search.toLowerCase()),
    );
    const sites = await Warehouse.find({ active: true }).lean();
    const products = (await Product.find({ archived: { $ne: true } })).map(
      (p) => {
        const row = snapshot(p, +now, sites)[0];
        return {
          sku: p._id,
          available: row.available,
          needed: row.needed,
          risk: row.risk,
        };
      },
    );
    const movements = await Movement.find()
      .sort({ at: -1, _id: 1 })
      .skip((q.ledger - 1) * 20)
      .limit(20);
    res.json({
      synthetic,
      hasSynthetic: !!env.PROCUREMENT_SYNTHETIC_URI,
      model: modelInfo(synthetic),
      months,
      suppliers: profiles,
      materials,
      sites: sites.map((s) => s._id),
      products,
      qualified,
      selected: chosen?._id,
      formulas: await Formula.find(),
      batches: await Batch.find().sort({ createdAt: -1 }),
      movements,
      holds: await Movement.find({ kind: 'Hold', releasedAt: null }),
      movementCount: await Movement.countDocuments(),
      count: filtered.length,
      orders: filtered.slice((q.page - 1) * 15, q.page * 15).map((o) => ({
        ...o,
        risk: ['Approved', 'Partial', 'Draft'].includes(o.status)
          ? prediction(o)
          : null,
      })),
      summary: {
        count: orders.length,
        drafts: full.filter((o) => o.status === 'Draft').length,
        open: open.length,
        inspections: full.reduce(
          (n, o) => n + o.receipts.filter((r) => !r.inspection).length,
          0,
        ),
        outstanding: full.reduce((n, o) => n + o.outstanding, 0),
        alerts,
        trend: months.map(
          (month) =>
            score(
              closed.filter((o) => o.closedAt?.toISOString().startsWith(month)),
              benchmarks,
            )?.total ?? null,
        ),
      },
    });
  } catch (e) {
    next(e);
  }
});
router.post('/', async (req, res, next) => {
  try {
    const source = z
      .enum(['synthetic', 'operational'])
      .default('operational')
      .parse(req.query.source);
    const db = await storeFor(source);
    const id = await run(req.body, res.locals.user.id, db);
    const io = getSocketServer();
    io.to('admin').emit('procurement:changed');
    if (source === 'operational' && req.body.command.action === 'complete') {
      io.to('admin').emit('inventory:changed');
      io.to('catalog').emit('catalog:changed');
    }
    res.json({ id });
  } catch (e) {
    next(e);
  }
});
export default router;
