import { log } from '../tower/audit.js';
import { notifyTrip } from '../shipments/trip.service.js';
import { decode } from '@googlemaps/polyline-codec';
import { atomic } from '../../config/db.js';
import { Router } from 'express';
import { z } from 'zod';
import { authorize } from '../auth/auth.service.js';
import { getSocketServer } from '../../config/socket.js';
import { Order, type Purchase } from './orders.model.js';
import { catalog, decide, place, cancel } from './orders.service.js';
import { stock } from '../inventory/inventory.service.js';
const router = Router();
router.use(authorize());
export function notify(order: Purchase) {
  void notifyTrip(order.shipment?.tripId).catch(() =>
    console.error('Trip refresh failed'),
  );
  const io = getSocketServer();
  const rooms = ['admin', order.customer];
  io.to(rooms).emit('orders:changed');
  io.to(order.customer).emit('cart:changed');
  io.to('admin').emit('inventory:changed');
  io.to('catalog').emit('catalog:changed');
  if (order.shipment?.driver)
    io.to([...rooms, order.shipment.driver]).emit('shipments:changed');
}
router.get('/catalog', authorize('customer'), async (req, res, next) => {
  try {
    res.json(await catalog(z.string().optional().parse(req.query.pin)));
  } catch (e) {
    next(e);
  }
});
router.patch('/catalog/:sku', authorize('admin'), async (req, res, next) => {
  try {
    const { price } = z
      .object({ price: z.number().int().positive().max(100000) })
      .strict()
      .parse(req.body);
    const product = await stock(req.params.sku);
    product.price = price;
    await product.save();
    getSocketServer().to('catalog').emit('catalog:changed');
    getSocketServer().to('admin').emit('inventory:changed');
    res.json({ price });
  } catch (e) {
    next(e);
  }
});
router.get('/', async (_, res, next) => {
  const user = res.locals.user;
  if (user.role === 'delivery') return void res.sendStatus(403);
  try {
    res.json(
      await Order.find({
        state: {
          $in: ['Pending', 'Rejected', 'Cancelled', 'Accepted', 'Dispatching'],
        },
        ...(user.role === 'admin' ? {} : { customer: user.id }),
      })
        .select('-operator')
        .sort({ createdAt: -1 }),
    );
  } catch (e) {
    next(e);
  }
});
router.post('/', authorize('customer'), async (req, res, next) => {
  try {
    const order = await atomic(() => place(res.locals.user, req.body));
    notify(order);
    res.status(201).json({ id: order._id });
  } catch (e) {
    next(e);
  }
});
router.patch('/:id', authorize('admin'), async (req, res, next) => {
  try {
    const order = await atomic(async () => {
      const order = await decide(res.locals.user, req.params.id, req.body);
      await log(
        res.locals.user.id,
        order.shipment?.tripId ? 'Consolidation' : 'Order decision',
        order.shipment?._id ?? 'Rejected',
        order.shipment?.history.at(-1)?.label ?? 'Rejected from Orders',
        { order: order._id, ...req.body },
      );
      return order;
    });
    notify(order);
    res.json({ id: order._id });
  } catch (e) {
    next(e);
  }
});
router.get('/:id/route', async (req, res, next) => {
  try {
    const user = res.locals.user;
    const scope =
      user.role === 'admin'
        ? {}
        : user.role === 'customer'
          ? { customer: user.id }
          : { 'shipment.driver': user.id };
    const order = await Order.findOne({
      _id: req.params.id,
      ...scope,
      routeState: 'ready',
      state: { $in: ['Accepted', 'Pending'] },
    }).select('+road');
    if (!order?.road) return void res.sendStatus(404);
    res.json({
      points: decode(order.road, 6),
      metres: order.roadMetres,
    });
  } catch (e) {
    next(e);
  }
});
router.get('/:id', async (req, res, next) => {
  try {
    const user = res.locals.user;
    if (user.role === 'delivery') return void res.sendStatus(403);
    const order = await Order.findOne({
      _id: req.params.id,
      state: { $nin: ['Reserving', 'Failed'] },
      ...(user.role === 'customer' ? { customer: user.id } : {}),
    }).select('-operator');
    if (!order) return void res.sendStatus(404);
    res.json(order);
  } catch (e) {
    next(e);
  }
});
router.delete('/:id', async (req, res, next) => {
  try {
    const order = await atomic(() => cancel(res.locals.user, req.params.id));
    notify(order);
    res.json({ id: order._id, state: order.state });
  } catch (e) {
    next(e);
  }
});
export default router;
