import { MongoMemoryServer } from 'mongodb-memory-server-core';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createServer as vite } from './client/node_modules/vite/dist/node/index.js';
import mongoose from './server/node_modules/mongoose/index.js';
const db = await MongoMemoryServer.create();
let server, io, web, browser;
try {
  process.env.MONGODB_URI = db.getUri('tracking');
  process.env.CLIENT_ORIGIN = 'http://127.0.0.1:15173';
  const accounts = Object.fromEntries(
    execFileSync(process.execPath, ['server/dist/seed.js'], {
      encoding: 'utf8',
    })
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
