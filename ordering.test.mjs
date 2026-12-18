import assert from 'node:assert/strict';
export async function ordering({
  url,
  customer,
  admin,
  other,
  driver,
  second,
  watcher,
  request,
  read,
}) {
  const call = async (page, path = '', body, method = body ? 'POST' : 'GET') =>
    fetch(url + '/api/orders' + path, {
      method,
      headers: {
        Authorization:
          'Bearer ' + (await page.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  const button = (page, name) =>
    page.getByRole('button', { name, exact: true });
  const orders = (page) => page.getByRole('button', { name: /^Orders/ });
  const catalog = async () => (await call(customer, '/catalog')).json();
  const before = (await read())[1];
  await orders(admin).click();
  await button(customer, 'Shop').click();
  const readyCatalog = customer.waitForResponse((r) =>
    r.url().includes('/catalog?pin=380001'),
  );
  await customer.getByLabel('Delivery PIN code').fill('380001');
  const paper = (gsm) =>
    customer.locator('.papers article').filter({ hasText: gsm + ' GSM' });
  await readyCatalog;
  await button(paper(80), 'Add to cart').click();
  await button(paper(70), 'Add to cart').click();
  await button(customer, 'Remove A4-70').waitFor();
  await customer.getByLabel('Reams A4-80').fill('4');
  await button(customer, 'Remove A4-70').click();
  await button(paper(70), 'Add to cart').click();
  await button(customer, 'Place COD order').waitFor();
  await customer.waitForFunction(
    () => !document.querySelector('.cart form>button')?.disabled,
  );
  await customer.reload();
  assert.equal(await customer.getByLabel('Reams A4-80').inputValue(), '4');
  await customer.getByLabel('Contact name').fill('Sana Kumar');
  await customer.getByLabel('Phone').fill('9876543210');
  await customer.getByLabel('Delivery address').fill('1 Paper Road, Ahmedabad');
  await button(customer, 'Place COD order').click();
  await admin
    .locator('.purchases')
    .locator('.badge')
    .getByText('Order Placed')
    .waitFor({ timeout: 3500 });
  assert.equal((await read())[1].reserved, before.reserved + 4);
  const [order] = await (await call(customer)).json();
  const { routeNext, advanceDue, startTracking } =
    await import('./server/dist/modules/shipments/gps.worker.js');
  const { Order: Tracked } =
    await import('./server/dist/modules/orders/orders.model.js');
  const { env } = await import('./server/dist/config/env.js');
  const { liveEstimate, initialEstimate } =
    await import('./server/dist/modules/shipments/gps.eta.js');
  const { virtualTime, routeProgress, playback } =
    await import('./server/dist/modules/shipments/simulation.js');
  const { rollingSpeed } =
    await import('./server/dist/modules/shipments/gps.eta.js');
  const { encode: polyline } =
    await import('./server/node_modules/@googlemaps/polyline-codec/dist/index.esm.js');
  const line = polyline(
    [
      [10, 72],
      [11, 72],
    ],
    6,
  );
  const fix = (metres, ms) => ({
    metres,
    drivingMs: ms,
    simulatedAt: new Date(ms),
    lat: 10 + metres / 60000,
    lng: 72,
  });
  const speed = (...history) => rollingSpeed(history, 60000, line);
  for (const multiplier of [1, 10, 60, 100]) {
    const clock = {
      virtualMs: 300,
      anchor: new Date(100),
      multiplier,
      paused: false,
    };
    assert.equal(virtualTime(clock, new Date(2150)), 300 + 2050 * multiplier);
    assert.equal(
      virtualTime({ ...clock, paused: true }, new Date(500000)),
      300,
    );
    assert.equal(
      +playback(clock, new Date(0), 600000).demoEndsAt,
      600000 / multiplier,
    );
  }
  assert.equal(routeProgress(35000, 60000, [0.5], 10000).fraction, 0.5);
  assert.equal(routeProgress(35000, 60000, [0.5], 10000).remainingStopMs, 5000);
  assert.equal(routeProgress(50000, 60000, [0.5], 10000).fraction, 2 / 3);
  assert.equal(routeProgress(80000, 60000, [0.5], 10000).remainingMs, 0);
  assert.equal(
    +initialEstimate(100000, new Date(0)).arrival,
    Math.round(360000000 / env.TRUCK_SPEED_KPH),
  );
  const base = 60 * env.TRUCK_SPEED_FACTOR;
  const initial = initialEstimate(60000, new Date(0), 3600, 2);
  assert.equal(initial.estimatedKph, base);
  assert.equal(
    +initial.arrival,
    Math.round(216000000 / base + 120000 * env.ETA_STOP_MINUTES),
  );
  for (const duration of [0, -1, Infinity, 1, NaN])
    assert.equal(
      initialEstimate(60000, new Date(0), duration).estimatedKph,
      env.TRUCK_SPEED_KPH,
    );
  const due = env.ETA_INTERVAL_SECONDS * 1000;
  const estimateAt = (t) =>
    liveEstimate(
      60000,
      216000000 / base,
      line,
      [fix(0, 0), fix(t / 60, t)],
      60000 * env.ETA_STOP_MINUTES,
      false,
      initial,
    );
  assert.equal(+estimateAt(due - 1).arrival, +initial.arrival);
  const updated = estimateAt(due);
  assert.equal(+updated.at, due);
  assert.equal(updated.stopMinutes, env.ETA_STOP_MINUTES);
  assert.ok(
    Math.abs(updated.estimatedKph - (base + 0.6 * 60 + 0.4 * base) / 2) < 1e-7,
  );
  assert.equal(speed(fix(0, 0), fix(60000, 2000)).average, 0);
  assert.equal(speed(fix(0, 0), { ...fix(1000, 60000), lng: NaN }).average, 0);
  assert.equal(speed(fix(0, 0), { ...fix(1000, 60000), lat: 40 }).average, 0);
  assert.equal(speed(fix(0, 0), fix(1000, 0)).average, 0);
  assert.deepEqual(speed(fix(0, 0), fix(1000, 60000), fix(2000, 180000)), {
    current: 30,
    average: 40,
  });
  const stopped = liveEstimate(
    60000,
    216000000 / base,
    line,
    [fix(0, 0), fix(0, 60000)],
    0,
    true,
  );
  assert.equal(stopped.mode, 'stopped');
  assert.equal(stopped.currentKph, 0);
  assert.ok(Number.isFinite(+stopped.arrival));
  const realFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('unavailable', { status: 503 });
    await routeNext();
    assert.equal((await Tracked.findById(order._id)).routeState, 'retry');
    await Tracked.updateOne(
      { _id: order._id },
      { $set: { routeDue: new Date(0) } },
    );
    globalThis.fetch = async () => Response.json({ code: 'Ok', routes: [] });
    await routeNext();
    const failed = await Tracked.findById(order._id);
    assert.equal(failed.routeState, 'retry');
    assert.ok(failed.routeDue > Date.now());
    assert.equal(failed.estimate, undefined);
    await Tracked.updateOne(
      { _id: order._id },
      { $set: { routeDue: new Date(0) } },
    );
    if (process.env.LIVE_OSRM === '1') globalThis.fetch = realFetch;
    else {
      const { encode } =
        await import('./server/node_modules/@googlemaps/polyline-codec/dist/index.esm.js');
      globalThis.fetch = async (url) => {
        if (String(url).startsWith(env.OVERPASS_URL)) {
          assert.match(new URL(url).searchParams.get('data'), /city\|town/);
          return Response.json({
            elements: [
              {
                lat: 22.3072,
                lon: 73.1812,
                tags: { place: 'city', name: 'Vadodara' },
              },
              {
                lat: 21.1702,
                lon: 72.8311,
                tags: { place: 'city', name: 'Surat' },
              },
              {
                lat: 21.171,
                lon: 72.8311,
                tags: { place: 'town', name: 'SURAT' },
              },
              { lat: 20, lon: 80, tags: { place: 'city', name: 'Off route' } },
              {
                lat: 19.48,
                lon: 72.98,
                tags: { place: 'village', name: 'Village' },
              },
            ],
          });
        }
        assert.match(String(url), /route\/v1\/driving\/72\.878,19\.076;/);
        return Response.json({
          code: 'Ok',
          routes: [
            {
              distance: 530000,
              duration: 31800,
              geometry: encode(
                [
                  [19.076, 72.878],
                  [19.48, 72.98],
                  [21.1702, 72.8311],
                  [22.3072, 73.1812],
                  [23.02456, 72.586614],
                ],
                6,
              ),
              legs: [{ distance: 530000 }],
            },
          ],
        });
      };
    }
    await Promise.all([routeNext(), routeNext()]);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal((await Tracked.findById(order._id)).routeState, 'ready');
  assert.equal((await call(other, '/' + order._id + '/route')).status, 404);
  const road = await (await call(customer, '/' + order._id + '/route')).json();
  assert.ok(road.points.length > 4 && road.metres > 400000);
  console.log(
    'OSRM road geometry:',
    road.points.length,
    'points,',
    road.metres,
    'metres',
  );
  await customer.locator('.road-map .truck').waitFor();
  await admin.locator('.road-map .truck').waitFor();
  await admin.locator('.road-checkpoint').nth(2).waitFor();
  // Upgrade an old order containing only endpoints without another public request.
  const old = await Tracked.findById(order._id);
  await Tracked.updateOne(
    { _id: old._id },
    { $set: { cities: [old.cities[0], old.cities.at(-1)] } },
  );
  const { migrate } = await import('./server/dist/config/migrate.js');
  const { enrichTrip } =
    await import('./server/dist/modules/shipments/gps.worker.js');
  await migrate();
  await enrichTrip();
  const upgraded = await Tracked.findById(old._id);
  assert.ok(upgraded.cities.length >= 5);
  assert.equal(upgraded.cityDue, undefined);
  await customer.locator('.road-checkpoint').nth(2).waitFor();
  assert.equal(order.origin, 'Mumbai');
  assert.equal(order.destination, 'Ahmedabad');
  assert.equal(order.payment, 'COD');
  assert.equal(order.total, 4 * 280 + 245);
  assert.equal(order.lines.length, 2);
  assert.deepEqual(await (await call(other)).json(), []);
  assert.equal((await call(driver)).status, 403);
  assert.equal(
    (await call(customer, '/' + order._id, { action: 'reject' }, 'PATCH'))
      .status,
    403,
  );
  await admin
    .getByLabel('Delivery person')
    .selectOption({ label: 'Ravi Kumar' });
  await admin.locator('.journey[data-covered="0"]').waitFor();
  const preview = await Tracked.findById(order._id);
  assert.equal(
    preview.estimate.arrival - preview.estimate.at,
    Math.round(
      (preview.driveSeconds * 1000) / env.TRUCK_SPEED_FACTOR +
        60000 *
          preview.cities.slice(1, -1).filter((c) => !c.distanceMarker).length *
          env.ETA_STOP_MINUTES,
    ),
  );
  await button(admin, 'Accept and assign').click();
  await button(customer, 'Track shipment').click();
  await customer.locator('article .badge').getByText('Confirmed').waitFor();
  const id = await customer.locator('article code').innerText();
  assert.equal((await request(other)).status, 200);
  assert.ok(!(await (await request(other)).json()).some((s) => s._id === id));
  await driver.locator('aside button').filter({ hasText: id }).click();
  await driver.getByText('1 Paper Road, Ahmedabad 380001').waitFor();
  assert.equal(
    (await request(driver, '/' + id, { action: 'confirmDispatch' })).status,
    403,
  );
  assert.equal(
    (await request(driver, '/' + id, { action: 'transit' })).status,
    409,
  );
  await button(admin, 'Track shipment').click();
  for (const [action, stage] of [
    ['Start processing', 'Processing'],
    ['Mark ready for dispatch', 'Ready for Dispatch'],
    ['Confirm dispatch', 'Dispatched'],
  ]) {
    await button(admin, action).click();
    await customer
      .locator('article .badge')
      .getByText(stage, { exact: true })
      .waitFor({ timeout: 3500 });
  }
  assert.equal(
    (await request(admin, '/' + id, { action: 'confirmDispatch' })).status,
    409,
  );
  assert.equal(
    (await request(driver, '/' + id, { action: 'deliver' })).status,
    409,
  );
  await button(watcher, 'Live Fleet').click();
  const fleetMap = watcher.locator('.fleet-map');
  const vehicle = fleetMap.locator('.truck[title="' + id + '"]');
  await vehicle.waitFor();
  assert.equal(await fleetMap.locator('.truck').count(), 2);
  const routes = fleetMap.locator('.fleet-route');
  await routes.nth(1).waitFor();
  const layers = await routes.elementHandles();
  assert.equal(layers.length, 2);
  assert.notEqual(
    await layers[0].getAttribute('stroke'),
    await layers[1].getAttribute('stroke'),
  );
  await vehicle.locator('svg').waitFor();
  assert.match(
    await vehicle.locator('svg').evaluate((svg) => svg.style.transform),
    /^rotate\(-?\d+deg\)$/,
  );
  await vehicle.hover();
  await fleetMap.locator('.fleet-tip').getByText(id).waitFor();
  await vehicle.click();
  await fleetMap.getByText(/Simulated GPS/).waitFor();
  await fleetMap.locator('.fleet-route[stroke-width="6"]').waitFor();
  await fleetMap.locator('.fleet-route[stroke-opacity="0.23"]').waitFor();
  await fleetMap.getByText('Progress', { exact: true }).waitFor();
  assert.ok(
    await watcher.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const movement = customer.locator('.road-map .truck');
  await movement.waitFor();
  for (const page of [customer, driver]) {
    assert.equal((await request(page, '/simulation')).status, 403);
    assert.equal(
      (await request(page, '/simulation', { multiplier: 10, revision: 0 }))
        .status,
      403,
    );
  }
  assert.equal(
    (await request(admin, '/simulation', { multiplier: 200, revision: 0 }))
      .status,
    400,
  );
  const stop = startTracking();
  assert.equal(stop, startTracking());
  try {
    await customer
      .locator('article .badge')
      .getByText('In Transit')
      .waitFor({ timeout: 6500 });
    await customer.locator('.journey:not([data-covered="0"])').waitFor();
  } finally {
    stop();
  }
  const beforeChange = await Tracked.findById(order._id);
  await button(watcher, '10×').click();
  await customer.getByText(/10×.*Simulation running/).waitFor();
  const faster = await Tracked.findById(order._id);
  const settings = await (await request(admin, '/simulation')).json();
  assert.equal(settings.multiplier, 10);
  assert.equal(
    faster.simulationElapsedMs,
    settings.virtualMs -
      faster.simulationStart +
      (+faster.shipment.gps.at - Date.parse(settings.anchor)) * 10,
  );
  assert.ok(faster.estimate.demoEndsAt < beforeChange.estimate.demoEndsAt);
  assert.equal(+faster.estimate.arrival, +beforeChange.estimate.arrival);
  assert.ok(
    Math.abs(faster.estimate.currentKph - beforeChange.estimate.currentKph) <
      1e-5,
  );
  await button(watcher, 'Pause').click();
  await customer.getByText(/Simulation paused/).waitFor();
  const frozen = await Tracked.findById(order._id);
  assert.equal(frozen.estimate.paused, true);
  assert.equal(frozen.estimate.demoEndsAt, null);
  assert.equal(frozen.estimate.currentKph, 0);
  await advanceDue(new Date(Date.now() + 3600000));
  assert.equal(
    (await Tracked.findById(order._id)).simulationElapsedMs,
    frozen.simulationElapsedMs,
  );
  assert.equal(
    (await request(admin, '/simulation', { paused: false, revision: 0 }))
      .status,
    409,
  );
  await button(watcher, '100×').click();
  await customer.getByText(/100×.*Simulation paused/).waitFor();
  assert.equal(
    (await Tracked.findById(order._id)).simulationElapsedMs,
    frozen.simulationElapsedMs,
  );
  await button(watcher, 'Resume').click();
  await customer.getByText(/100×.*Simulation running/).waitFor();
  const paused = await Tracked.findById(order._id);
  assert.equal(paused.estimate.multiplier, 100);
  assert.equal(paused.estimate.paused, false);
  assert.ok(paused.estimate.demoEndsAt < frozen.estimate.arrival);
  assert.equal(+paused.simulationDeparture, +frozen.simulationDeparture);
  await watcher.clock.setFixedTime(new Date(Date.now() + 60000));
  await fleetMap.locator('.truck.stale').waitFor({ timeout: 5000 });
  await watcher.clock.setFixedTime(new Date());
  await fleetMap
    .locator('.truck.stale')
    .waitFor({ state: 'detached', timeout: 5000 });
  // Restart the scheduler with only persisted state. Race two updates at the same deadline.
  const { execFileSync } = await import('node:child_process');
  // A completely fresh worker process has no in-memory route or timer from dispatch.
  execFileSync(
    process.execPath,
    [
      '-e',
      `
    const mongoose=require('./server/node_modules/mongoose')
    const {initializeSocket}=require('./server/dist/config/socket')
    const {advanceDue}=require('./server/dist/modules/shipments/gps.worker')
    const io=initializeSocket(require('http').createServer())
    mongoose.connect(process.env.MONGODB_URI).then(()=>advanceDue(new Date(process.argv[1]))).finally(async()=>{await io.close();await mongoose.disconnect()})
  `,
      paused.nextFixAt.toISOString(),
    ],
    { timeout: 20000 },
  );
  const restarted = await Tracked.findById(order._id);
  assert.equal(restarted.shipment.gps.step, paused.shipment.gps.step + 1);
  const when = restarted.nextFixAt;
  await Promise.all([advanceDue(when), advanceDue(when)]);
  assert.equal(
    (await Tracked.findById(order._id)).shipment.gps.step,
    restarted.shipment.gps.step + 1,
  );
  const moving = (await Tracked.findById(order._id)).estimate;
  assert.equal(moving.mode, 'recent');
  assert.equal(
    restarted.simulationElapsedMs - paused.simulationElapsedMs,
    100 * env.GPS_INTERVAL_MS,
  );
  assert.equal(
    +moving.at,
    +paused.simulationDeparture +
      restarted.simulationElapsedMs +
      100 * env.GPS_INTERVAL_MS,
  );
  assert.ok(Math.abs(+moving.arrival - +paused.estimate.arrival) <= 1);
  assert.equal(+moving.demoEndsAt, +paused.estimate.demoEndsAt);
  assert.ok(
    Math.abs(
      moving.currentKph - (paused.roadMetres * 3600) / paused.simulationDriveMs,
    ) < 1e-6,
  );
  assert.ok(moving.coveredMetres > paused.estimate.coveredMetres);
  await customer
    .locator('.journey[data-covered="' + moving.coveredMetres + '"]')
    .waitFor({ timeout: 4000 });
  await fleetMap
    .locator(
      '.fleet-info[data-step="' + (restarted.shipment.gps.step + 1) + '"]',
    )
    .waitFor({ timeout: 4000 });
  const tick = new Date(when.getTime() + env.GPS_INTERVAL_MS);
  await advanceDue(tick);
  const row = await Tracked.findById(order._id);
  const e = row.estimate;
  assert.equal(+e.at, +row.shipment.gps.simulatedAt);
  assert.equal(+row.shipment.eta, +e.arrival);
  assert.equal(
    e.arrival - e.at,
    Math.round(
      (e.remainingMetres * 3600) / e.estimatedKph + e.stopMinutes * 60000,
    ),
  );
  for (const viewer of [customer, admin]) {
    await viewer
      .locator(
        '.journey[data-covered="' +
          e.coveredMetres +
          '"] time[datetime="' +
          e.at.toISOString() +
          '"]',
      )
      .waitFor({ timeout: 4000 });
  }
  await fleetMap
    .locator('[data-eta="' + e.arrival.toISOString() + '"]')
    .waitFor({ timeout: 4000 });
  for (const layer of layers)
    assert.ok(await layer.evaluate((node) => node.isConnected));
  // Catch up after a long outage. One fix crosses all remaining checkpoints.
  await advanceDue(new Date(+e.demoEndsAt + 1));
  const delivered = await Tracked.findById(order._id).select('+gpsLog');
  assert.equal(delivered.gpsLog.length, delivered.shipment.gps.step);
  assert.equal(delivered.shipment.gps.progress, 100);
  assert.equal(delivered.estimate.remainingMetres, 0);
  assert.equal(delivered.estimate.mode, 'arrived');
  assert.equal(delivered.shipment.status, 'Out for Delivery');
  assert.equal(
    delivered.shipment.history.some((h) => h.label === 'Delivered'),
    false,
  );
  await advanceDue(new Date(when.getTime() + 86400000));
  assert.equal(
    (await Tracked.findById(order._id)).shipment.status,
    'Out for Delivery',
  );
  for (const [page, status] of [
    [admin, 403],
    [customer, 403],
    [second, 404],
  ]) {
    assert.equal(
      (await request(page, '/' + id, { action: 'deliver' })).status,
      status,
    );
  }
  await customer.getByText(/Route complete\. Awaiting confirmation/).waitFor();
  await fleetMap.getByText(/Awaiting confirmation/).waitFor();
  await button(watcher, 'View Full Tracking').click();
  await watcher.locator('article code').filter({ hasText: id }).waitFor();
  await button(watcher, 'Live Fleet').click();
  await vehicle.waitFor();
  await button(driver, 'Confirm delivery').click();
  await vehicle.waitFor({ state: 'detached', timeout: 4000 });
  assert.equal(await fleetMap.locator('.truck').count(), 1);
  assert.equal(+delivered.shipment.eta, +delivered.estimate.at);
  assert.equal(delivered.nextFixAt, undefined);
  assert.ok(
    delivered.cities.every((c) => c.status === 'reached' && c.reachedAt),
  );
  assert.equal(delivered.cities.at(-1).progress, 1);
  if (process.env.LIVE_OSRM !== '1') {
    assert.deepEqual(
      delivered.cities.filter((c) => !c.distanceMarker).map((c) => c.name),
      ['Mumbai', 'Surat', 'Vadodara', 'Ahmedabad'],
    );
    assert.equal(delivered.cities.length, 9);
    assert.equal(await customer.locator('article .road-checkpoint').count(), 7);
    await customer
      .getByRole('list', { name: 'Route checkpoints' })
      .getByText('Surat')
      .waitFor({ timeout: 5000 });
  }
  assert.deepEqual(
    delivered.shipment.history
      .filter((h) => h.label.startsWith('Reached'))
      .map((h) => h.label),
    preview.cities.slice(1, -1).map((c) => 'Reached ' + c.name),
  );
  assert.deepEqual(
    [delivered.shipment.gps.lat, delivered.shipment.gps.lng],
    road.points.at(-1),
  );
  assert.equal(delivered.shipment.gps.progress, 100);
  await customer
    .locator('article .badge')
    .getByText('Delivered')
    .waitFor({ timeout: 3500 });
  await admin
    .locator('article .badge')
    .getByText('Delivered')
    .waitFor({ timeout: 3500 });
  assert.equal(await customer.locator('.lifecycle .done').count(), 8);
  assert.equal(
    (await request(driver, '/' + id, { action: 'deliver' })).status,
    409,
  );
  const confirmed = await Tracked.findById(order._id);
  assert.deepEqual(
    confirmed.shipment.history
      .filter((h) => h.label === 'Delivered')
      .map((h) => h.actor),
    [confirmed.shipment.driver],
  );
  await orders(admin).click();
  const after = (await read())[1];
  assert.equal(after.reserved, before.reserved);
  assert.equal(after.onHand, before.onHand - 4);
  assert.equal(after.demand.at(-1).quantity, before.demand.at(-1).quantity + 4);
  assert.equal(
    (await call(admin, '/catalog/A4-105', { price: 399 }, 'PATCH')).status,
    200,
  );
  const last = (await catalog()).find((p) => p.sku === 'A4-105');
  assert.equal(last.price, 399);
  const input = {
    contact: 'Alex',
    phone: '9876543210',
    address: '1 Paper Road, Mumbai',
    pin: '400001',
    payment: 'COD',
    requestId: crypto.randomUUID(),
    lines: [{ sku: last.sku, quantity: last.available, price: last.price }],
  };
  assert.equal(
    (await call(customer, '', { ...input, payment: 'Card' })).status,
    400,
  );
  assert.equal(
    (
      await call(customer, '', {
        ...input,
        lines: [{ ...input.lines[0], price: 1 }],
      })
    ).status,
    409,
  );
  await button(customer, 'Shop').click();
  const results = await Promise.all([
    call(customer, '', input),
    call(other, '', input),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  const winner = results[0].ok ? customer : other;
  const placed = await results.find((r) => r.ok).json();
  assert.equal((await (await call(winner, '', input)).json()).id, placed.id);
  await button(paper(105), 'Out of Stock').waitFor({ timeout: 3500 });
  assert.ok(await button(paper(105), 'Out of Stock').isDisabled());
  await button(admin, 'Reject').click();
  await button(admin, 'Confirm rejection').click();
  await button(paper(105), 'Add to cart').waitFor({ timeout: 3500 });
  assert.equal(
    (await catalog()).find((p) => p.sku === last.sku).available,
    last.available,
  );
  const example = (await catalog()).find((p) => p.sku === 'A4-75');
  const place = async (pin, quantity) =>
    call(customer, '', {
      ...input,
      requestId: crypto.randomUUID(),
      pin,
      address: '23 Industrial Road',
      lines: [{ sku: example.sku, price: example.price, quantity }],
    });
  assert.equal((await place('000000', 1)).status, 400);
  assert.equal((await place('380001', 99999)).status, 409);
  for (const [pin, quantity, origin] of [
    ['380001', 10, 'Mumbai'],
    ['380001', 351, 'Bengaluru'],
    ['600001', 10, 'Sriperumbudur'],
    ['560001', 10, 'Bengaluru'],
  ]) {
    const result = await place(pin, quantity);
    assert.equal(result.status, 201);
    const { id } = await result.json();
    const purchase = (await (await call(customer)).json()).find(
      (o) => o._id === id,
    );
    assert.equal(purchase.origin, origin);
    assert.equal(
      (await call(admin, '/' + id, { action: 'reject' }, 'PATCH')).status,
      200,
    );
  }
  const competing = await Promise.all([
    place('380001', 300),
    place('380001', 300),
  ]);
  assert.deepEqual(
    competing.map((r) => r.status),
    [201, 201],
  );
  const ids = await Promise.all(
    competing.map(async (r) => (await r.json()).id),
  );
  const concurrent = (await (await call(customer)).json()).filter((o) =>
    ids.includes(o._id),
  );
  assert.deepEqual(concurrent.map((o) => o.origin).sort(), [
    'Bengaluru',
    'Mumbai',
  ]);
  for (const id of ids)
    assert.equal(
      (await call(admin, '/' + id, { action: 'reject' }, 'PATCH')).status,
      200,
    );
  const regional = (
    await (await call(customer, '/catalog?pin=380001')).json()
  ).find((p) => p.sku === example.sku);
  assert.deepEqual(
    regional.supply.map((s) => s.available),
    [350, 2200],
  );
  await customer.setViewportSize({ width: 390, height: 844 });
  assert.ok(
    await customer.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  const { tripTests } = await import('./trip.test.mjs');
  await tripTests({
    url,
    admin,
    customer,
    driver,
    request,
    call,
    place,
    advanceDue,
    driverId: confirmed.shipment.driver,
    Order: Tracked,
    encode: polyline,
  });
  // Model a crash after the first item was reserved but before checkout committed.
  const { Order } =
    await import('./server/dist/modules/orders/orders.model.js');
  const { stock } =
    await import('./server/dist/modules/inventory/inventory.service.js');
  const { recoverOrders } =
    await import('./server/dist/modules/orders/orders.service.js');
  const interrupted = await Order.create({
    ...order,
    _id: 'PO-interrupted',
    operator: order.customer,
    state: 'Reserving',
    shipment: undefined,
  });
  const product = await stock(order.lines[0].sku);
  product.movements.push({
    site: order.origin,
    kind: 'reserve',
    quantity: order.lines[0].quantity,
    reference: interrupted._id,
    actor: order.customer,
  });
  await product.save();
  await recoverOrders();
  await recoverOrders();
  assert.equal((await Order.findById(interrupted._id)).state, 'Failed');
  assert.equal((await read())[1].reserved, before.reserved);
  console.log(
    'COD cart, role checks, price validation, live assignment, delivery, overselling and rejection passed',
  );
}
