import { model, Schema } from 'mongoose';
import { sites } from '../inventory/inventory.schema.js';
import { shipmentSchema } from '../shipments/shipments.model.js';

export const orderItemSchema = new Schema(
  {
    sku: { type: String, ref: 'Product', required: true },
    name: { type: String, required: true },
    quantity: { type: Number, min: 1, required: true },
    price: { type: Number, min: 1, required: true },
  },
  { _id: false },
);
const schema = new Schema(
  {
    _id: { type: String, required: true },
    customer: { type: String, ref: 'User', required: true, index: true },
    company: { type: String, required: true },
    contact: { type: String, required: true },
    phone: { type: String, required: true },
    address: { type: String, required: true },
    pin: String,
    dropoff: { type: [Number], default: undefined },
    pinCenter: { type: [Number], default: undefined },
    pickup: { type: [Number], default: undefined },
    routeState: { type: String, enum: ['queued', 'retry', 'ready'] },
    routeDue: Date,
    road: { type: String, select: false },
    roadMetres: Number,
    driveSeconds: Number,
    estimate: new Schema(
      {
        totalMetres: Number,
        coveredMetres: Number,
        remainingMetres: Number,
        currentKph: Number,
        estimatedKph: Number,
        stopMinutes: Number,
        multiplier: Number,
        paused: Boolean,
        demoEndsAt: Date,
        mode: {
          type: String,
          enum: [
            'default',
            'route',
            'recent',
            'stopped',
            'arrived',
            'delivered',
          ],
        },
        at: Date,
        arrival: Date,
      },
      { _id: false },
    ),
    samples: { type: [Number], select: false, default: undefined },
    cities: {
      type: [
        new Schema(
          {
            name: { type: String, required: true },
            point: { type: [Number], required: true },
            distanceMarker: Boolean,
            metres: { type: Number, required: true },
            progress: { type: Number, min: 0, max: 1, required: true },
            status: {
              type: String,
              enum: ['pending', 'reached'],
              required: true,
            },
            reachedAt: Date,
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
    cityDue: Date,
    cityStart: Number,
    viaSteps: { type: [Number], default: undefined, select: false },
    nextFixAt: Date,
    simulationStart: Number,
    simulationRevision: Number,
    simulationDeparture: Date,
    simulationDriveMs: Number,
    simulationStopMs: Number,
    simulationDwellPoints: { type: [Number], default: undefined },
    simulationElapsedMs: Number,
    gpsLog: {
      type: [
        new Schema(
          {
            lat: Number,
            lng: Number,
            step: Number,
            at: Date,
            simulatedAt: Date,
            drivingMs: Number,
            metres: Number,
          },
          { _id: false },
        ),
      ],
      select: false,
      default: undefined,
    },
    origin: { type: String, ref: 'Warehouse', enum: sites },
    nearest: { type: String, enum: sites },
    destination: {
      type: String,

      required: true,
    },
    payment: { type: String, enum: ['COD'], required: true },
    lines: [orderItemSchema],
    total: { type: Number, required: true },
    state: {
      type: String,
      enum: [
        'Reserving',
        'Pending',
        'Releasing',
        'Rejected',
        'Cancelled',
        'Accepted',
        'Dispatching',
        'Failed',
      ],
      required: true,
    },
    operator: { type: String, ref: 'User', required: true },
    shipment: shipmentSchema,
  },
  { timestamps: true, optimisticConcurrency: true },
);
schema.index({ 'shipment._id': 1 }, { unique: true, sparse: true });
schema.index({ state: 1, createdAt: -1 });
schema.index({ 'shipment.driver': 1, state: 1 });
schema.index({ cityDue: 1, state: 1 });
schema.index({ routeDue: 1, state: 1 });
schema.index({ 'shipment.tripId': 1, state: 1 });
schema.index({ nextFixAt: 1, state: 1 });
export const Order = model('Order', schema);
export type Purchase = InstanceType<typeof Order>;
