import { readFile, writeFile, rename } from 'node:fs/promises';
import { setServers } from 'node:dns';
import { isDeepStrictEqual } from 'node:util';
import { parse } from 'dotenv';
import mongoose from 'mongoose';

const override = new URL('./.env.local', import.meta.url);
const localText = await readFile(override, 'utf8');
const source = parse(localText).MONGODB_URI;
const config = parse(
  await readFile(new URL('./.env', import.meta.url), 'utf8'),
);
const target = new URL(config.MONGODB_URI);
if (
  !source?.startsWith('mongodb://127.0.0.1:27138/dunder_demo?') ||
  target.protocol !== 'mongodb+srv:' ||
  !target.hostname.endsWith('.mongodb.net') ||
  target.pathname !== '/dunder_demo' ||
  process.env.MONGODB_URI
)
  throw Error(
    'Expected the local demo override and Atlas /dunder_demo URI. Remove shell URI overrides first.',
  );
if (config.MONGODB_DNS_SERVERS)
  setServers(config.MONGODB_DNS_SERVERS.split(',').map((s) => s.trim()));
const options = { serverSelectionTimeoutMS: 10000 };
const local = new mongoose.mongo.MongoClient(source, options);
const cloud = new mongoose.mongo.MongoClient(target.href, options);
const names = [
  'users',
  'warehouses',
  'products',
  'orders',
  'shipments',
  'carts',
];
async function snapshot(client, session) {
  const data = {};
  for (const name of names)
    data[name] = await client
      .db()
      .collection(name)
      .find({}, { session })
      .sort({ _id: 1 })
      .toArray();
  return data;
}
try {
  await cloud.connect();
  await cloud.db().command({ ping: 1 });
  await local.connect();
  const data = await snapshot(local);
  if (!data.users.length) throw Error('EmptySource');
  await cloud.withSession((session) =>
    session.withTransaction(
      async () => {
        const existing = await snapshot(cloud, session);
        if (isDeepStrictEqual(existing, data)) return;
        if (names.some((name) => existing[name].length))
          throw Error('DestinationInUse');
        for (const name of names) {
          if (data[name].length)
            await cloud
              .db()
              .collection(name)
              .insertMany(data[name], { session });
        }
      },
      { writeConcern: { w: 'majority' }, readConcern: { level: 'snapshot' } },
    ),
  );
  if (
    !isDeepStrictEqual(await snapshot(cloud), data) ||
    !isDeepStrictEqual(await snapshot(local), data)
  )
    throw Error('CopyMismatch');
  const next = localText.replace(/^MONGODB_URI=/m, 'LOCAL_MONGODB_URI=');
  if (
    parse(next).MONGODB_URI ||
    (await readFile(override, 'utf8')) !== localText
  )
    throw Error('OverrideChanged');
  const temp = new URL('./.env.switch.local', import.meta.url);
  await writeFile(temp, next, { flag: 'wx', mode: 0o600 });
  await rename(temp, override);
  console.log('Atlas copy verified. Restart the server to use dunder_demo.');
} catch (error) {
  const reasons = {
    EmptySource: 'Local users missing.',
    DestinationInUse:
      'Atlas already contains different data. No merge attempted.',
    CopyMismatch: 'Data differs. Review both databases.',
    OverrideChanged: 'Local settings changed.',
  };
  console.error(
    'Local override retained.',
    reasons[error.message] ?? error.name,
    error.reason?.servers?.values().next().value?.error?.cause?.code ??
      error.code ??
      '',
  );
  process.exitCode = 1;
} finally {
  await Promise.all([local.close(), cloud.close()]);
}
