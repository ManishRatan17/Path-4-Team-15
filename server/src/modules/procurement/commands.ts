import { log } from '../tower/audit.js';
import { checkSpace } from '../tower/capacity.js';
import { randomUUID, createHash } from 'node:crypto';
import { z } from 'zod';
import { atomic } from '../../config/db.js';
import { Failure } from '../../common/failure.js';
import { sites, type Site } from '../inventory/inventory.schema.js';
import { stock } from '../inventory/inventory.service.js';
import { totals, demoName } from './models.js';
import { primary, type Store } from './store.js';

const id = z.string().trim().min(1).max(80);
const count = z.number().int().min(0).max(10000000);
const positive = count.min(1);
const site = z.enum(sites);
const reference = z
  .string()
  .trim()
  .min(2)
  .max(80)
  .transform((s) => s.toUpperCase());
const edit = { id: id.optional(), version: count.optional() };
const offer = z
  .object({
    material: id,
    price: positive,
    lead: positive.max(365),
    minimum: positive,
    available: count,
  })
  .strict();
const input = z.object({ material: id, quantity: positive }).strict();
const purchase = {
  supplier: id,
  material: id,
  site,
  quantity: positive,
  price: positive,
  due: z.string().datetime(),
};
const schema = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('hold'),
      material: id,
      site,
      quantity: positive,
      reason: id,
    })
    .strict(),
  z.object({ action: z.literal('unhold'), id }).strict(),
  z
    .object({
      action: z.literal('supplier'),
      ...edit,
      name: id,
      contact: id,
      address: z.string().trim().min(3).max(240),
      email: z.string().email().max(160),
      phone: z.string().regex(/^[+\d][\d ()-]{6,22}$/),
      offers: z.array(offer).max(50),
    })
    .strict(),
  z
    .object({
      action: z.literal('material'),
      ...edit,
      name: id,
      unit: z.enum(['kg', 'g', 'L', 'mL', 'tonne', 'piece']),
      minimum: count,
      price: positive,
    })
    .strict(),
  z
    .object({
      action: z.literal('directory'),
      type: z.enum(['supplier', 'material']),
      id,
      version: count,
      state: z.enum(['activate', 'deactivate', 'delete']),
    })
    .strict(),
  z.object({ action: z.literal('draft'), ...edit, ...purchase }).strict(),
  z
    .object({ action: z.literal('closeShort'), id, version: count, reason: id })
    .strict(),
  z.object({ action: z.literal('approve'), id, version: count }).strict(),
  z
    .object({ action: z.literal('cancel'), id, version: count, reason: id })
    .strict(),
  z
    .object({ action: z.literal('receive'), id, received: positive, reference })
    .strict(),
  z
    .object({
      action: z.literal('inspect'),
      id,
      receipt: id,
      accepted: count,
      rejected: count,
      damaged: count,
    })
    .strict(),
  z
    .object({
      action: z.literal('pay'),
      id,
      amount: positive.max(100000000000000),
      reference,
    })
    .strict(),
  z
    .object({
      action: z.literal('adjust'),
      material: id,
      site,
      delta: z
        .number()
        .int()
        .min(-10000000)
        .max(10000000)
        .refine((n) => n !== 0),
      reason: id,
    })
    .strict(),
  z
    .object({
      action: z.literal('formula'),
      sku: id,
      version: count.optional(),
      inputs: z.array(input).min(1).max(30),
    })
    .strict(),
  z
    .object({
      action: z.literal('reserve'),
      sku: id,
      quantity: positive.max(100000),
      version: count,
    })
    .strict(),
  z
    .object({
      action: z.literal('complete'),
      id,
      waste: z.array(input).max(30),
    })
    .strict(),
  z.object({ action: z.literal('release'), id }).strict(),
]);
const envelope = z.object({ key: z.string().uuid(), command: schema }).strict();
type Action = z.infer<typeof schema>;
function check(test: unknown, message: string): asserts test {
  if (!test) throw new Failure(409, message);
}
function distinct(rows: { material: string }[]) {
  check(
    new Set(rows.map((r) => r.material)).size === rows.length,
    'List each material only once.',
  );
}
function version(doc: { __v: number }, v?: number) {
  check(v === doc.__v, 'Record changed. Reopen it to see the current version.');
}
const uid = (prefix: string) => prefix + '-' + randomUUID();
export async function execute(a: Action, actor: string, db: Store) {
  const {
    Supplier,
    Material,
    PO,
    Movement,
    Formula,
    Batch,
    Warehouse,
    Product,
  } = db;
  const demo = () => db.connection.name === demoName;
  async function activeMaterial(material: string) {
    const m = await Material.findOneAndUpdate(
      { _id: material, active: true, deletedAt: null },
      { $inc: { revision: 1 } },
      { new: true },
    );
    check(m, 'Material unavailable.');
    return m;
  }
  async function move(
    actor: string,
    material: string,
    site: Site,
    quantity: number,
    reserved: number,
    kind: string,
    reference: string,
  ) {
    const m = await Material.findById(material);
    check(m && !m.deletedAt, 'Unknown material.');
    const bin = m.bins.find((b) => b.site === site);
    check(bin, 'Unknown stock location.');
    bin.onHand += quantity;
    bin.reserved += reserved;
    check(
      bin.onHand >= bin.reserved && bin.reserved >= 0,
      'Insufficient available ' + m.name + ' at ' + site,
    );
    await m.save();
    return new Movement({
      _id: uid('RM'),
      material,
      site,
      quantity,
      reserved,
      kind,
      reference,
      actor,
    }).save();
  }

  const now = new Date();
  if ('site' in a)
    check(
      await Warehouse.exists({ _id: a.site, active: true }),
      'Warehouse unavailable.',
    );
  switch (a.action) {
    case 'material': {
      const m = a.id
        ? await Material.findById(a.id)
        : new Material({
            _id: uid('MAT'),
            bins: sites.map((site) => ({ site, onHand: 0, reserved: 0 })),
          });
      check(m && !m.deletedAt, 'Material unavailable.');
      if (a.id) {
        version(m, a.version);
        check(m.unit === a.unit, 'Units cannot change after creation.');
      }
      m.set({ name: a.name, unit: a.unit, price: a.price, minimum: a.minimum });
      await m.save();
      return m._id;
    }
    case 'supplier': {
      distinct(a.offers);
      const s = a.id
        ? await Supplier.findById(a.id)
        : new Supplier({ _id: uid('SUP') });
      check(s && !s.deletedAt, 'Supplier unavailable.');
      if (a.id) version(s, a.version);
      if (a.id)
        check(
          !(await PO.exists({
            supplier: a.id,
            status: { $in: ['Approved', 'Partial'] },
            material: { $nin: a.offers.map((o) => o.material) },
          })),
          'Keep the material mapping until open orders are closed.',
        );
      for (const x of a.offers)
        if (!s.offers.some((o) => o.material === x.material))
          await activeMaterial(x.material);
      s.set({
        name: a.name,
        contact: a.contact,
        address: a.address,
        email: a.email,
        phone: a.phone,
        offers: a.offers,
      });
      await s.save();
      return s._id;
    }
    case 'directory': {
      const supplier = a.type === 'supplier';
      const doc = supplier
        ? await Supplier.findById(a.id)
        : await Material.findById(a.id);
      check(doc && !doc.deletedAt, 'Record unavailable.');
      version(doc, a.version);
      if (a.state === 'delete') {
        check(
          !(await PO.exists({ [a.type]: a.id })),
          'Procurement history exists. Deactivate instead.',
        );
        if (!supplier)
          check(
            !(await Supplier.exists({
              'offers.material': a.id,
              deletedAt: null,
            })) &&
              !(await Formula.exists({ 'inputs.material': a.id })) &&
              !(await Movement.exists({ material: a.id })),
            'Material is in use. Deactivate instead.',
          );
        doc.deletedAt = now;
      }
      doc.active = a.state === 'activate';
      await doc.save();
      return doc._id;
    }
    case 'draft': {
      const s = await Supplier.findOneAndUpdate(
        { _id: a.supplier, active: true },
        { $inc: { revision: 1 } },
      );
      const offer = s?.offers.find((x) => x.material === a.material);
      check(
        offer && a.quantity >= offer.minimum,
        'Select an active supplier and meet its minimum quantity.',
      );
      await activeMaterial(a.material);
      const po = a.id
        ? await PO.findById(a.id)
        : new PO({ _id: uid('PO'), status: 'Draft' });
      check(po && po.status === 'Draft', 'Only drafts can be edited.');
      if (a.id) version(po, a.version);
      check(new Date(a.due) > now, 'Expected delivery must be in the future.');
      po.set({
        actor,
        supplier: a.supplier,
        material: a.material,
        quantity: a.quantity,
        price: a.price,
        due: new Date(a.due),
        site: a.site,
        lead: offer.lead,
      });
      await po.save();
      return po._id;
    }
    case 'approve':
    case 'closeShort':
    case 'cancel':
    case 'receive':
    case 'inspect':
    case 'pay': {
      const po = await PO.findById(a.id);
      check(po, 'Unknown purchase order.');
      const t = totals(po);
      if (a.action === 'approve') {
        version(po, a.version);
        check(
          po.status === 'Draft' && po.due > now,
          'Approval requires an unexpired draft.',
        );
        await activeMaterial(po.material);
        check(
          await Warehouse.exists({ _id: po.site, active: true }),
          'Warehouse unavailable.',
        );
        const s = await Supplier.findOne({ _id: po.supplier, active: true });
        const o = s?.offers.find((x) => x.material === po.material);
        check(
          o && s && o.available >= po.quantity && po.quantity >= o.minimum,
          'Supplier unavailable or quantity outside offer limits.',
        );
        o.available -= po.quantity;
        await s.save();
        po.set({
          status: 'Approved',
          approvedAt: now,
          approvedBy: actor,
          lead: o.lead,
        });
      } else if (a.action === 'cancel' || a.action === 'closeShort') {
        const short = a.action === 'closeShort';
        if (short)
          check(
            po.status === 'Partial' && t.received > 0,
            'Only partially received orders can be short-closed.',
          );
        version(po, a.version);
        check(
          ['Draft', 'Approved', 'Partial'].includes(po.status) &&
            t.received === t.inspected,
          'Only open orders with no pending inspections can be cancelled.',
        );
        if (po.approvedAt)
          await Supplier.updateOne(
            { _id: po.supplier, 'offers.material': po.material },
            {
              $inc: { 'offers.$.available': po.quantity - t.received, __v: 1 },
            },
          );
        po.set({
          status: short ? 'Closed' : 'Cancelled',
          closedAt: now,
          ...(short ? { closedBy: actor } : { cancelledBy: actor }),
          reason: a.reason,
        });
      } else if (a.action === 'pay') {
        check(
          a.amount <= t.outstanding &&
            !po.payments.some((p) => p.reference === a.reference),
          'Payment exceeds accepted balance or reference is already used.',
        );
        po.payments.push({
          _id: uid('PAY'),
          amount: a.amount,
          actor,
          reference: a.reference,
          at: now,
          synthetic: demo(),
        });
      } else {
        check(
          ['Approved', 'Partial', 'Inspection'].includes(po.status),
          'This PO is not open for receipts.',
        );
        if (a.action === 'receive') {
          check(
            !po.receipts.some((r) => r.reference === a.reference) &&
              a.received + t.received <= po.quantity,
            'Duplicate delivery note or excess quantity.',
          );
          po.receipts.push({
            _id: uid('GR'),
            actor,
            reference: a.reference,
            received: a.received,
            at: now,
            synthetic: demo(),
          });
        } else {
          const r = po.receipts.find((r) => r._id === a.receipt);
          check(
            r &&
              !r.inspection &&
              r.received === a.accepted + a.rejected + a.damaged,
            'Inspection must be new and account for every received unit.',
          );
          r.set('inspection', {
            actor,
            at: now,
            accepted: a.accepted,
            rejected: a.rejected,
            damaged: a.damaged,
          });
          if (a.accepted)
            await move(
              actor,
              po.material,
              po.site,
              a.accepted,
              0,
              'Receipt',
              r._id,
            );
        }
        const { received, inspected } = totals(po);
        po.status =
          received < po.quantity
            ? 'Partial'
            : inspected < received
              ? 'Inspection'
              : 'Closed';
        if (po.status === 'Closed') po.closedAt = now;
      }
      await po.save();
      return po._id;
    }
    case 'hold': {
      await activeMaterial(a.material);
      const row = await move(
        actor,
        a.material,
        a.site,
        0,
        a.quantity,
        'Hold',
        a.reason,
      );
      return row._id;
    }
    case 'unhold': {
      const row = await Movement.findOneAndUpdate(
        { _id: a.id, kind: 'Hold', releasedAt: null },
        { $set: { releasedAt: now } },
      );
      check(row, 'Reservation is missing or already released.');
      await move(
        actor,
        row.material,
        row.site,
        0,
        -row.reserved,
        'Unhold',
        row._id,
      );
      return row._id;
    }
    case 'adjust': {
      await activeMaterial(a.material);
      await move(actor, a.material, a.site, a.delta, 0, 'Adjustment', a.reason);
      return a.material;
    }
    case 'formula': {
      distinct(a.inputs);
      await stock(a.sku, Product);
      for (const x of a.inputs) await activeMaterial(x.material);
      const old = await Formula.findOne({ sku: a.sku });
      if (old) version(old, a.version);
      const f = old ?? new Formula({ _id: uid('BOM'), sku: a.sku });
      f.set({ inputs: a.inputs, actor });
      await f.save();
      return f._id;
    }
    case 'reserve': {
      const f = await Formula.findOne({ sku: a.sku });
      check(f, 'Define a bill of materials first.');
      version(f, a.version);
      check(
        await Warehouse.exists({ _id: 'Bengaluru', active: true }),
        'Mill unavailable.',
      );
      const product = await stock(a.sku, Product);
      const batch = new Batch({
        _id: uid('BAT'),
        site: 'Bengaluru',
        sku: product._id,
        quantity: a.quantity,
        actor,
        status: 'Reserved',
        inputs: f.inputs.map((x) => ({
          material: x.material,
          quantity: x.quantity * a.quantity,
        })),
      });
      for (const x of batch.inputs) {
        await activeMaterial(x.material);
        await move(
          actor,
          x.material,
          batch.site,
          0,
          x.quantity,
          'Reserve',
          batch._id,
        );
      }
      await batch.save();
      return batch._id;
    }
    case 'complete':
    case 'release': {
      const b = await Batch.findById(a.id);
      check(b && b.status === 'Reserved', 'Batch is no longer reserved.');
      const complete = a.action === 'complete';
      const waste = complete ? a.waste : [];
      distinct(waste);
      check(
        waste.every((w) => b.inputs.some((i) => i.material === w.material)),
        'Waste must reference a batch ingredient.',
      );
      for (const x of b.inputs) {
        await move(
          actor,
          x.material,
          b.site,
          complete ? -x.quantity : 0,
          -x.quantity,
          complete ? 'Consume' : 'Release',
          b._id,
        );
        const lost = waste.find((w) => w.material === x.material);
        if (lost)
          await move(
            actor,
            x.material,
            b.site,
            -lost.quantity,
            0,
            'Waste',
            b._id,
          );
      }
      if (complete) {
        const product = await stock(b.sku, Product);
        product.movements.push({
          kind: 'production',
          site: b.site,
          quantity: b.quantity,
          actor,
          reference: b._id,
          simulated: demo(),
        });
        await product.save();
      }
      b.set({
        status: complete ? 'Completed' : 'Cancelled',
        waste,
        finishedBy: actor,
      });
      await b.save();
      return b._id;
    }
  }
}
export async function run(body: unknown, actor: string, db = primary) {
  const { Command } = db;
  const { command, key } = envelope.parse(body);
  const digest = createHash('sha256')
    .update(JSON.stringify(command))
    .digest('hex');
  return atomic(async () => {
    const existing = await Command.findById(key);
    if (existing) {
      check(
        existing.actor === actor && existing.digest === digest,
        'Request key already used.',
      );
      return existing.result;
    }
    const result = await execute(command, actor, db);
    if (
      [
        'approve',
        'adjust',
        'reserve',
        'complete',
        'receive',
        'inspect',
      ].includes(command.action)
    )
      await checkSpace(db);
    if (
      db === primary &&
      db.connection.name !== demoName &&
      (command.action === 'approve' ||
        command.action === 'cancel' ||
        command.action === 'closeShort')
    ) {
      await log(
        actor,
        'Purchase ' + command.action,
        result,
        command.action === 'approve'
          ? 'Approved purchase draft'
          : command.reason,
        command,
      );
    }
    await new Command({ _id: key, digest, result, actor }).save();
    return result;
  }, db.connection);
}
