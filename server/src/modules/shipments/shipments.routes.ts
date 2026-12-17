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
router.get('/options', authorize('admin'), async (_, res, next) => {
  try {
    res.json({
      routes,
      people: await User.find({ role: { $ne: 'admin' } }, 'name role'),
    });
  } catch (e) {
    next(e);
  }
});
const save: RequestHandler = async (req, res, next) => {
  try {
    const item =
      req.method === 'POST'
        ? await register(req.body, res.locals.user)
        : await advance(res.locals.user, req.params.id, req.body);
    const rooms = ['admin'];
    if (item.customer) rooms.push(item.customer);
    if (item.sku) getSocketServer().to('admin').emit('inventory:changed');
    if (item.driver) rooms.push(item.driver);
    getSocketServer().to(rooms).emit('shipments:changed');
    res.status(req.method === 'POST' ? 201 : 200).json(item);
  } catch (e) {
    next(e);
  }
};
router.post('/', authorize('admin'), save);
router.patch('/:id', save);
export default router;
