import { models as procurementModels } from '../modules/procurement/models.js';
import { Trip } from '../modules/shipments/trip.service.js';
import { readClock } from '../modules/shipments/simulation.js';
import { atomic } from './db.js';
import { defaults, Warehouse } from '../modules/inventory/warehouse.model.js';
import { Product } from '../modules/inventory/inventory.model.js';
import { User } from '../modules/auth/auth.model.js';
import { Order } from '../modules/orders/orders.model.js';
import { Shipment } from '../modules/shipments/shipments.model.js';
import { recoverOrders } from '../modules/orders/orders.service.js';
import { Cart } from '../modules/orders/cart.model.js';

export async function migrate() {
  for (const model of [
    User,
    Warehouse,
    Product,
    Order,
    Shipment,
    Cart,
    Trip,
    ...procurementModels,
  ])
    await model.init();
  await readClock();
  // Upgrade existing GPS routes in the tracking worker, outside transactions.
  await Order.updateMany(
    {
      state: { $in: ['Pending', 'Accepted'] },
      routeState: 'ready',
      road: { $exists: true },
      'shipment.status': { $nin: ['Delivered', 'Cancelled'] },
      cityDue: { $exists: false },
      'cities.4': { $exists: false },
      roadMetres: { $gt: 0 },
    },
    { $set: { cityDue: new Date() } },
    { timestamps: false },
  );
  await atomic(async () => {
    for (const row of defaults)
      await Warehouse.updateOne(
        { _id: row._id },
        {
          $setOnInsert: {
            ...row,
            createdAt: new Date(),
            updatedAt: new Date(),
          },
        },
        { upsert: true, timestamps: false },
      );
    for (const product of await Product.find({
      $or: [{ price: null }, { 'inventory.2': { $exists: false } }],
    })) {
      product.markModified('movements');
      await product.save();
    }
    await User.updateMany(
      { role: 'delivery', driver: null },
      { $set: { driver: { available: true } } },
    );
    await recoverOrders();
  });
}
