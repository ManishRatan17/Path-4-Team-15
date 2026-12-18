import { model, Schema } from 'mongoose';
export const trackingHistorySchema = new Schema(
  {
    label: { type: String, required: true },
    at: { type: Date, default: Date.now, required: true },
    actor: { type: String, ref: 'User' },
  },
  { _id: false },
);
export const shipmentSchema = new Schema(
  {
    _id: { type: String, required: true },
    customer: { type: String, ref: 'User' },
    sku: { type: String, ref: 'Product' },
    quantity: Number,
    transfer: Boolean,
    receivedAt: Date,
    deadline: Date,
    tripId: String,
    routeVersion: String,
    waiting: String,
    itinerary: {
      type: [
        new Schema(
          {
            label: String,
            kind: String,
            point: [Number],
            eta: Date,
            done: Boolean,
            own: Boolean,
            atStop: Boolean,
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
    gps: new Schema(
      {
        lat: Number,
        lng: Number,
        step: Number,
        progress: Number,
        at: Date,
        simulatedAt: Date,
      },
      { _id: false },
    ),
    driver: { type: String, ref: 'User' },
    stops: { type: [String], required: true },
    position: { type: Number, default: 0 },
    eta: { type: Date, required: true },
    status: {
      type: String,
      enum: [
        'Created',
        'Assigned',
        'In transit',
        'Arrived',
        'Confirmed',
        'Processing',
        'Ready for Dispatch',
        'Dispatched',
        'In Transit',
        'Out for Delivery',
        'Delivered',
        'Cancelled',
      ],
      default: 'Created',
      required: true,
    },
    history: [trackingHistorySchema],
  },
  { timestamps: true, optimisticConcurrency: true },
);
const standalone = shipmentSchema.clone();
standalone.index({ customer: 1, updatedAt: -1 });
standalone.index({ driver: 1, updatedAt: -1 });
export const Shipment = model('Shipment', standalone);
