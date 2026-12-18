import { model, Schema } from 'mongoose';
import { shipmentSchema } from '../shipments/shipments.model.js';
import { sites } from './inventory.schema.js';
const site = {
  type: String,
  enum: sites,
  ref: 'Warehouse',
  required: true,
} as const;
const count = {
  type: Number,
  required: true,
  min: 0,
  validate: Number.isSafeInteger,
} as const;
export const warehouseInventorySchema = new Schema(
  { site, onHand: count, reserved: count, available: count },
  { _id: false },
);
export const stockMovementSchema = new Schema(
  {
    site,
    kind: {
      type: String,
      enum: [
        'opening',
        'sale',
        'supply',
        'production',
        'reserve',
        'release',
        'dispatch',
        'customerDispatch',
        'receipt',
        'adjustOut',
      ],
      required: true,
    },
    quantity: count,
    at: { type: Date, default: Date.now, required: true },
    actor: { type: String, required: true },
    requestId: String,
    reference: String,
    simulated: Boolean,
  },
  { _id: false },
);
const productSchema = new Schema(
  {
    _id: { type: String, required: true },
    size: { type: String, required: true },
    gsm: { type: Number, min: 40, max: 500, required: true },
    simulated: Boolean,
    archived: { type: Boolean, default: false },
    price: {
      type: Number,
      min: 1,
      validate: Number.isSafeInteger,
      required: true,
    },
    shipments: [shipmentSchema],
    movements: [stockMovementSchema],
    inventory: [warehouseInventorySchema],
  },
  { timestamps: true, optimisticConcurrency: true },
);
productSchema.index({ 'shipments._id': 1 }, { unique: true, sparse: true });
productSchema.index({ 'shipments.driver': 1 });
productSchema.index({ 'shipments.customer': 1 });
productSchema.index({ 'movements.reference': 1 });
productSchema.index({ size: 1, gsm: 1 }, { unique: true });
export function initialPrice(size: string, gsm: number) {
  return Math.round(gsm * (size === 'A3' ? 7 : size === 'A5' ? 2 : 3.5));
}
// Persist balances and the append-only movement in the same versioned product write.
productSchema.pre('validate', function () {
  if (this.price == null) this.price = initialPrice(this.size, this.gsm);
  if (!this.isModified('movements') && this.inventory.length === sites.length)
    return;
  this.set(
    'inventory',
    sites.map((site) => {
      let onHand = 0,
        reserved = 0;
      for (const m of this.movements) {
        if (m.site !== site) continue;
        const q = m.quantity;
        switch (m.kind) {
          case 'reserve':
            reserved += q;
            break;
          case 'release':
            reserved -= q;
            break;
          case 'dispatch':
          case 'customerDispatch':
            reserved -= q;
            onHand -= q;
            break;
          case 'sale':
          case 'adjustOut':
            onHand -= q;
            break;
          default:
            onHand += q;
        }
      }
      return { site, onHand, reserved, available: onHand - reserved };
    }),
  );
});
export const Product = model('Product', productSchema);
export type Stock = InstanceType<typeof Product>;
export type Load = Stock['shipments'][number];
