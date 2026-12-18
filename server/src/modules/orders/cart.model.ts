import { model, Schema } from 'mongoose';
export const Cart = model(
  'Cart',
  new Schema(
    {
      _id: { type: String, ref: 'User', required: true },
      lines: [
        {
          _id: false,
          sku: { type: String, ref: 'Product', required: true },
          quantity: { type: Number, min: 1, required: true },
        },
      ],
    },
    { timestamps: true, optimisticConcurrency: true },
  ),
);
