import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { createServer as vite } from './client/node_modules/vite/dist/node/index.js';
import bcrypt from './server/node_modules/bcrypt/bcrypt.js';
import { rmdirSync } from 'node:fs';
let server, io, web, browser;
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import mongoose from './server/node_modules/mongoose/index.js';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'cp3-'));
const file = join(dir, 'data.json');
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
try {
  const uri = db.getUri('dunder_procurement_demo');
  process.env.MONGODB_URI = db.getUri('main_tracking');
  process.env.PROCUREMENT_SYNTHETIC_URI = uri;
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1:15175';
  const { importDemo } =
    await import('./server/dist/modules/procurement/demo.js');
  const { PO, Material, Supplier, Movement } =
    await import('./server/dist/modules/procurement/models.js');
  const { modelInfo, risk, score } =
    await import('./server/dist/modules/procurement/analytics.js');
  const generate = () =>
    execFileSync(process.env.CP3_PYTHON ?? 'python', [
      'tools/procurement_demo.py',
      '--output',
      file,
      '--as-of',
      '2026-12-18',
    ]);
  generate();
  const first = readFileSync(file);
  generate();
  assert.ok(first.equals(readFileSync(file)));
  await assert.rejects(
    importDemo(db.getUri('tracking'), true, file),
    /dedicated/,
  );
  await importDemo(uri, false, file);
  await importDemo(uri, false, file);
  await importDemo(uri, true, file);
  await mongoose.connect(uri);
  assert.equal(await PO.countDocuments({ synthetic: true }), 1500);
  assert.equal(await Supplier.countDocuments(), 20);
  const orders = await PO.find().lean();
  const completed = orders.filter((o) => o.status === 'Closed');
  const sample = orders.find((o) => o.status === 'Approved');
  assert.ok(modelInfo().test.auc > 0);
  assert.equal(risk(sample, completed).method, 'Synthetic logistic regression');
  assert.ok(score(completed, new Map()).quality < 100);
  const stock = new Map();
  for (const po of orders) {
    let q = 0;
    let accepted = 0;
    for (const r of po.receipts) {
      assert.ok(r.at >= po.approvedAt && r.synthetic);
      q += r.received;
      if (!r.inspection) continue;
      const v = r.inspection;
      assert.equal(v.accepted + v.rejected + v.damaged, r.received);
      assert.ok(v.at >= r.at);
      accepted += v.accepted;
    }
    assert.ok(q <= po.quantity);
    assert.ok(
      po.payments.reduce((s, p) => s + p.amount, 0) <= accepted * po.price,
    );
    const k = po.material + po.site;
    stock.set(k, (stock.get(k) ?? 0) + accepted);
  }
  for (const m of await Material.find())
    for (const b of m.bins)
      assert.equal(b.onHand, stock.get(m._id + b.site) ?? 0);
  assert.equal(
    await Movement.countDocuments(),
    JSON.parse(first).movements.length,
  );
  const { createApp } = await import('./server/dist/app.js');
  const { initializeSocket } = await import('./server/dist/config/socket.js');
  const { migrate } = await import('./server/dist/config/migrate.js');
  const { User } = await import('./server/dist/modules/auth/auth.model.js');
  const { seedInventory } =
    await import('./server/dist/modules/inventory/inventory.seed.js');
  await migrate();
  await seedInventory();
  await mongoose.disconnect();
  await mongoose.connect(process.env.MONGODB_URI);
  await migrate();
  await seedInventory();
  const password = crypto.randomUUID();
  await User.create({
    name: 'Synthetic admin',
    role: 'admin',
    email: 'demo@example.org',
    password: await bcrypt.hash(password, 5),
  });
  server = createServer(createApp());
  io = initializeSocket(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  process.env.VITE_API_BASE_URL = url + '/api';
  process.env.VITE_SOCKET_URL = url;
  web = await vite({
    root: 'client',
    server: { host: '127.0.0.1', port: 15175, strictPort: true },
  });
  await web.listen();
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1366, height: 880 },
  });
  page.setDefaultTimeout(10000);
  page.on('pageerror', (err) => console.error(err.message));
  await page.goto(process.env.CLIENT_ORIGIN);
  await page.getByLabel('Work email').fill('demo@example.org');
  await page.getByLabel('Password').fill(password);
  await page.getByText('Sign in').click();
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Procurement').click();
  await page.getByText(/Synthetic data/).waitFor();
  await page.getByText(/1500 purchase orders/).waitFor();
  if (process.env.CP3_SCREENSHOT)
    await page.screenshot({ path: process.env.CP3_SCREENSHOT });
  await button('Scorecard').click();
  await page.getByText(/Synthetic training data/).waitFor();
  await page
    .getByRole('button', { name: /Draft .* units/ })
    .first()
    .click();
  await button('Confirm').click();
  await button('Approve').waitFor();
  await button('Approve').click();
  await button('Confirm').click();
  await button('Receive goods').waitFor();
  await button('Receive goods').click();
  await page.getByLabel('Delivery note').fill('TEST-DN');
  await button('Confirm').click();
  await page.getByRole('button', { name: /Inspect TEST-DN/ }).click();
  await button('Confirm').click();
  await button('Record payment').click();
  await page.getByLabel('Unique reference').fill('TEST-PAY');
  await button('Confirm').click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page
    .getByText(/Outstanding/)
    .filter({ hasText: '₹0.00' })
    .first()
    .waitFor();
  await button('Manufacturing').click();
  const sku = page
    .locator('article')
    .filter({ hasText: 'A4-75 · 2200 available' });
  await sku.getByText('Define BOM').click();
  await button('+ Add ingredient').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Raw material').selectOption('MAT-1');
  await dialog.getByLabel('Units per ream').fill('2');
  await button('Confirm').click();
  await button('Reserve batch').click();
  await dialog.getByLabel('Output in reams').fill('20');
  await button('Confirm').click();
  await button('Complete batch').click();
  await button('+ Add waste').click();
  await dialog.getByLabel('Raw material').selectOption('MAT-1');
  await dialog.getByLabel('Extra wasted units').fill('1');
  await button('Confirm').click();
  await page.getByText('A4-75 · 2220 available').waitFor();
  assert.equal(await PO.countDocuments(), 0);
  assert.equal(await Movement.countDocuments(), 0);
  const select = page.getByLabel('Procurement records');
  await select.selectOption('operational');
  await page.getByText(/0 purchase orders/).waitFor();
  await button('Manufacturing').click();
  await page.getByText('A4-75 · 2200 available').waitFor();
  await select.selectOption('synthetic');
  await page.getByText(/1501 purchase orders/).waitFor();
  const { storeFor } =
    await import('./server/dist/modules/procurement/store.js');
  const linked = await storeFor('synthetic');
  assert.equal(await linked.PO.countDocuments({ synthetic: true }), 1501);
  assert.equal(
    await linked.Movement.countDocuments({ kind: 'Waste', synthetic: true }),
    1,
  );
  console.log(
    'Synthetic payment, bill of materials, production reservation, waste and finished goods passed',
  );
  console.log(
    'Synthetic scorecard, supplier recommendation, PO approval, receipt and inspection passed in Chromium',
  );
  await browser.close();
  browser = undefined;
  await web.close();
  web = undefined;
  await io.close();
  io = undefined;
  await mongoose.disconnect();
  await importDemo(uri, true, file);
  await mongoose.connect(uri);
  const { Product } =
    await import('./server/dist/modules/inventory/inventory.model.js');
  assert.equal((await Product.findById('A4-75')).inventory[0].available, 2200);
  assert.equal(await PO.countDocuments(), 1500);
  console.log(
    'Demo guard, reproducibility, reset, balances and model inference passed',
  );
} finally {
  await browser?.close();
  await web?.close();
  await io?.close();
  await mongoose.disconnect();
  await db.stop();
  rmSync(file, { force: true });
  rmdirSync(dir);
}
