import { Router } from 'express';
import { authorize } from '../auth/auth.service.js';
import { getSocketServer } from '../../config/socket.js';
import { Product } from './inventory.model.js';
import { snapshot, modify } from './inventory.service.js';
const router = Router();
router.use(authorize('admin'));
router.get('/', async (_, res, next) => {
  try {
    const now = Date.now();
    res.json(
      (await Product.find()).flatMap((product) => snapshot(product, now)),
    );
  } catch (e) {
    next(e);
  }
});
router.post('/', async (req, res, next) => {
  try {
    const shipment = await modify(
      req.body,
      res.locals.user.name + ' · ' + res.locals.user.id,
    );
    const admins = getSocketServer().to('admin');
    admins.emit('inventory:changed');
    if (shipment) admins.emit('shipments:changed');
    res.json({ shipment });
  } catch (e) {
    next(e);
  }
});
export default router;
