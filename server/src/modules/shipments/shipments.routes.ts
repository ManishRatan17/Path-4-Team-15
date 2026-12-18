import { checkSpace } from '../tower/capacity.js';
import { readClock, changeClock } from './simulation.js';
import { advanceDue } from './gps.worker.js';
import { env } from '../../config/env.js';
import { notifyTrip } from './trip.service.js';
import { fleet } from './fleet.service.js';
import { checkpointRoad } from './gps.route.js';
import { atomic } from '../../config/db.js';
import { Router, type RequestHandler } from 'express';
import { authorize } from '../auth/auth.service.js';
import { User } from '../auth/auth.model.js';

import { advance, list, register } from './shipments.service.js';
import { routes } from './shipments.schema.js';
import { getSocketServer } from '../../config/socket.js';
const router = Router();
router.use(authorize());
router.get('/', async (_, res, next) => {
  try {
    res.json(await list(res.locals.user));
  } catch (e) {
    next(e);
  }
});
router.get('/routes/:destination', async (req, res, next) => {
  const city = req.params.destination;
  if (city !== 'Mumbai' && city !== 'Sriperumbudur')
    return void res.sendStatus(404);
  try {
    res.json(await checkpointRoad(routes[city]));
  } catch (error) {
    next(error);
  }
});
router.get('/simulation', authorize('admin'), async (_, res, next) => {
  try {
    res.json(await readClock());
  } catch (error) {
    next(error);
  }
});
router.patch('/simulation', authorize('admin'), async (req, res, next) => {
  try {
    const settings = await changeClock(req.body);
    getSocketServer().to('admin').emit('simulation:changed', settings);
    res.json(settings);
    void advanceDue().catch(() =>
      console.error('Simulation update pending next tick'),
    );
  } catch (error) {
    next(error);
  }
});
router.get('/fleet', authorize('admin'), async (_, res, next) => {
  try {
    res.json(await fleet(res.locals.user));
  } catch (error) {
    next(error);
  }
});
router.get('/options', authorize('admin'), async (_, res, next) => {
  try {
    res.json({
      routes,
      limits: {
        km: env.MAX_DETOUR_KM,
        minutes: env.MAX_DETOUR_MINUTES,
        capacity: env.VEHICLE_CAPACITY_REAMS,
      },
      people: await User.find(
        {
          role: { $ne: 'admin' },
          disabled: { $ne: true },
          'driver.available': { $ne: false },
        },
        'name role driver.capacityReams',
      ),
    });
  } catch (e) {
    next(e);
  }
});
const save: RequestHandler = async (req, res, next) => {
  try {
    const item = await atomic(async () => {
      const item =
        req.method === 'POST'
          ? await register(req.body, res.locals.user)
          : await advance(
              res.locals.user,
              req.params.id,
              req.method === 'DELETE' ? { action: 'cancel' } : req.body,
            );
      if (req.body?.action === 'receive') await checkSpace();
      return item;
    });
    void notifyTrip(item.tripId).catch(() =>
      console.error('Trip refresh failed'),
    );
    const rooms = ['admin'];
    if (item.customer) rooms.push(item.customer);
    if ('cod' in item) getSocketServer().to(rooms).emit('orders:changed');
    if (item.sku || 'cod' in item) {
      getSocketServer().to('admin').emit('inventory:changed');
      getSocketServer().to('catalog').emit('catalog:changed');
    }
    if (item.driver) rooms.push(item.driver);
    getSocketServer().to(rooms).emit('shipments:changed');
    res.status(req.method === 'POST' ? 201 : 200).json(item);
  } catch (e) {
    next(e);
  }
};
router.post('/', authorize('admin'), save);
router.patch('/:id', save);
router.delete('/:id', authorize('admin'), save);
router.get('/:id', async (req, res, next) => {
  try {
    const item = (await list(res.locals.user)).find(
      (s) => s._id === req.params.id,
    );
    if (!item) return void res.sendStatus(404);
    res.json(item);
  } catch (e) {
    next(e);
  }
});
export default router;
