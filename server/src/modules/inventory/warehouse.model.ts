import { Schema, model } from 'mongoose';
import { sites } from './inventory.schema.js';
export const Warehouse = model(
  'Warehouse',
  new Schema(
    {
      _id: { type: String, enum: sites, required: true },
      name: { type: String, required: true, trim: true },
      latitude: { type: Number, required: true, min: -90, max: 90 },
      longitude: { type: Number, required: true, min: -180, max: 180 },
      capacityKg: { type: Number, min: 1 },
      capacityRevision: { type: Number, default: 0 },
      lead: { type: Number, min: 1, max: 90, required: true },
      active: { type: Boolean, default: true },
    },
    { timestamps: true, optimisticConcurrency: true },
  ),
);
export const defaults = [
  {
    _id: 'Bengaluru',
    name: 'Bengaluru central mill',
    latitude: 12.972,
    longitude: 77.595,
    lead: 5,
  },
  {
    _id: 'Mumbai',
    name: 'Mumbai',
    latitude: 19.076,
    longitude: 72.878,
    lead: 3,
  },
  {
    _id: 'Sriperumbudur',
    name: 'Chennai (Sriperumbudur)',
    latitude: 12.968,
    longitude: 79.95,
    lead: 2,
  },
] as const;
export async function warehouses() {
  return Warehouse.find({ active: true }).lean();
}
