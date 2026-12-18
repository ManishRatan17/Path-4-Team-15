import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import mongoose from 'mongoose';
import { Product } from '../inventory/inventory.model.js';
import {
  Supplier,
  Batch,
  Material,
  Movement,
  PO,
  models,
  demoName,
} from './models.js';

// Never read the operational URI or accept a database name from a CLI argument.
export async function importDemo(uri: string, reset: boolean, file: string) {
  const target = new URL(uri);
  if (
    target.protocol !== 'mongodb:' ||
    target.hostname !== '127.0.0.1' ||
    target.pathname !== '/' + demoName
  )
    throw Error('Only the dedicated local procurement demo is allowed.');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  const input = [
    ['suppliers', Supplier],
    ['materials', Material],
    ['orders', PO],
    ['movements', Movement],
  ] as const;
  for (const [key] of input) {
    if (
      !Array.isArray(data[key]) ||
      data[key].some((r: { synthetic: boolean }) => r.synthetic !== true)
    )
      throw Error('Synthetic records only');
  }
  // Check ownership with a native client before Mongoose can create any collections.
  const client = new mongoose.mongo.MongoClient(uri, {
    serverSelectionTimeoutMS: 5000,
  });
  try {
    await client.connect();
    const db = client.db();
    if (db.databaseName !== demoName) throw Error('Wrong database');
    const manifest = db.collection<{ _id: string; seeded: boolean }>(
      'procurement_demo_owner',
    );
    const owner = await manifest.findOne({ _id: 'synthetic-v1' });
    if (!owner) {
      if (reset || (await db.listCollections().toArray()).length)
        throw Error('Refusing to initialize a nonempty or unowned database.');
      await manifest.insertOne({ _id: 'synthetic-v1', seeded: false });
    } else if (owner.seeded && !reset) {
      console.log('Demo already seeded. No changes.');
      return;
    }
  } finally {
    await client.close();
  }
  await mongoose.connect(uri, { dbName: demoName });
  try {
    for (const m of models) await m.init();
    await mongoose.connection.transaction(async (session) => {
      const db = mongoose.connection.db!;
      const manifest = db.collection<{ _id: string; seeded: boolean }>(
        'procurement_demo_owner',
      );
      if (!session) throw Error('Replica transaction required');
      const lock = await manifest.updateOne(
        { _id: 'synthetic-v1', ...(!reset ? { seeded: false } : {}) },
        { $set: { seeded: true } },
        { session },
      );
      if (!lock.matchedCount) throw Error('Demo seed already running');
      if (reset) {
        // Roll back only demo batch output. Abort the whole reset if existing
        // shipments or reservations now rely on that output.
        const completed = await Batch.distinct('_id', {
          synthetic: true,
          status: 'Completed',
        }).session(session);
        if (completed.length) {
          const ids = new Set<string>(completed.map(String));
          for (const product of await Product.find({
            'movements.reference': { $in: [...ids] },
          }).session(session)) {
            product.set(
              'movements',
              product.movements.filter(
                (m) =>
                  !(
                    m.kind === 'production' &&
                    m.simulated &&
                    m.reference &&
                    ids.has(m.reference)
                  ),
              ),
            );
            await product.save({ session });
          }
        }
        for (const m of models) {
          if (
            await m.collection.findOne(
              { synthetic: { $ne: true } },
              { session },
            )
          )
            throw Error('Non-demo records found');
          await m.collection.deleteMany({ synthetic: true }, { session });
        }
      }
      for (const [key, M] of input) {
        // Validate through the same schemas used by the API, including nested receipts.
        const records = data[key].map((row: Record<string, unknown>) => {
          const doc = new M(row);
          const error = doc.validateSync();
          if (error) throw error;
          const at = doc.createdAt;
          return { ...doc.toObject(), __v: 0, updatedAt: at };
        });
        if (records.length) await M.collection.insertMany(records, { session });
      }
    });
    console.log(
      'Synthetic procurement imported',
      data.suppliers.length,
      'suppliers,',
      data.orders.length,
      'orders',
    );
  } finally {
    await mongoose.disconnect();
  }
}
if (require.main === module)
  importDemo(
    process.env.CP3_DEMO_URI ?? '',
    process.argv[2] === 'reset',
    resolve('server/.procurement-demo.json'),
  ).catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
