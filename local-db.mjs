// Optional persistent development replica. Never connects to the configured production URI.
import { MongoBinary } from 'mongodb-memory-server-core';
import mongoose from './server/node_modules/mongoose/index.js';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createConnection } from 'node:net';
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
const dir = join(process.env.LOCALAPPDATA || homedir(), 'DunderMifflinReplica');
const port = 27138;
const name = 'dunderLocal';
const client = new mongoose.mongo.MongoClient(
  'mongodb://127.0.0.1:' + port + '/?directConnection=true',
  { serverSelectionTimeoutMS: 15000 },
);
await mkdir(dir, { recursive: true });
const listening = await new Promise((resolve) => {
  const probe = createConnection(port, '127.0.0.1');
  probe.once('connect', () => {
    probe.end();
    resolve(true);
  });
  probe.once('error', () => resolve(false));
});
const child = listening
  ? null
  : spawn(
      await MongoBinary.getPath(),
      [
        '--bind_ip',
        '127.0.0.1',
        '--port',
        String(port),
        '--replSet',
        name,
        '--dbpath',
        dir,
        '--logpath',
        join(dir, 'mongo.log'),
        '--logappend',
      ],
      { detached: true, windowsHide: true, stdio: 'ignore' },
    );
child?.unref();
try {
  await client.connect();
  const admin = client.db('admin');
  let hello = await admin.command({ hello: 1 });
  if (!hello.setName && hello.isreplicaset && child?.exitCode === null) {
    await admin.command({
      replSetInitiate: {
        _id: name,
        members: [{ _id: 0, host: 'localhost:' + port }],
      },
    });
  }
  for (let i = 0; i < 60 && !hello.isWritablePrimary; i++) {
    await sleep(250);
    hello = await admin.command({ hello: 1 });
  }
  if (hello.setName !== name || !hello.isWritablePrimary)
    throw Error('Local replica not ready. Check ' + dir);
  console.log(
    'Local MongoDB primary ready at mongodb://127.0.0.1:27138/dunder_demo?replicaSet=dunderLocal',
  );
} finally {
  await client.close();
}
