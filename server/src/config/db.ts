import { setServers } from 'node:dns';
import mongoose from 'mongoose';
import { env } from './env.js';
// Every Mongoose operation in the callback shares its session, including nested services.
mongoose.set('transactionAsyncLocalStorage', true);
export function atomic<T>(
  work: () => Promise<T>,
  connection = mongoose.connection,
) {
  return connection.transaction(work, {
    readConcern: { level: 'snapshot' },
    writeConcern: { w: 'majority' },
  });
}
export async function connectDatabase() {
  if (env.MONGODB_URI.startsWith('mongodb+srv://') && env.MONGODB_DNS_SERVERS)
    setServers(env.MONGODB_DNS_SERVERS.split(',').map((s) => s.trim()));
  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const hello = await mongoose.connection.db!.admin().command({ hello: 1 });
  if (!hello.setName && hello.msg !== 'isdbgrid')
    throw Error(
      'MongoDB transactions require a replica set or sharded cluster. See README.',
    );
}
