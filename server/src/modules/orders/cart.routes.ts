import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from 'express';
import { z } from 'zod';
import { authorize } from '../auth/auth.service.js';
import { atomic } from '../../config/db.js';
import { Failure } from '../../common/failure.js';
import { Product } from '../inventory/inventory.model.js';
import { getSocketServer } from '../../config/socket.js';
import { Cart } from './cart.model.js';
const router = Router();
router.use(authorize('customer'));
const schema = z
  .object({
    items: z
      .record(
        z.string().regex(/^A[345]-\d{2,3}$/),
        z.number().int().min(1).max(1000000),
      )
      .refine((items) => Object.keys(items).length <= 50),
  })
  .strict();
router.get('/', async (_, res, next) => {
  try {
    const cart = await Cart.findById(res.locals.user.id);
    res.json({
      items: Object.fromEntries(
        cart?.lines.map((l) => [l.sku, l.quantity]) ?? [],
      ),
      exists: !!cart,
    });
  } catch (e) {
    next(e);
  }
});
router.route('/').put(save).delete(save);

async function write(id: string, items: Record<string, number>) {
  const skus = Object.keys(items);
  if (
    (await Product.countDocuments({
      _id: { $in: skus },
      archived: { $ne: true },
    })) !== skus.length
  )
    throw new Failure(409, 'A product is no longer available.');
  await Cart.findOneAndUpdate(
    { _id: id },
    { $set: { lines: skus.map((sku) => ({ sku, quantity: items[sku] })) } },
    { upsert: true, runValidators: true },
  );
}
async function save(req: Request, res: Response, next: NextFunction) {
  try {
    const items = req.method === 'DELETE' ? {} : schema.parse(req.body).items;
    const id = res.locals.user.id;
    await atomic(() => write(id, items));
    getSocketServer().to(id).emit('cart:changed');
    res.json({ items, exists: true });
  } catch (e) {
    next(e);
  }
}
export default router;
