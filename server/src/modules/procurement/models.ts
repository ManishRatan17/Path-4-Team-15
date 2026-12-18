import mongoose, { Schema, model } from 'mongoose';
import { sites } from '../inventory/inventory.schema.js';
export const demoName = 'dunder_procurement_demo';
export const demo = () => mongoose.connection.name === demoName;
const options = { timestamps: true, optimisticConcurrency: true } as const;
const text = { type: String, required: true, trim: true } as const;
const natural = {
  type: Number,
  required: true,
  min: 0,
  validate: Number.isSafeInteger,
} as const;
const positive = { ...natural, min: 1 } as const;
const material = { ...text, ref: 'RawMaterial' } as const;
const site = { ...text, ref: 'Warehouse', enum: sites } as const;
const base = {
  _id: text,
  synthetic: { type: Boolean, required: true, default: demo },
};
const directory = {
  ...base,
  name: { ...text, unique: true },
  active: { type: Boolean, default: true },
  deletedAt: Date,
  revision: { type: Number, default: 0 },
};
const offer = new Schema(
  {
    material,
    price: positive,
    lead: positive,
    minimum: positive,
    available: natural,
  },
  { _id: false },
);
export const Supplier = model(
  'Supplier',
  new Schema(
    {
      ...directory,
      contact: text,
      email: text,
      phone: text,
      address: text,
      offers: [offer],
    },
    options,
  ),
);
export const Material = model(
  'RawMaterial',
  new Schema(
    {
      ...directory,
      unit: text,
      minimum: natural,
      price: positive,
      bins: [
        new Schema(
          { site, onHand: natural, reserved: natural },
          { _id: false },
        ),
      ],
    },
    options,
  ),
);
const inspection = { accepted: natural, rejected: natural, damaged: natural };
const receiptSchema = new Schema({
  ...base,
  reference: text,
  received: positive,
  at: { type: Date, required: true },
  actor: text,
  inspection: new Schema(
    { ...inspection, actor: text, at: { type: Date, required: true } },
    { _id: false },
  ),
});
const paymentSchema = new Schema({
  ...base,
  amount: positive,
  reference: text,
  actor: text,
  at: { type: Date, required: true },
});
const poSchema = new Schema(
  {
    ...base,
    site,
    material,
    supplier: { ...text, ref: 'Supplier' },
    quantity: positive,
    price: positive,
    lead: positive,
    actor: text,
    approvedBy: String,
    approvedAt: Date,
    due: { type: Date, required: true },
    closedAt: Date,
    cancelledBy: String,
    closedBy: String,
    reason: String,
    status: {
      ...text,
      enum: [
        'Draft',
        'Approved',
        'Partial',
        'Inspection',
        'Closed',
        'Cancelled',
      ],
    },
    receipts: [receiptSchema],
    payments: [paymentSchema],
  },
  options,
);
poSchema.index({ supplier: 1, approvedAt: 1 });
poSchema.index({ material: 1, status: 1 });
poSchema.index({ status: 1, due: 1 });
poSchema.index({ 'payments.reference': 1 }, { unique: true, sparse: true });
export const PO = model('PurchaseOrder', poSchema);
export type Purchase = InstanceType<typeof PO>;
const ingredient = new Schema({ material, quantity: positive }, { _id: false });
export const Formula = model(
  'BillOfMaterials',
  new Schema(
    {
      ...base,
      sku: { ...text, ref: 'Product', unique: true },
      inputs: [ingredient],
      actor: text,
    },
    options,
  ),
);
export const Batch = model(
  'ProductionBatch',
  new Schema(
    {
      ...base,
      site,
      sku: { ...text, ref: 'Product' },
      quantity: positive,
      inputs: [ingredient],
      waste: [ingredient],
      actor: text,
      finishedBy: String,
      status: { ...text, enum: ['Reserved', 'Completed', 'Cancelled'] },
    },
    options,
  ),
);
const movement = new Schema(
  {
    ...base,
    site,
    material,
    quantity: { type: Number, required: true, validate: Number.isSafeInteger },
    reserved: { type: Number, required: true, validate: Number.isSafeInteger },
    kind: text,
    releasedAt: Date,
    reference: text,
    actor: text,
    at: { type: Date, default: Date.now },
  },
  options,
);
movement.index({ material: 1, site: 1, at: -1 });
export const Movement = model('MaterialMovement', movement);
export const Command = model(
  'ProcurementCommand',
  new Schema({ ...base, actor: text, digest: text, result: text }, options),
);
export const models = [
  Supplier,
  Material,
  PO,
  Formula,
  Batch,
  Movement,
  Command,
];
export function totals(po: Pick<Purchase, 'receipts' | 'payments' | 'price'>) {
  let received = 0,
    accepted = 0,
    inspected = 0;
  for (const r of po.receipts) {
    received += r.received;
    if (r.inspection) {
      inspected += r.received;
      accepted += r.inspection.accepted;
    }
  }
  const paid = po.payments.reduce((s, p) => s + p.amount, 0);
  return {
    received,
    accepted,
    inspected,
    paid,
    outstanding: accepted * po.price - paid,
  };
}
