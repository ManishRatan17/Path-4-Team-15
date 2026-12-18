import { spawnSync } from 'node:child_process';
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
run(process.execPath, ['local-db.mjs']);
if (!['seed', 'reset', 'start'].includes(mode))
  throw Error('Unknown demo command.');
if (mode === 'start') {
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
      throw Error('Run npm run procurement:seed before starting the demo.');
  } finally {
    await client.close();
  }
  Object.assign(process.env, {
    MONGODB_URI: uri,
    PORT: '5013',
    CLIENT_ORIGIN: 'http://127.0.0.1:5176',
    VITE_API_BASE_URL: 'http://127.0.0.1:5013/api',
    VITE_SOCKET_URL: 'http://127.0.0.1:5013',
  });
  const { createServer } =
    await import('../client/node_modules/vite/dist/node/index.js');
  const web = await createServer({
    root: 'client',
    server: { host: '127.0.0.1', port: 5176, strictPort: true },
  });
  await web.listen();
  await import('../server/dist/server.js');
  console.log('Isolated synthetic demo at http://127.0.0.1:5176');
} else {
  run(process.env.CP3_PYTHON ?? 'python', [
    'tools/procurement_demo.py',
    ...args.filter((a) => a !== '--confirm-demo'),
  ]);
  run(process.execPath, ['server/dist/modules/procurement/demo.js', mode]);
  run(process.execPath, ['server/dist/seed.js']);
}
