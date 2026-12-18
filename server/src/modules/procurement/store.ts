import mongoose, { type Connection } from 'mongoose';
import { Failure } from '../../common/failure.js';
import { env } from '../../config/env.js';
import { Product } from '../inventory/inventory.model.js';
import { Warehouse } from '../inventory/warehouse.model.js';
import {
  Supplier,
  Material,
  PO,
  Formula,
  Batch,
  Movement,
  Command,
  demoName,
} from './models.js';

const definitions = {
  Supplier,
  Material,
  PO,
  Formula,
  Batch,
  Movement,
  Command,
  Product,
  Warehouse,
};
export const primary = { ...definitions, connection: mongoose.connection };
export type Store = typeof primary;
let connection: Promise<Store> | undefined;
async function open(uri: string) {
  const url = new URL(uri);
  if (
    url.protocol !== 'mongodb:' ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/' + demoName
  )
    throw Error('Expected the dedicated local procurement database');
  const db = mongoose.createConnection(uri, {
    dbName: demoName,
    serverSelectionTimeoutMS: 3000,
    maxPoolSize: 6,
  });
  try {
    await db.asPromise();
    if (
      !(await db
        .db!.collection<{ _id: string; seeded: boolean }>(
          'procurement_demo_owner',
        )
        .findOne({ _id: 'synthetic-v1', seeded: true }))
    )
      throw Error('Missing seed');
    return bind(db);
  } catch (error) {
    await db.destroy();
    throw error;
  }
}
// Bind every read and write, including finished output, to the same connection.
function bind(db: Connection): Store {
  const scoped = Object.entries(definitions).map(([key, m]) => {
    const schema = m.schema.clone();
    if (schema.path('synthetic')) schema.path('synthetic').default(true);
    return [key, db.model(m.modelName, schema, m.collection.name)];
  });
  return { ...Object.fromEntries(scoped), connection: db } as Store;
}
export async function storeFor(source: 'auto' | 'operational' | 'synthetic') {
  if (
    source === 'operational' ||
    (source === 'auto' && !env.PROCUREMENT_SYNTHETIC_URI)
  )
    return primary;
  if (primary.connection.name === demoName) return primary;
  if (!env.PROCUREMENT_SYNTHETIC_URI)
    throw new Failure(404, 'Synthetic records are not configured.');
  try {
    connection ??= open(env.PROCUREMENT_SYNTHETIC_URI).catch((error) => {
      connection = undefined;
      throw error;
    });
    return await connection;
  } catch {
    throw new Failure(
      503,
      'Synthetic records unavailable. Start the local replica with npm run db:local or select operational records.',
    );
  }
}
