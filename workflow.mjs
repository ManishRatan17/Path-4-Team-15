import { ordering } from './ordering.test.mjs';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { createServer as vite } from './client/node_modules/vite/dist/node/index.js';
import mongoose from './server/node_modules/mongoose/index.js';
const db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
let server, io, web, browser;
try {
  process.env.MONGODB_URI = db.getUri('tracking');
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1:15173';
  const accounts = Object.fromEntries(
    (
      await promisify(execFile)(process.execPath, ['server/dist/seed.js'], {
        windowsHide: true,
        encoding: 'utf8',
      })
    ).stdout
      .trim()
      .split(/\r?\n/)
      .map((s) => s.split(' ')),
  );
  const { createApp } = await import('./server/dist/app.js');
  const { initializeSocket } = await import('./server/dist/config/socket.js');
  await mongoose.connect(process.env.MONGODB_URI);
  server = createServer(createApp());
  io = initializeSocket(server);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  process.env.VITE_API_BASE_URL = url + '/api';
  process.env.VITE_SOCKET_URL = url;
  web = await vite({
    root: 'client',
    server: { host: '127.0.0.1', port: 15173, strictPort: true },
  });
  await web.listen();
  browser = await chromium.launch();
  async function login(role) {
    const page = await browser.newPage({
      viewport: { width: role === 'delivery' ? 390 : 1280, height: 850 },
    });
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => console.error(e));
    await page.goto(process.env.CLIENT_ORIGIN);
    const email = role + '@dunder.test';
    await page.getByLabel('Work email').fill(email);
    await page.getByLabel('Password').fill(accounts[email]);
    await page.getByText('Sign in').click();
    await page.getByText('● Live').waitFor();
    return page;
  }
  const [admin, customer, driver, other, second] = await Promise.all(
    ['admin', 'customer', 'delivery', 'ink', 'meera'].map(login),
  );
  const request = async (page, path = '', body) =>
    fetch(url + '/api/shipments' + path, {
      method: body ? 'PATCH' : 'GET',
      headers: {
        Authorization:
          'Bearer ' + (await page.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  for (const page of [customer, driver]) {
    assert.equal((await request(page, '/fleet')).status, 403);
    assert.equal(
      await page.getByText('Live Fleet', { exact: true }).count(),
      0,
    );
  }
  assert.deepEqual(await (await request(admin, '/fleet')).json(), []);
  // Prime the manual road cache so multi-route browser assertions work offline.
  if (process.env.LIVE_OSRM !== '1') {
    const { checkpointRoad, waypoints } =
      await import('./server/dist/modules/shipments/gps.route.js');
    const { routes } =
      await import('./server/dist/modules/shipments/shipments.schema.js');
    const { encode } =
      await import('./server/node_modules/@googlemaps/polyline-codec/dist/index.esm.js');
    const original = globalThis.fetch;
    try {
      for (const stops of Object.values(routes)) {
        globalThis.fetch = async () =>
          Response.json({
            code: 'Ok',
            routes: [
              {
                distance: 900000,
                geometry: encode(
                  stops.map((s) => waypoints[s]),
                  6,
                ),
                legs: stops
                  .slice(1)
                  .map(() => ({ distance: 900000 / (stops.length - 1) })),
              },
            ],
          });
        assert.equal((await checkpointRoad(stops)).points.length, stops.length);
      }
    } finally {
      globalThis.fetch = original;
    }
  }
  const watcher = await login('admin');
  await watcher.getByText('Live Fleet', { exact: true }).click();
  await watcher.getByText(/No active shipments/).waitFor();
  await admin.getByText('New shipment').click();
  await admin.locator('[name=destination]').selectOption('Sriperumbudur');
  await admin.locator('[name=customer]').selectOption({ label: 'Cedar Press' });
  await admin.locator('[name=eta]').fill('2099-01-01T13:00');
  await admin.getByText('Create shipment').click();
  const see = async (page, status) =>
    page
      .locator('article .badge')
      .getByText(status, { exact: true })
      .waitFor({ timeout: 3500 });
  await see(customer, 'Created');
  const id = '/' + (await customer.locator('article code').innerText());
  await admin
    .getByLabel('Delivery person')
    .selectOption({ label: 'Ravi Kumar' });
  await admin.getByRole('button', { name: 'Assign', exact: true }).click();
  await see(driver, 'Assigned');
  assert.deepEqual(await (await request(other)).json(), []);
  assert.equal((await request(second, id, { action: 'dispatch' })).status, 404);
  assert.equal(
    (await request(customer, id, { action: 'dispatch' })).status,
    403,
  );
  await driver.getByText('Start transit').click();
  await Promise.all([see(admin, 'In transit'), see(customer, 'In transit')]);
  const single = await (await request(admin, '/fleet')).json();
  await watcher
    .locator('.fleet-map .truck.checkpoint')
    .waitFor({ timeout: 4000 });
  assert.equal(single.length, 1);
  assert.equal(single[0].source, 'checkpoint');
  assert.equal(single[0].driverName, 'Ravi Kumar');
  assert.ok(single[0].dispatchedAt);
  assert.equal((await request(driver, id, { action: 'deliver' })).status, 409);
  assert.equal(
    (await request(driver, id, { action: 'reach', city: 'Vellore' })).status,
    409,
  );
  await customer.context().setOffline(true);
  await customer.getByText('Reconnecting').waitFor();
  const reach = () => request(driver, id, { action: 'reach', city: 'Hosur' });
  assert.deepEqual(
    (await Promise.all([reach(), reach()])).map((r) => r.status).sort(),
    [200, 409],
  );
  await customer.context().setOffline(false);
  await customer.getByText('● Live').waitFor();
  for (const city of [
    'Hosur',
    'Krishnagiri',
    'Vellore',
    'Kanchipuram',
    'Sriperumbudur',
  ]) {
    if (city !== 'Hosur')
      await driver.getByRole('button', { name: 'Reached ' + city }).click();
    for (const page of [admin, customer])
      await page
        .locator('.event')
        .filter({ hasText: 'Reached ' + city })
        .waitFor({ timeout: 3500 });
  }
  await driver.getByText('Confirm delivery').click();
  await Promise.all([see(admin, 'Delivered'), see(customer, 'Delivered')]);
  await watcher.getByText(/No active shipments/).waitFor({ timeout: 4000 });
  await customer.reload();
  await see(customer, 'Delivered');
  assert.equal(await customer.locator('.event').count(), 9);
  assert.ok(
    await driver.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await admin.getByText('New shipment').click();
  await admin.locator('[name=destination]').selectOption('Mumbai');
  await admin.locator('[name=customer]').selectOption({ label: 'Ink Works' });
  await admin.locator('[name=eta]').fill('2099-01-01T13:00');
  await admin.getByText('Create shipment').click();
  await see(other, 'Created');
  await admin
    .getByLabel('Delivery person')
    .selectOption({ label: 'Meera Shah' });
  await admin.getByRole('button', { name: 'Assign', exact: true }).click();
  await second.getByText('Start transit').click();
  for (const city of [
    'Tumakuru',
    'Chitradurga',
    'Hubballi',
    'Belagavi',
    'Kolhapur',
    'Pune',
    'Mumbai',
  ]) {
    await second.getByRole('button', { name: 'Reached ' + city }).click();
    await other
      .locator('.event')
      .filter({ hasText: 'Reached ' + city })
      .waitFor({ timeout: 3500 });
  }
  await second.getByText('Confirm delivery').click();
  await see(other, 'Delivered');
  await see(admin, 'Delivered');
  assert.equal((await (await request(customer)).json()).length, 1);
  assert.equal((await (await request(admin)).json()).length, 2);
  const { forecast } =
    await import('./server/dist/modules/inventory/inventory.forecast.js');
  assert.equal(forecast([], 0, 0, 3, Date.now()).risk, 'Unknown');
  assert.equal(forecast([0, 0], 100, 0, 3, Date.now()).stockout, null);
  assert.equal(forecast([10, 20], 0, 0, 3, Date.now()).daily, 15);
  const result = forecast(
    [...Array(7).fill(10), ...Array(7).fill(20)],
    45,
    0,
    3,
    Date.now(),
  );
  assert.equal(result.daily, 17.5);
  assert.equal(result.reorder, 88);
  await watcher.getByRole('button', { name: 'Shipments', exact: true }).click();
  const inventory = async (page, body) =>
    fetch(url + '/api/inventory', {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization:
          'Bearer ' + (await page.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  const read = async () =>
    (await (await inventory(admin)).json()).filter((r) => r.sku === 'A4-80');
  assert.equal((await inventory(driver)).status, 403);
  assert.equal((await inventory(customer)).status, 403);
  const [mill, mumbai] = await read();
  assert.equal(mumbai.risk, 'Critical');
  assert.equal(mumbai.source, 'Bengaluru');
  const { site, sku, version, quantity, day } = mumbai;
  const approve = { site, sku, version, quantity, day, action: 'approve' };
  const headers = {
    Authorization:
      'Bearer ' + (await admin.evaluate(() => sessionStorage.token)),
    'Content-Type': 'application/json',
  };
  const tower = async () =>
    (await fetch(url + '/api/tower', { headers })).json();
  const initialTower = await tower();
  const offer = initialTower.rows.find(
    (r) => r.name === sku && r.site === site,
  ).plan;
  assert.equal(offer.kind, 'Transfer');
  const bay = initialTower.capacity.find((w) => w.site === site);
  const restrict = async (revision, limit) =>
    fetch(url + '/api/tower/decision', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        action: 'capacity',
        id: crypto.randomUUID(),
        site,
        limit,
        revision,
        reason: 'Transfer headroom',
      }),
    });
  assert.equal(
    (
      await restrict(
        bay.revision,
        Math.max(1, Math.ceil(bay.occupied + bay.incoming)),
      )
    ).status,
    200,
  );
  const blockedTransfer = await inventory(admin, approve);
  assert.equal(blockedTransfer.status, 409);
  assert.match((await blockedTransfer.json()).error, /capacity exceeded/);
  const constrained = await tower();
  assert.equal(
    constrained.rows.find((r) => r.name === sku && r.site === site).plan,
    null,
  );
  assert.equal(
    (
      await restrict(
        constrained.capacity.find((w) => w.site === site).revision,
        bay.limit,
      )
    ).status,
    200,
  );
  assert.equal(
    (await inventory(admin, { ...approve, quantity: quantity + 1 })).status,
    409,
  );
  for (const page of [admin, watcher]) {
    await page.getByRole('button', { name: 'Inventory', exact: true }).click();
    await page.getByLabel('Warehouse', { exact: true }).selectOption('Mumbai');
  }
  await admin
    .getByText('Approve ' + quantity + ' reams from Bengaluru')
    .click();
  await watcher.getByText('Open transfer').waitFor({ timeout: 3500 });
  await see(admin, 'Created');
  const transfer = '/' + (await admin.locator('article code').innerText());
  assert.equal((await inventory(admin, approve)).status, 409);
  assert.equal(
    (await request(admin, transfer, { action: 'receive' })).status,
    409,
  );
  let [origin, destination] = await read();
  assert.equal(origin.reserved, quantity);
  assert.equal(origin.onHand, mill.onHand);
  assert.equal(destination.incoming, quantity);
  assert.equal(destination.quantity, 0);
  await admin
    .getByLabel('Delivery person')
    .selectOption({ label: 'Ravi Kumar' });
  await admin.getByRole('button', { name: 'Assign', exact: true }).click();
  await driver
    .locator('aside button')
    .filter({ hasText: transfer.slice(1) })
    .click();
  await see(driver, 'Assigned');
  await driver.getByText('Start transit').click();
  await watcher
    .getByText('ETA ', { exact: false })
    .filter({ hasText: 'Transfer pending' })
    .waitFor();
  await see(admin, 'In transit');
  assert.equal(
    (await request(driver, transfer, { action: 'dispatch' })).status,
    409,
  );
  [origin, destination] = await read();
  assert.equal(origin.reserved, 0);
  assert.equal(origin.onHand, mill.onHand - quantity);
  assert.equal(destination.transit, quantity);
  assert.deepEqual(origin.demand, mill.demand);
  for (const city of [
    'Tumakuru',
    'Chitradurga',
    'Hubballi',
    'Belagavi',
    'Kolhapur',
    'Pune',
    'Mumbai',
  ]) {
    await driver.getByRole('button', { name: 'Reached ' + city }).click();
  }
  await driver.getByText('Confirm delivery').click();
  await watcher
    .getByText(/Awaiting warehouse receipt/)
    .waitFor({ timeout: 3500 });
  assert.equal((await read())[1].available, mumbai.available);
  assert.equal(
    (await request(driver, transfer, { action: 'receive' })).status,
    403,
  );
  await admin.getByText('Confirm warehouse receipt').click();
  await watcher
    .locator('article .badge')
    .getByText('Healthy')
    .waitFor({ timeout: 3500 });
  assert.equal(
    (await request(admin, transfer, { action: 'receive' })).status,
    409,
  );
  [origin, destination] = await read();
  assert.equal(destination.incoming, 0);
  assert.equal(destination.available, mumbai.available + quantity);
  assert.deepEqual(destination.demand, mumbai.demand);
  assert.equal((await (await request(customer)).json()).length, 1);
  const sale = {
    sku,
    site,
    action: 'sale',
    quantity: 10,
    requestId: crypto.randomUUID(),
    version: destination.version,
  };
  assert.equal(
    (await inventory(admin, { ...sale, quantity: 999999 })).status,
    409,
  );
  assert.deepEqual(
    (await Promise.all([inventory(admin, sale), inventory(admin, sale)]))
      .map((r) => r.status)
      .sort(),
    [200, 409],
  );
  assert.equal(
    (await read())[1].demand.at(-1).quantity,
    mumbai.demand.at(-1).quantity + 10,
  );
  await watcher.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await watcher.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const people = (await (await request(admin, '/options')).json()).people;
  const order = {
    customer: people.find((p) => p.role === 'customer')._id,
    destination: 'Mumbai',
    eta: '2099-01-01T00:00:00.000Z',
    cargo: { sku, quantity: 25, requestId: crypto.randomUUID() },
  };
  const createOrder = async () =>
    fetch(url + '/api/shipments', {
      method: 'POST',
      headers: {
        Authorization:
          'Bearer ' + (await admin.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(order),
    });
  const created = await createOrder();
  assert.equal(created.status, 201);
  const orderId = '/' + (await created.json())._id;
  assert.equal((await createOrder()).status, 409);
  assert.equal((await read())[0].reserved, 25);
  assert.equal(
    (
      await request(admin, orderId, {
        action: 'assign',
        driver: people.find((p) => p.name === 'Meera Shah')._id,
      })
    ).status,
    200,
  );
  const dispatch = () => request(second, orderId, { action: 'dispatch' });
  assert.deepEqual(
    (await Promise.all([dispatch(), dispatch()])).map((r) => r.status).sort(),
    [200, 409],
  );
  const after = (await read())[0];
  assert.equal(after.onHand, origin.onHand - 25);
  assert.equal(
    after.demand.at(-1).quantity,
    origin.demand.at(-1).quantity + 25,
  );
  assert.equal(after.reserved, 0);
  const newPaper = { action: 'create', size: 'A4', gsm: 105 };
  assert.equal((await inventory(admin, newPaper)).status, 200);
  assert.equal((await inventory(admin, newPaper)).status, 409);
  const fresh = (await (await inventory(admin)).json()).find(
    (r) => r.sku === 'A4-105',
  );
  assert.equal(fresh.demand.length, 1);
  assert.equal(
    (
      await inventory(admin, {
        sku: fresh.sku,
        site: fresh.site,
        version: fresh.version,
        quantity: 100,
        action: 'supply',
        requestId: crypto.randomUUID(),
      })
    ).status,
    200,
  );
  await ordering({
    url,
    customer,
    admin,
    other,
    driver,
    second,
    watcher,
    request,
    read,
  });
  const { testMill } = await import('./procurement.test.mjs');
  await testMill({ url, admin, customer, driver });
  const { towerTests } = await import('./tower.test.mjs');
  await towerTests({ url, admin, customer, driver, inventory, read });
  const { databaseTests } = await import('./database.test.mjs');
  await databaseTests({ url, admin, customer, mongoose, read });
  console.log(
    'Inventory forecast, reservation, dispatch, receipt, demand, live alerts and duplicate protection passed',
  );
  console.log(
    'Live workflow, reconnect, role isolation, ordering, concurrency and persistence passed',
  );
} finally {
  await browser?.close();
  await web?.close();
  await io?.close();
  await mongoose.disconnect();
  await db.stop();
}
