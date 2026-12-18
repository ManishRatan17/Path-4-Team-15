import { withRoutes } from '../shipments/gps.route.js';
import { Router } from 'express';
import { z } from 'zod';
import { atomic } from '../../config/db.js';
import { getSocketServer } from '../../config/socket.js';
import { Failure } from '../../common/failure.js';
import { authorize } from '../auth/auth.service.js';
import { fleet } from '../shipments/fleet.service.js';
import { sites } from '../inventory/inventory.schema.js';
import { Warehouse } from '../inventory/warehouse.model.js';
import { modify } from '../inventory/inventory.service.js';
import { Order } from '../orders/orders.model.js';
import { notify } from '../orders/orders.routes.js';
import { execute } from '../procurement/commands.js';
import { primary } from '../procurement/store.js';
import { DAY } from '../inventory/inventory.forecast.js';
import { Decision, log } from './audit.js';
import { data, health, scenario } from './health.js';
import { assign, drivers, options, rank, settings } from './planner.js';
import { checkSpace, defaultLimit } from './capacity.js';

const router = Router();
router.use(authorize('admin'));
const base = scenario.parse({});
router.get('/', async (_, res, next) => {
  try {
    const state = health(await data(), base);
    const active = await fleet(res.locals.user);
    const now = Date.now();
    const history = await Decision.find()
      .sort({ createdAt: -1 })
      .limit(30)
      .lean();
    const orders = await Order.find({
      state: 'Pending',
      dropoff: { $exists: true },
    })
      .select('company origin destination')
      .lean();
    const rejected = await Decision.distinct('key', {
      outcome: 'Rejected',
      key: { $in: state.rows.map((r) => r.plan?.key).filter(Boolean) },
    });
    res.json({
      ...state,
      history,
      orders,
      rejected,
      drivers: await drivers(),
      active: active.length,
      fleetAlerts: active
        .filter(
          (t) =>
            t.waiting ||
            +t.eta < now ||
            (t.source === 'simulated' &&
              (!t.gps?.at || now - +t.gps.at > t.staleAfterMs)),
        )
        .map((t) => ({
          id: t._id,
          message: t.waiting || (+t.eta < now ? 'ETA elapsed' : 'Stale GPS'),
        })),
    });
  } catch (e) {
    next(e);
  }
});
router.post('/preview', async (req, res, next) => {
  try {
    const { changes, input } = z
      .object({ changes: scenario, input: settings.optional() })
      .strict()
      .parse(req.body);
    const stock = await data();
    const routes = input ? await withRoutes(() => options(input)) : null;
    const result = (s: typeof base) => ({
      ...health(stock, s),
      routing: routes ? rank(routes, s) : null,
    });
    res.json({ baseline: result(base), scenario: result(changes) });
  } catch (e) {
    next(e);
  }
});
const common = {
  id: z.string().uuid(),
  reason: z.string().trim().min(2).max(300),
};
const decision = z.discriminatedUnion('action', [
  z
    .object({
      ...common,
      action: z.literal('capacity'),
      site: z.enum(sites),
      limit: z.number().int().positive().max(1e10),
      revision: z.number().int().nonnegative(),
    })
    .strict(),
  z
    .object({
      ...common,
      action: z.enum(['approve', 'reject']),
      key: z.string().regex(/^[a-f0-9]{64}$/),
      input: settings.optional(),
    })
    .strict(),
]);
router.post('/decision', async (req, res, next) => {
  try {
    const a = decision.parse(req.body);
    const user = res.locals.user;
    const actor = user.id;
    const result = await withRoutes(() =>
      atomic(async () => {
        if (await Decision.exists({ _id: a.id }))
          throw new Failure(409, 'Decision already recorded.');
        if (a.action === 'capacity') {
          const w = await Warehouse.findById(a.site);
          if (!w || w.capacityRevision !== a.revision)
            throw new Failure(409, 'Capacity changed. Refresh the tower.');
          const prior = w.capacityKg ?? defaultLimit(a.site);
          w.capacityKg = a.limit;
          await w.save();
          await checkSpace();
          await log(
            actor,
            'Capacity',
            a.site + ' · ' + a.limit + ' kg',
            a.reason,
            { prior, ...a },
            undefined,
            a.id,
          );
          return;
        }
        const reject = a.action === 'reject';
        if (await Decision.exists({ key: a.key }))
          throw new Failure(409, 'Recommendation already handled.');
        if (a.input) {
          const comparison = rank(await options(a.input), base);
          const plan = comparison.best;
          if (!plan || plan.key !== a.key)
            throw new Failure(409, 'Route changed. Run a new comparison.');
          const accepted = reject
            ? undefined
            : await assign(user, a.input, plan);
          await log(
            actor,
            plan.shared.length ? 'Consolidation' : 'Allocation',
            accepted?.shipment?._id ?? 'Rejected',
            a.reason,
            {
              input: a.input,
              plan,
              original: comparison.original,
              report: comparison.report,
            },
            a.key,
            a.id,
          );
          return accepted;
        }
        const p = health(await data(), base).rows.find(
          (r) => r.plan?.key === a.key,
        )?.plan;
        if (!p)
          throw new Failure(
            409,
            'Stock or recommendation changed. Refresh the tower.',
          );
        let outcome = 'Rejected';
        if (!reject) {
          if (p.kind === 'Transfer') {
            const t = await modify(
              {
                action: 'approve',
                site: p.site,
                sku: p.item,
                quantity: p.quantity,
                version: p.version,
                day: p.day,
              },
              actor,
            );
            outcome = t!._id;
          } else if (p.kind === 'Manufacture') {
            outcome = await execute(
              {
                action: 'reserve',
                sku: p.item,
                quantity: p.quantity,
                version: p.version,
              },
              actor,
              primary,
            );
          } else {
            const id = await execute(
              {
                action: 'draft',
                site: p.site,
                quantity: p.quantity,
                material: p.item,
                supplier: p.supplier!,
                price: p.price!,
                due: new Date(Date.now() + p.lead! * DAY).toISOString(),
              },
              actor,
              primary,
            );
            outcome = await execute(
              { action: 'approve', id, version: 0 },
              actor,
              primary,
            );
          }
          await checkSpace();
        }
        await log(actor, p.kind, outcome, a.reason, p, a.key, a.id);
      }),
    ).catch(async (e) => {
      if (e instanceof Failure && !(await Decision.exists({ _id: a.id }))) {
        await log(
          actor,
          a.action,
          'Failed',
          a.reason,
          { message: e.message, request: a },
          undefined,
          a.id,
        );
      }
      throw e;
    });
    if (result) notify(result);
    const io = getSocketServer();
    for (const event of [
      'inventory:changed',
      'procurement:changed',
      'shipments:changed',
    ])
      io.to('admin').emit(event);
    io.to('catalog').emit('catalog:changed');
    res.json({ ok: true });
  } catch (e) {
    next(e);
  }
});
export default router;
