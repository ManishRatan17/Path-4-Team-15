import { guarded } from './tower/capacity.js';
import { Batch, Material, PO } from './procurement/models.js';
import { Router, type Request, type RequestHandler } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { atomic } from '../config/db.js';
import { Failure } from '../common/failure.js';
import { getSocketServer } from '../config/socket.js';
import { authorize } from './auth/auth.service.js';
import { User } from './auth/auth.model.js';
import { Warehouse } from './inventory/warehouse.model.js';
import { sites } from './inventory/inventory.schema.js';
import { Product } from './inventory/inventory.model.js';
import { stock } from './inventory/inventory.service.js';
import { Cart } from './orders/cart.model.js';
import { Order } from './orders/orders.model.js';
import { Shipment } from './shipments/shipments.model.js';

const router = Router();
router.use(authorize('admin'));
function endpoint(
  run: (req: Request, actor: string) => Promise<unknown>,
): RequestHandler {
  return async (req, res, next) => {
    try {
      const write = req.method !== 'GET';
      const result = write
        ? await atomic(() => guarded(() => run(req, res.locals.user.id)))
        : await run(req, res.locals.user.id);
      if (!result) throw new Failure(404, 'Record not found.');
      if (write) {
        const io = getSocketServer();
        io.to('admin').emit('options:changed');
        io.to('admin').emit('inventory:changed');
        io.to('catalog').emit('catalog:changed');
        if (req.params.id && /^\/(users|drivers)\//.test(req.path))
          io.in(req.params.id).disconnectSockets(true);
      }
      res.json(result);
    } catch (e) {
      next(e);
    }
  };
}
const text = z.string().trim().min(2).max(100);
const person = z
  .object({
    name: text,
    email: z.string().trim().email().toLowerCase(),
    password: z
      .string()
      .min(10)
      .max(64)
      .refine((s) => Buffer.byteLength(s) <= 72),
    role: z.enum(['customer', 'delivery', 'admin']),
    driver: z
      .object({
        capacityReams: z.number().int().positive().max(1000000).optional(),
        phone: text.optional(),
        available: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
for (const path of ['/users', '/drivers']) {
  const drivers = path === '/drivers';
  const scope = drivers ? { role: 'delivery' } : {};
  router.get(
    path,
    endpoint(async () => User.find(scope)),
  );
  router.get(
    path + '/:id',
    endpoint(async (req) => User.findOne({ _id: req.params.id, ...scope })),
  );
  router.post(
    path,
    endpoint(async (req) => {
      const input = person.parse({ ...req.body, ...scope });
      if (input.driver && input.role !== 'delivery')
        throw new Failure(400, 'Invalid driver profile.');
      const user = await User.create({
        ...input,
        password: await bcrypt.hash(input.password, 12),
      });
      return User.findById(user._id);
    }),
  );
  const edit = endpoint(async (req, actor) => {
    const user = await User.findOne({ _id: req.params.id, ...scope });
    if (!user) return;
    const changes =
      req.method === 'DELETE'
        ? { disabled: true }
        : person
            .omit({ role: true })
            .partial()
            .extend({ disabled: z.boolean().optional() })
            .strict()
            .parse(req.body);
    if (changes.disabled) {
      if (actor === user.id)
        throw new Failure(409, 'Cannot deactivate yourself.');
      const field = user.role === 'delivery' ? 'driver' : 'customer';
      const active = {
        [field]: user.id,
        status: { $nin: ['Delivered', 'Cancelled'] },
      };
      if (
        (await Shipment.exists(active)) ||
        (await Product.exists({ shipments: { $elemMatch: active } })) ||
        (await Order.exists({
          [field === 'driver' ? 'shipment.driver' : 'customer']: user.id,
          state: { $in: ['Pending', 'Accepted'] },
          'shipment.status': { $nin: ['Delivered', 'Cancelled'] },
        }))
      )
        throw new Failure(409, 'Complete active orders and assignments first.');
    }
    if (changes.driver && user.role !== 'delivery')
      throw new Failure(400, 'Invalid driver profile.');
    if (changes.password)
      changes.password = await bcrypt.hash(changes.password, 12);
    user.set(changes);
    await user.save();
    return User.findById(user.id);
  });
  router.patch(path + '/:id', edit);
  router.delete(path + '/:id', edit);
}
const location = z
  .object({
    name: text,
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    lead: z.number().int().min(1).max(90),
  })
  .strict();
router.get(
  '/warehouses',
  endpoint(async () => Warehouse.find()),
);
router.get(
  '/warehouses/:id',
  endpoint(async (req) => Warehouse.findById(req.params.id)),
);
router.post(
  '/warehouses',
  endpoint(async (req) => {
    const data = location.extend({ _id: z.enum(sites) }).parse(req.body);
    const old = await Warehouse.findById(data._id);
    if (old?.active) throw new Failure(409, 'Warehouse already active.');
    if (!old) return Warehouse.create(data);
    old.set({ ...data, active: true });
    return old.save();
  }),
);
router.patch(
  '/warehouses/:id',
  endpoint(async (req) =>
    Warehouse.findByIdAndUpdate(
      req.params.id,
      { $set: location.partial().parse(req.body) },
      { new: true, runValidators: true },
    ),
  ),
);
router.delete(
  '/warehouses/:id',
  endpoint(async (req) => {
    const id = z.enum(sites).parse(req.params.id);
    if (
      id === 'Bengaluru' ||
      (await Material.exists({
        bins: { $elemMatch: { site: id, onHand: { $gt: 0 } } },
      })) ||
      (await PO.exists({
        site: id,
        status: { $in: ['Approved', 'Partial', 'Inspection'] },
      })) ||
      (await Product.exists({
        inventory: { $elemMatch: { site: id, onHand: { $gt: 0 } } },
      })) ||
      (await Product.exists({
        shipments: {
          $elemMatch: {
            transfer: true,
            stops: id,
            receivedAt: null,
            status: { $ne: 'Cancelled' },
          },
        },
      }))
    )
      throw new Failure(
        409,
        'Central, stocked or receiving warehouses must remain active.',
      );
    return Warehouse.findByIdAndUpdate(id, { active: false }, { new: true });
  }),
);
const price = z.number().int().positive().max(100000);
router.get(
  '/products',
  endpoint(async () => Product.find({}, '-movements -shipments')),
);
router.get(
  '/products/:id',
  endpoint(async (req) =>
    Product.findById(req.params.id, '-movements -shipments'),
  ),
);
router.post(
  '/products',
  endpoint(async (req, actor) => {
    const data = z
      .object({
        size: z.enum(['A3', 'A4', 'A5']),
        gsm: z.number().int().min(40).max(500),
        price,
      })
      .strict()
      .parse(req.body);
    return Product.create({
      ...data,
      _id: data.size + '-' + data.gsm,
      movements: sites.map((site) => ({
        site,
        kind: 'opening',
        quantity: 0,
        actor,
      })),
    });
  }),
);
router.patch(
  '/products/:id',
  endpoint(async (req) => {
    const product = await Product.findById(req.params.id);
    if (!product) return;
    product.set(
      z
        .object({
          price: price.optional(),
          archived: z.literal(false).optional(),
        })
        .strict()
        .parse(req.body),
    );
    return product.save();
  }),
);
router.delete(
  '/products/:id',
  endpoint(async (req) => {
    const product = await stock(req.params.id);
    if (
      (await Batch.exists({ sku: product._id, status: 'Reserved' })) ||
      product.inventory.some((r) => r.onHand) ||
      product.shipments.some(
        (s) => s.transfer && !s.receivedAt && s.status !== 'Cancelled',
      ) ||
      (await Cart.exists({ 'lines.sku': product._id }))
    )
      throw new Failure(409, 'Product still in use.');
    product.archived = true;
    return product.save();
  }),
);
router.get(
  '/movements/:sku',
  endpoint(async (req) => (await Product.findById(req.params.sku))?.movements),
);
router.get(
  '/inventory/:sku/:site',
  endpoint(async (req) =>
    (await stock(req.params.sku)).inventory.find(
      (i) => i.site === req.params.site,
    ),
  ),
);
const adjust = endpoint(async (req, actor) => {
  const site = z.enum(sites).parse(req.params.site);
  const input = z
    .object({
      onHand: z.number().int().nonnegative().max(10000000),
      requestId: z.string().uuid(),
      version: z.number().int().nonnegative(),
    })
    .strict()
    .parse({ ...req.body, ...(req.method === 'DELETE' ? { onHand: 0 } : {}) });
  if (!(await Warehouse.exists({ _id: site, active: true })))
    throw new Failure(409, 'Inactive warehouse.');
  const product = await stock(req.params.sku);
  const row = product.inventory.find((r) => r.site === site)!;
  if (
    product.__v !== input.version ||
    product.movements.some((m) => m.reference === input.requestId) ||
    row.reserved > input.onHand
  )
    throw new Failure(409, 'Duplicate, stale or below reserved stock.');
  const difference = input.onHand - row.onHand;
  if (!difference) throw new Failure(409, 'No change.');
  product.movements.push({
    site,
    actor,
    kind: difference > 0 ? 'supply' : 'adjustOut',
    quantity: Math.abs(difference),
    reference: input.requestId,
  });
  await product.save();
  return product.inventory.find((r) => r.site === site);
});
router.patch('/inventory/:sku/:site', adjust);
router.delete('/inventory/:sku/:site', adjust);
export default router;
