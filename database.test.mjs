import assert from 'node:assert/strict';
export async function databaseTests({ url, admin, customer, mongoose, read }) {
  const call = async (page, path, method = 'GET', data) =>
    fetch(url + '/api/' + path, {
      method,
      body: JSON.stringify(data),
      headers: {
        Authorization:
          'Bearer ' + (await page.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
    });
  const { atomic } = await import('./server/dist/config/db.js');
  const { migrate } = await import('./server/dist/config/migrate.js');
  const { Product } =
    await import('./server/dist/modules/inventory/inventory.model.js');
  const { place } =
    await import('./server/dist/modules/orders/orders.service.js');
  const { Order } =
    await import('./server/dist/modules/orders/orders.model.js');
  const actor = await (await call(customer, 'auth/me')).json();
  assert.equal((await call(customer, 'users')).status, 403);
  assert.equal((await call(customer, 'products')).status, 403);
  assert.equal((await (await call(admin, 'warehouses')).json()).length, 3);
  const created = await call(admin, 'drivers', 'POST', {
    email: 'extra@dunder.test',
    name: 'Driver Test',
    password: crypto.randomUUID(),
  });
  assert.equal(created.status, 200);
  const driver = await created.json();
  assert.ok(!driver.password);
  assert.equal(
    (
      await call(admin, 'drivers/' + driver._id, 'PATCH', {
        driver: { available: false },
      })
    ).status,
    200,
  );
  assert.equal(
    (await call(admin, 'drivers/' + driver._id, 'DELETE')).status,
    200,
  );
  assert.equal(
    (
      await call(admin, 'products', 'POST', {
        gsm: 125,
        size: 'A5',
        price: 500,
      })
    ).status,
    200,
  );
  const path = 'inventory/A5-125/Mumbai';
  const change = { onHand: 20, version: 0, requestId: crypto.randomUUID() };
  assert.equal((await call(admin, path, 'PATCH', change)).status, 200);
  assert.equal((await call(admin, path, 'PATCH', change)).status, 409);
  assert.equal((await call(admin, 'products/A5-125', 'DELETE')).status, 409);
  assert.equal(
    (
      await call(admin, path, 'DELETE', {
        version: 1,
        requestId: crypto.randomUUID(),
      })
    ).status,
    200,
  );
  assert.equal((await call(admin, 'products/A5-125', 'DELETE')).status, 200);
  const lines = [
    { sku: 'A4-80', quantity: 3, price: 280 },
    { sku: 'A4-70', quantity: 2, price: 245 },
  ];
  const body = {
    contact: 'Rollback Test',
    address: '1 Paper Road, Mumbai',
    phone: '9876543210',
    pin: '400001',
    requestId: crypto.randomUUID(),
    payment: 'COD',
    lines,
  };
  const balances = async () =>
    Promise.all(
      lines.map(async (l) =>
        (await Product.findById(l.sku)).inventory.map((r) => r.available),
      ),
    );
  const before = await balances();
  const count = await Order.countDocuments();
  assert.equal(
    (await call(customer, 'cart', 'PUT', { items: { 'A4-80': 3, 'A4-70': 2 } }))
      .status,
    200,
  );
  await assert.rejects(
    atomic(async () => {
      await place(actor, body);
      throw Error('forced rollback');
    }),
    /forced rollback/,
  );
  assert.deepEqual(await balances(), before);
  assert.equal(await Order.countDocuments(), count);
  assert.equal((await (await call(customer, 'cart')).json()).items['A4-80'], 3);
  const placed = await call(customer, 'orders', 'POST', body);
  assert.equal(placed.status, 201);
  const { id } = await placed.json();
  assert.deepEqual((await (await call(customer, 'cart')).json()).items, {});
  assert.equal((await call(customer, 'orders/' + id, 'DELETE')).status, 200);
  assert.equal((await call(customer, 'orders/' + id, 'DELETE')).status, 409);
  assert.deepEqual(await balances(), before);
  const record = await Product.findById('A4-80');
  const movements = record.movements.length;
  await Product.collection.updateOne(
    { _id: 'A4-80' },
    { $unset: { inventory: 1, price: 1 } },
  );
  await migrate();
  await migrate();
  assert.deepEqual(await balances(), before);
  assert.equal((await Product.findById('A4-80')).movements.length, movements);
  await mongoose.disconnect();
  await mongoose.connect(process.env.MONGODB_URI);
  assert.equal((await read())[1].price, 280);
  assert.equal((await Order.findById(id)).state, 'Cancelled');
  console.log(
    'CRUD, cart persistence, transaction rollback, cancellation, idempotent migration and reconnect passed',
  );
}
