import assert from 'node:assert/strict';
export async function tripTests({
  url,
  admin,
  customer,
  driver,
  request,
  call,
  place,
  advanceDue,
  driverId,
  Order,
  encode,
}) {
  const { insertStops, stop, checkDetour, checkDeadlines, checkCapacity } =
    await import('./server/dist/modules/shipments/trip.plan.js');
  const { Trip } =
    await import('./server/dist/modules/shipments/trip.service.js');
  const here = [19.076, 72.878],
    point = (x) => [here[0], here[1] + x],
    road = encode([here, point(1)], 6);
  const { cityPlan, checkpointCount, placesFor, reachCities } =
    await import('./server/dist/modules/shipments/cities.js');
  assert.deepEqual(
    [99, 100, 175, 250, 400, 500, 1000, 2500].map((k) =>
      checkpointCount(k * 1000),
    ),
    [5, 5, 6, 7, 8, 9, 13, 17],
  );
  const originalFetch = globalThis.fetch;
  let lookups = 0;
  try {
    globalThis.fetch = async () => {
      lookups++;
      return new Response('', { status: 503 });
    };
    const fallback = await placesFor(road, 100000);
    assert.deepEqual(fallback, []);
    await placesFor(road, 100000);
    assert.equal(lookups, 1);
    const cachedRoad = encode([here, point(1.2)], 6);
    const failed = globalThis.fetch;
    globalThis.fetch = async () =>
      Response.json({
        elements: [
          {
            lat: here[0],
            lon: here[1] + 0.55,
            tags: { place: 'town', name: 'Near' },
          },
        ],
      });
    const saved = await placesFor(cachedRoad, 120000);
    assert.equal(saved[0].name, 'Near');
    const { createHash } = await import('node:crypto');
    await Order.db
      .model('RoadPlaces')
      .updateOne(
        { _id: createHash('sha256').update(cachedRoad).digest('hex') },
        { $set: { refreshAt: new Date(0) } },
      );
    globalThis.fetch = failed;
    assert.deepEqual(await placesFor(cachedRoad, 120000), saved);
    assert.equal(lookups, 2);
    const cities = cityPlan(road, 100000, 'Origin', 'Destination', fallback);
    assert.equal(cities.length, 5);
    assert.ok(cities.slice(1, -1).every((c) => c.distanceMarker));
    for (const km of [2, 120, 280, 650, 1250]) {
      const points = cityPlan(road, km * 1000, 'Origin', 'Destination');
      assert.equal(points.length, checkpointCount(km * 1000));
      assert.ok(
        points.length >= 5 &&
          points.every((p, i) => !i || p.metres > points[i - 1].metres),
      );
    }
    const plan = cityPlan(road, 100000, 'Origin', 'Destination', [
      { name: 'Near', fraction: 0.39, score: 4 },
    ]);
    reachCities(plan, 38999, new Date(), false);
    assert.equal(plan.find((c) => c.name === 'Near').status, 'pending');
    assert.deepEqual(reachCities(plan, 39000, new Date(), false), [
      'Reached Near',
    ]);
    assert.deepEqual(reachCities(plan, 39000, new Date(), false), []);
    assert.equal(plan.at(-1).status, 'pending');
  } finally {
    globalThis.fetch = originalFetch;
  }
  const end = { ...stop('drop', 'a', 'End', point(1)), metres: 100000 };
  const add = (a, b) =>
    insertStops(
      road,
      100000,
      30000,
      [end],
      stop('pickup', 'b', 'Warehouse', point(a)),
      stop('drop', 'b', 'Town', point(b)),
    );
  assert.deepEqual(
    add(0.4, 0.6).map((s) => s.kind),
    ['pickup', 'drop', 'drop'],
  );
  assert.deepEqual(
    add(0.4, 1.4).map((s) => [s.kind, s.key]),
    [
      ['pickup', 'b'],
      ['drop', 'a'],
      ['drop', 'b'],
    ],
  );
  assert.deepEqual(
    add(1, 1.4).map((s) => [s.kind, s.key]),
    [
      ['drop', 'a'],
      ['pickup', 'b'],
      ['drop', 'b'],
    ],
  );
  assert.throws(() => add(1.2, 1.4), /Pickup is beyond/);
  assert.throws(() => add(0.1, 0.6), /Pickup already passed/);
  assert.throws(() => add(0.4, 0.2), /Delivery stop already passed/);
  assert.throws(() => add(0.7, 0.5), /after the delivery/);
  assert.throws(() => checkDetour(15001, 1000), /Added detour/);
  assert.throws(() => checkDetour(10, 1800001), /minutes/);
  assert.throws(
    () =>
      checkCapacity(
        add(0.4, 0.6),
        new Map([
          ['a', 8],
          ['b', 5],
        ]),
        10,
      ),
    /capacity/,
  );
  assert.throws(
    () =>
      checkDeadlines(
        [{ ...end, ms: 10000 }],
        new Map([['a', new Date(5000)]]),
        0,
        '',
      ),
    /deadline/,
  );
  const create = async (x, y = 0) => {
    const response = await place('400001', 1);
    assert.equal(response.status, 201);
    const { id } = await response.json();
    const dropoff = [here[0] + y, here[1] + x];
    await Order.updateOne(
      { _id: id },
      {
        $set: {
          destination: 'Town ' + x,
          dropoff,
          pickup: here,
          routeState: 'ready',
          road: encode([here, dropoff], 6),
          roadMetres: x * 100000,
          driveSeconds: x * 7200,
        },
        $unset: { routeDue: 1 },
      },
    );
    return id;
  };
  const accept = (id) =>
    call(admin, '/' + id, { action: 'accept', driver: driverId }, 'PATCH');
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, ...args) => {
    if (!String(url).includes('/route/v1/driving/')) return orig(url, ...args);
    const coords = String(url)
      .split('driving/')[1]
      .split('?')[0]
      .split(';')
      .map((p) => p.split(',').map(Number).reverse());
    const legs = coords.slice(1).map((p, i) => {
      const distance =
        Math.hypot(p[0] - coords[i][0], p[1] - coords[i][1]) * 100000;
      return { distance, duration: distance * 0.072 };
    });
    const distance = legs.reduce((sum, l) => sum + l.distance, 0);
    return Response.json({
      code: 'Ok',
      routes: [
        {
          distance,
          duration: distance * 0.072,
          geometry: encode(coords, 6),
          legs,
        },
      ],
    });
  };
  try {
    const distant = await create(1),
      near = await create(0.5),
      off = await create(0.6, 0.6);
    const results = await Promise.all([accept(distant), accept(off)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const winner = results[0].ok ? distant : off;
    if (winner === off) {
      assert.equal(
        (await call(admin, '/' + off, undefined, 'DELETE')).status,
        200,
      );
      assert.equal((await accept(distant)).status, 200);
    } else {
      assert.match((await results[1].json()).error, /detour/);
      assert.equal(
        (await call(admin, '/' + off, undefined, 'DELETE')).status,
        200,
      );
    }
    const tooSoon = await call(
      admin,
      '/' + near,
      {
        action: 'accept',
        driver: driverId,
        deadline: new Date(Date.now() + 60000).toISOString(),
      },
      'PATCH',
    );
    assert.equal(tooSoon.status, 409);
    assert.match((await tooSoon.json()).error, /deadline/);
    const mock = globalThis.fetch;
    globalThis.fetch = (url, ...args) =>
      String(url).includes('/route/v1/driving/')
        ? Promise.resolve(new Response('', { status: 503 }))
        : mock(url, ...args);
    try {
      assert.equal((await accept(near)).status, 503);
    } finally {
      globalThis.fetch = mock;
    }
    assert.equal((await Order.findById(near)).state, 'Pending');
    const tower = async (path, body) =>
      fetch(url + '/api/tower/' + path, {
        method: 'POST',
        headers: {
          Authorization:
            'Bearer ' + (await admin.evaluate(() => sessionStorage.token)),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    const input = { order: near };
    const preview = await tower('preview', {
      input,
      changes: { unavailable: [driverId] },
    });
    assert.equal(preview.status, 200);
    const { baseline, scenario } = await preview.json();
    assert.equal(
      baseline.routing.best?.driver,
      driverId,
      JSON.stringify(baseline.routing.blocked),
    );
    assert.deepEqual(baseline.routing.best.shared, [distant]);
    assert.ok(!scenario.routing.plans.some((p) => p.driver === driverId));
    assert.equal((await Order.findById(near)).state, 'Pending');
    const approve = {
      action: 'approve',
      key: baseline.routing.best.key,
      input,
      id: crypto.randomUUID(),
      reason: 'Compatible drop',
    };
    const accepted = await tower('decision', approve);
    assert.equal((await tower('decision', approve)).status, 409);
    assert.equal(accepted.status, 200, await accepted.text());
    const shipment = async (id) => (await Order.findById(id)).shipment;
    const one = await shipment(distant),
      two = await shipment(near);
    assert.equal(one.tripId, two.tripId);
    assert.ok(one.tripId);
    assert.ok(two.eta < one.eta);
    const { enrichTrip } =
      await import('./server/dist/modules/shipments/gps.worker.js');
    const mockRoad = globalThis.fetch;
    try {
      globalThis.fetch = async () =>
        Response.json({
          elements: [
            {
              lat: here[0],
              lon: here[1] + 0.63,
              tags: { name: 'Intermediate', place: 'city' },
            },
          ],
        });
      await enrichTrip();
      await enrichTrip();
      assert.ok(
        (await Order.findById(distant)).cities.some(
          (c) => c.name === 'Intermediate',
        ),
      );
      assert.equal((await Order.findById(near)).cities.length, 5);
    } finally {
      globalThis.fetch = mockRoad;
    }
    const itinerary = driver.getByRole('region', { name: 'Driver itinerary' });
    const pick = async (id) => {
      await itinerary
        .getByRole('button', { name: 'Open ' + id })
        .first()
        .click({ timeout: 5000 });
      await driver
        .getByRole('button', { name: 'Confirm pickup' })
        .click({ timeout: 5000 });
      await driver
        .locator('article')
        .getByText(/Pickup confirmed at/)
        .first()
        .waitFor({ timeout: 5000 });
    };
    for (const item of [one, two]) {
      for (const action of ['process', 'ready']) {
        const r = await request(admin, '/' + item._id, { action });
        assert.equal(r.status, 200, action + (await r.text()));
      }
    }
    const first = (await shipment(distant)).itinerary.some(
      (t) => t.atStop && t.own,
    )
      ? one
      : two;
    await pick(first._id);
    await pick(first === one ? two._id : one._id);
    assert.equal(
      await Order.countDocuments({
        'shipment.tripId': one.tripId,
        nextFixAt: { $exists: true },
      }),
      0,
    );
    assert.equal(await Trip.countDocuments(), 1);
    const fleet = await (await request(admin, '/fleet')).json();
    assert.equal(fleet.filter((t) => t.tripId === one.tripId).length, 1);
    await admin.getByRole('button', { name: 'Live Fleet' }).click();
    await admin
      .locator('.fleet-card')
      .filter({ hasText: 'Shared trip' })
      .click();
    await admin
      .locator('.fleet-info')
      .getByText(/Deliver .*Town 0.5/)
      .waitFor();
    await admin.getByText('View Full Tracking').click();
    await admin.getByText('Shared trip stops').waitFor();
    await admin
      .locator('.leaflet-overlay-pane circle,.leaflet-overlay-pane path')
      .nth(3)
      .waitFor();
    const tick = new Date(Date.now() + 3600000);
    await Promise.all([advanceDue(tick), advanceDue(tick)]);
    assert.equal((await shipment(near)).gps.progress, 100);
    assert.equal((await Order.findById(near)).cities.at(-1).status, 'reached');
    assert.equal(
      (await Order.findById(distant)).cities.at(-1).status,
      'pending',
    );
    assert.ok((await shipment(distant)).gps.progress < 100);
    const confirm = (s) => request(driver, '/' + s._id, { action: 'deliver' });
    assert.equal((await confirm(one)).status, 409);
    assert.equal((await confirm(two)).status, 200);
    await advanceDue(new Date(+tick + 3600000));
    assert.equal((await confirm(one)).status, 200);
    assert.equal((await Order.findById(distant)).cities[1].status, 'reached');
    assert.equal(await Trip.countDocuments(), 0);
    // Start a solo route, then add a different warehouse ahead of the moving truck.
    const solo = await create(1);
    assert.equal((await accept(solo)).status, 200);
    const original = await shipment(solo);
    for (const action of ['process', 'ready', 'confirmDispatch'])
      assert.equal(
        (await request(admin, '/' + original._id, { action })).status,
        200,
      );
    const started = await Order.findById(solo);
    await advanceDue(new Date(+started.nextFixAt + 10000));
    const enroute = await create(0.75);
    const blocked = await accept(enroute);
    assert.equal(blocked.status, 409);
    assert.match((await blocked.json()).error, /Pickup already passed/);
    await Order.updateOne({ _id: enroute }, { $set: { pickup: point(0.4) } });
    const joined = await accept(enroute);
    assert.equal(joined.status, 200, await joined.text());
    const added = await shipment(enroute);
    const attempt = (action) => request(admin, '/' + added._id, { action });
    for (const action of ['process', 'ready'])
      assert.equal((await attempt(action)).status, 200);
    const { Product } =
      await import('./server/dist/modules/inventory/inventory.model.js');
    const balance = async () =>
      (await Product.findById('A4-75')).inventory.find(
        (i) => i.site === 'Mumbai',
      ).onHand;
    const before = await balance();
    assert.equal((await attempt('confirmDispatch')).status, 409);
    const collect = (page) =>
      request(page, '/' + added._id, { action: 'pickup' });
    assert.equal((await collect(customer)).status, 403);
    assert.equal((await collect(driver)).status, 409);
    assert.equal(await balance(), before);
    await advanceDue(new Date(Date.now() + 3600000));
    await pick(added._id);
    assert.equal((await collect(driver)).status, 409);
    assert.equal(await balance(), before - 1);
    await advanceDue(new Date(Date.now() + 7200000));
    assert.equal((await confirm(added)).status, 200);
    await advanceDue(new Date(Date.now() + 10800000));
    assert.equal((await confirm(original)).status, 200);
    const a = await create(1),
      b = await create(0.65);
    assert.equal((await accept(a)).status, 200);
    assert.equal((await accept(b)).status, 200);
    assert.equal((await call(admin, '/' + b, undefined, 'DELETE')).status, 200);
    assert.equal(
      (await shipment(a)).itinerary.filter((s) => s.kind === 'drop').length,
      1,
    );
    assert.equal((await call(admin, '/' + a, undefined, 'DELETE')).status, 200);
    assert.equal(await Trip.countDocuments(), 0);
    const nearFirst = await create(0.5),
      farSecond = await create(1),
      offExtended = await create(1.2, 0.5);
    assert.equal((await accept(nearFirst)).status, 200);
    const extendedJoin = await accept(farSecond);
    assert.equal(extendedJoin.status, 200, await extendedJoin.text());
    const offReject = await accept(offExtended);
    assert.equal(offReject.status, 409);
    assert.match((await offReject.json()).error, /detour/);
    assert.equal(
      (await call(admin, '/' + offExtended, undefined, 'DELETE')).status,
      200,
    );
    const firstShip = await shipment(nearFirst),
      secondShip = await shipment(farSecond);
    assert.equal(firstShip.tripId, secondShip.tripId);
    assert.ok(secondShip.eta > firstShip.eta);
    assert.deepEqual(
      secondShip.itinerary.filter((s) => s.kind === 'drop').map((s) => s.label),
      ['Town 0.5', 'Town 1'],
    );
    assert.equal(
      (await call(admin, '/' + farSecond, undefined, 'DELETE')).status,
      200,
    );
    assert.equal(
      (await call(admin, '/' + nearFirst, undefined, 'DELETE')).status,
      200,
    );
    assert.equal(await Trip.countDocuments(), 0);
    console.log(
      'Driver contention, pickup order, detour limits, capacity, deadlines, shared GPS and separate handoffs passed',
    );
  } finally {
    globalThis.fetch = orig;
  }
}
