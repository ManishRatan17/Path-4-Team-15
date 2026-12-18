import { Schema, model } from 'mongoose';
export const driverSchema = new Schema(
  {
    available: { type: Boolean, default: true },
    capacityReams: { type: Number, min: 1 },
    phone: String,
  },
  { _id: false },
);
const schema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    name: { type: String, required: true, trim: true },
    role: {
      type: String,
      enum: ['admin', 'customer', 'delivery'],
      required: true,
    },
    password: { type: String, required: true, select: false },
    disabled: { type: Boolean, default: false },
    driver: driverSchema,
  },
  { timestamps: true, optimisticConcurrency: true },
);
schema.index({ role: 1, disabled: 1 });
schema.pre('validate', function () {
  if (this.role === 'delivery' && !this.driver)
    this.set('driver', { available: true });
});
export const User = model('User', schema);
