import assert from 'node:assert/strict';
export async function testMill({ url, admin, customer, driver }) {
  const token = (p) => p.evaluate(() => sessionStorage.token);
  const auth = await token(admin);
  const path = url + '/api/procurement';
  const headers = (t = auth) => ({
    Authorization: 'Bearer ' + t,
    'Content-Type': 'application/json',
  });
  const snapshot = async (args = '') => {
    const r = await fetch(path + args, { headers: headers() });
    assert.equal(r.status, 200);
    return r.json();
  };
  const post = async (command, status = 200, key = crypto.randomUUID()) => {
    const r = await fetch(path, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify({ key, command }),
    });
    const body = await r.json();
    assert.equal(r.status, status, JSON.stringify([command, body]));
    return body.id;
  };
  for (const p of [customer, driver]) {
    const h = headers(await token(p));
    assert.equal((await fetch(path, { headers: h })).status, 403);
    assert.equal(
      (await fetch(path, { method: 'POST', headers: h, body: '{}' })).status,
      403,
    );
  }
  const btn = (name) => admin.getByRole('button', { name, exact: true });
  await btn('Procurement').click();
  await btn('Materials').click();
  await btn('New raw material').click();
  const dialog = admin.getByRole('dialog');
  await dialog.getByLabel('Material name').fill('Pulp test');
  await dialog.getByLabel('Minimum per warehouse').fill('20');
  await dialog.getByLabel(/Unit price/).fill('25');
  await dialog.getByText('Confirm', { exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  const d = await snapshot();
  assert.equal(d.synthetic, false);
  assert.equal(d.model, null);
  const material = d.materials[0]._id;
  const site = 'Bengaluru';
  const supplier = await post({
    action: 'supplier',
    name: 'Kraft Works',
    email: 'kraft@example.org',
    address: 'Plot 14',
    contact: 'Desk',
    phone: '9900000000',
    offers: [{ material, lead: 3, minimum: 10, available: 200, price: 2500 }],
  });
  const draft = {
    action: 'draft',
    supplier,
    material,
    site,
    price: 2500,
    quantity: 100,
    due: new Date(Date.now() + 864000000).toISOString(),
  };
  await post({ ...draft, quantity: 2 }, 409);
  const id = await post(draft);
  const get = async () => (await snapshot('?search=' + id)).orders[0];
  assert.equal((await get()).risk.method, 'Rule-based estimate');
  const receive = { action: 'receive', id, reference: 'note-1', received: 60 };
  await post(receive, 409);
  await post({ ...draft, id, version: 0, price: 2400 });
  await post({ action: 'approve', id, version: 0 }, 409);
  await post({ action: 'approve', id, version: 1 });
  const key = crypto.randomUUID();
  await post(receive, 200, key);
  await post(receive, 200, key);
  await post({ ...receive, received: 20 }, 409);
  const balance = async () => (await snapshot()).materials[0].bins[0];
  assert.equal((await balance()).onHand, 0);
  const inspect = {
    action: 'inspect',
    id,
    receipt: (await get()).receipts[0]._id,
    accepted: 55,
    rejected: 4,
    damaged: 1,
  };
  await post({ ...inspect, accepted: 60 }, 409);
  const race = async (cmd) => {
    const results = await Promise.all(
      [1, 2].map(() =>
        fetch(path, {
          method: 'POST',
          headers: headers(),
          body: JSON.stringify({ key: crypto.randomUUID(), command: cmd }),
        }),
      ),
    );
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  };
  await race(inspect);
  assert.equal((await balance()).onHand, 55);
  await race({ ...receive, reference: 'note-2', received: 40 });
  await post({
    ...inspect,
    receipt: (await get()).receipts[1]._id,
    accepted: 40,
    rejected: 0,
    damaged: 0,
  });
  const closed = await get();
  assert.equal(closed.status, 'Closed');
  assert.equal(closed.outstanding, 95 * 2400);
  const pay = { action: 'pay', id, amount: 120000, reference: 'bank-1' };
  await post(pay);
  await post(pay, 409);
  await post({ ...pay, reference: 'bank-2' }, 409);
  const scored = await snapshot('?quantity=50');
  assert.equal(scored.suppliers[0].score.quality, 95);
  assert.equal(scored.suppliers[0].score.total, 98.5);
  assert.equal(scored.qualified[0].supplier, supplier);
  assert.equal(scored.summary.outstanding, 108000);
  const sku = 'A4-75';
  const qty = async () =>
    (await snapshot()).products.find((p) => p.sku === sku).available;
  const initial = await qty();
  const line = { material, quantity: 2 };
  await post({ action: 'formula', sku, inputs: [line] });
  const reserve = { action: 'reserve', sku, version: 0, quantity: 40 };
  await race(reserve);
  const batch = (await snapshot()).batches[0]._id;
  assert.equal((await balance()).reserved, 80);
  await post(
    { action: 'adjust', site, material, delta: -16, reason: 'test' },
    409,
  );
  await post(
    { action: 'complete', id: batch, waste: [{ material, quantity: 16 }] },
    409,
  );
  assert.equal((await balance()).reserved, 80);
  await race({ action: 'complete', id: batch, waste: [line] });
  assert.equal(await qty(), initial + 40);
  assert.equal((await balance()).onHand, 13);
  const release = await post({ ...reserve, quantity: 1 });
  await post({ action: 'release', id: release });
  assert.equal((await balance()).reserved, 0);
  const cancelled = await post(draft);
  await post({
    action: 'cancel',
    id: cancelled,
    version: 0,
    reason: 'No longer needed',
  });
  await post(
    {
      action: 'directory',
      id: supplier,
      type: 'supplier',
      state: 'delete',
      version: (await snapshot()).suppliers[0].__v,
    },
    409,
  );
  const hold = await post({
    action: 'hold',
    site,
    quantity: 6,
    reason: 'Sample',
    material,
  });
  assert.equal((await balance()).reserved, 6);
  await race({ action: 'unhold', id: hold });
  assert.equal((await balance()).reserved, 0);
  const partial = await post({ ...draft, quantity: 20 });
  await post({ action: 'approve', id: partial, version: 0 });
  await post({ ...receive, id: partial, received: 10 });
  const shortOrder = async () =>
    (await snapshot('?search=' + partial)).orders[0];
  await post({
    ...inspect,
    id: partial,
    receipt: (await shortOrder()).receipts[0]._id,
    accepted: 10,
    damaged: 0,
    rejected: 0,
  });
  await post({
    action: 'closeShort',
    id: partial,
    version: (await shortOrder()).__v,
    reason: 'Vendor cannot fill remainder',
  });
  assert.equal((await snapshot()).suppliers[0].score.fulfillment, 75);
  await btn('Purchase orders').click();
  await admin
    .getByText('Kraft Works · Pulp test', { exact: true })
    .first()
    .waitFor();
  await btn('Scorecard').click();
  await admin.getByText(/Fulfillment 75%/).waitFor();
  await admin.setViewportSize({ width: 390, height: 850 });
  assert.ok(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await admin.setViewportSize({ width: 1280, height: 850 });
  console.log(
    'Procurement RBAC, drafts, inspections, payments, supplier scores, duplicate races, manufacturing rollback and live dashboard passed',
  );
}
