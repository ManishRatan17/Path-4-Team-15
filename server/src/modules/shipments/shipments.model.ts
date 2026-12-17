import { model, Schema } from 'mongoose';
export const shipmentSchema = new Schema(
  {
    _id: { type: String, required: true },
    customer: String,
    sku: String,
    quantity: Number,
    transfer: Boolean,
    receivedAt: Date,
    driver: String,
    stops: { type: [String], required: true },
    position: { type: Number, default: 0 },
    eta: { type: Date, required: true },
    status: {
      type: String,
      enum: ['Created', 'Assigned', 'In transit', 'Arrived', 'Delivered'],
      default: 'Created',
      required: true,
    },
    history: [
      {
        _id: false,
        label: { type: String, required: true },
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true, optimisticConcurrency: true },
);
export const Shipment = model('Shipment', shipmentSchema);
