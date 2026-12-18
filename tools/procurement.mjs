import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, appendFileSync } from 'node:fs';
import { parse } from 'dotenv';
const uri =
  'mongodb://127.0.0.1:27138/dunder_procurement_demo?replicaSet=dunderLocal';
const [mode, ...args] = process.argv.slice(2);
function run(program, params) {
  const result = spawnSync(program, params, {
    stdio: 'inherit',
    windowsHide: true,
    env: { ...process.env, MONGODB_URI: uri, CP3_DEMO_URI: uri },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
if (mode === 'reset' && !args.includes('--confirm-demo'))
  throw Error('Reset requires --confirm-demo');
const config = 'server/.env.local';
const settings = existsSync(config) ? parse(readFileSync(config)) : {};
if (!['seed', 'reset', 'connect', 'ensure'].includes(mode))
  throw Error('Unknown procurement command.');
if (mode === 'ensure' && settings.PROCUREMENT_SYNTHETIC_URI !== uri)
  process.exit(0);
run(process.execPath, ['local-db.mjs']);
if (mode === 'ensure') process.exit(0);
if (mode === 'seed' || mode === 'reset') {
  run(process.env.CP3_PYTHON ?? 'python', [
    'tools/procurement_demo.py',
    ...args.filter((a) => a !== '--confirm-demo'),
  ]);
  run(process.execPath, ['server/dist/modules/procurement/demo.js', mode]);
  run(process.execPath, ['server/dist/seed.js', '--inventory-only']);
}
const { default: mongoose } =
  await import('../server/node_modules/mongoose/index.js');
const client = new mongoose.mongo.MongoClient(uri);
try {
  await client.connect();
  if (
    !(await client
      .db()
      .collection('procurement_demo_owner')
      .findOne({ _id: 'synthetic-v1', seeded: true }))
  )
    throw Error('Run npm run procurement:seed first.');
  if (!settings.PROCUREMENT_SYNTHETIC_URI)
    appendFileSync(config, '\nPROCUREMENT_SYNTHETIC_URI=' + uri + '\n');
  console.log(
    'Synthetic history linked to Admin > Procurement. Use the main app on port 5173.',
  );
} finally {
  await client.close();
}
