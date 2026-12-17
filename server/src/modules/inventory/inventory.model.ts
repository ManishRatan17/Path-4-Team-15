import { model, Schema } from 'mongoose';
import { shipmentSchema } from '../shipments/shipments.model.js';
import { sites } from './inventory.schema.js';

// A product owns all three balances. The ledger and tracking history commit
// together with a version check, even on standalone MongoDB.
export const Product = model(
  'Product',
  new Schema(
    {
      _id: { type: String, required: true },
      size: { type: String, required: true },
      gsm: { type: Number, required: true },
      simulated: Boolean,
      shipments: [shipmentSchema],
      movements: [
        {
          _id: false,
          site: { type: String, enum: sites, required: true },
          kind: {
            type: String,
            enum: [
              'opening',
              'sale',
              'supply',
              'reserve',
              'dispatch',
              'customerDispatch',
              'receipt',
            ],
            required: true,
          },
          quantity: { type: Number, min: 0, required: true },
          at: { type: Date, default: Date.now, required: true },
          actor: { type: String, required: true },
          requestId: String,
          reference: String,
          simulated: Boolean,
        },
      ],
    },
    { optimisticConcurrency: true },
  ),
);
export type Stock = InstanceType<typeof Product>;
export type Load = Stock['shipments'][number];
