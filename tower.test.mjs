import assert from 'node:assert/strict';
export async function towerTests({
  url,
  admin,
  customer,
  driver,
  inventory,
  read,
}) {
  const call = async (page, path = '', body) =>
    fetch(url + '/api/tower' + path, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization:
          'Bearer ' + (await page.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });
  for (const p of [customer, driver]) {
    assert.equal((await call(p)).status, 403);
    assert.equal((await call(p, '/decision', {})).status, 403);
  }
  const fetchState = async () => (await call(admin)).json();
  const state = await fetchState();
  assert.equal(state.capacity.length, 3);
  const { baseline, scenario } = await (
    await call(admin, '/preview', {
      changes: { shortage: 'Bengaluru', demand: 100, delay: 10 },
    })
  ).json();
  assert.ok(
    scenario.rows
      .filter((r) => r.site === 'Bengaluru')
      .every((r) => r.available === 0),
  );
  assert.deepEqual(baseline.rows, state.rows);
  assert.deepEqual((await fetchState()).rows, state.rows);
  const capacity = async (w, limit) =>
    call(admin, '/decision', {
      action: 'capacity',
      site: w.site,
      limit,
      revision: w.revision,
      id: crypto.randomUUID(),
      reason: 'Space check',
    });
  const w = state.capacity.find((w) => w.site === 'Bengaluru');
  assert.equal((await capacity(w, 1)).status, 409);
  assert.equal(
    (await capacity(w, Math.ceil(w.occupied + w.incoming))).status,
    200,
  );

  const mill = async () =>
    fetch(url + '/api/procurement', {
      method: 'POST',
      headers: {
        Authorization:
          'Bearer ' + (await admin.evaluate(() => sessionStorage.token)),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        key: crypto.randomUUID(),
        command: { action: 'reserve', sku: 'A4-75', quantity: 3, version: 0 },
      }),
    });
  const noSpace = await mill();
  assert.equal(noSpace.status, 409);
  assert.match((await noSpace.json()).error, /capacity exceeded/);
  assert.equal((await fetchState()).batches, state.batches);
  const before = (await read())[0];
  assert.equal(
    (
      await inventory(admin, {
        action: 'supply',
        quantity: 5,
        requestId: crypto.randomUUID(),
        sku: before.sku,
        site: before.site,
        version: before.version,
      })
    ).status,
    409,
  );
  assert.equal((await read())[0].onHand, before.onHand);
  assert.equal(
    (
      await capacity(
        (await fetchState()).capacity.find((x) => x.site === w.site),
        w.limit,
      )
    ).status,
    200,
  );

  await admin.getByRole('button', { name: 'Control Tower' }).click();
  await admin.getByText('Warehouse capacity', { exact: true }).waitFor();
  await admin.getByRole('button', { name: 'Planner', exact: true }).click();
  await admin.getByLabel('Demand increase (%)').fill('60');
  await admin.getByRole('button', { name: 'Compare plans' }).click();
  await admin.getByText('What-if', { exact: true }).waitFor();
  await admin.getByRole('button', { name: 'Reset', exact: true }).click();
  await admin.getByRole('button', { name: 'Stock & actions' }).click();
  await admin.setViewportSize({ width: 390, height: 850 });
  assert.ok(
    await admin.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await admin.setViewportSize({ width: 1280, height: 850 });
  const procure = state.rows.find(
    (r) => r.site === 'Mumbai' && r.plan?.kind === 'Procure',
  );
  assert.ok(procure);
  const vote = (plan, action) =>
    call(admin, '/decision', {
      id: crypto.randomUUID(),
      action,
      key: plan.key,
      reason: 'Controlled stock test',
    });
  const approvals = await Promise.all([
    vote(procure.plan, 'approve'),
    vote(procure.plan, 'approve'),
  ]);
  assert.deepEqual(approvals.map((r) => r.status).sort(), [200, 409]);
  const updated = await fetchState();
  const material = updated.rows.find(
    (r) => r.site === 'Mumbai' && r.name === procure.name,
  );
  assert.equal(material.incoming, procure.plan.quantity);
  assert.equal(material.plan, null);
  assert.equal(updated.open, state.open + 1);
  const other = updated.rows.find(
    (r) => r.site === 'Sriperumbudur' && r.plan?.kind === 'Procure',
  );
  assert.ok(other);
  const conflict = await Promise.all([
    vote(other.plan, 'approve'),
    vote(other.plan, 'reject'),
  ]);
  assert.deepEqual(conflict.map((r) => r.status).sort(), [200, 409]);
  const after = await fetchState();
  assert.equal(after.history.filter((h) => h.key === other.plan.key).length, 1);
  assert.equal(after.open, updated.open + Number(conflict[0].ok));
  await admin.getByRole('button', { name: 'Shipments', exact: true }).click();
  const { savings } = await import('./server/dist/modules/tower/planner.js');
  assert.equal(
    savings(
      { km: 10, minutes: 20, trips: 1, cost: 100 },
      { km: 4, minutes: 8, trips: 0, cost: 50 },
    ).km.percent,
    60,
  );
  console.log(
    'Control tower scenario isolation, RBAC, capacity rollback and savings passed',
  );
}
