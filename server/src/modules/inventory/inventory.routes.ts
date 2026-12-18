import { log } from '../tower/audit.js';
import { guarded } from '../tower/capacity.js';
import { atomic } from '../../config/db.js';
import { warehouses } from './warehouse.model.js';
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
    const directory = await warehouses();
    res.json(
      (await Product.find({ archived: { $ne: true } }))
        .flatMap((product) => snapshot(product, now, directory))
        .filter((r) => directory.some((w) => w._id === r.site)),
    );
  } catch (e) {
    next(e);
  }
});
router.post('/', async (req, res, next) => {
  try {
    const shipment = await atomic(() =>
      guarded(async () => {
        const shipment = await modify(
          req.body,
          res.locals.user.name + ' · ' + res.locals.user.id,
        );
        if (shipment)
          await log(
            res.locals.user.id,
            'Transfer',
            shipment._id,
            'Approved inventory forecast',
            req.body,
          );
        return shipment;
      }),
    );
    const admins = getSocketServer().to('admin');
    admins.emit('inventory:changed');
    getSocketServer().to('catalog').emit('catalog:changed');
    if (shipment) admins.emit('shipments:changed');
    res.json({ shipment });
  } catch (e) {
    next(e);
  }
});
export default router;
