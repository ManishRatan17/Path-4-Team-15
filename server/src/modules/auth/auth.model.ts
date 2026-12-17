import { Schema, model } from 'mongoose';
export const User = model(
  'User',
  new Schema({
    email: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    role: {
      type: String,
      enum: ['admin', 'customer', 'delivery'],
      required: true,
    },
    password: { type: String, required: true, select: false },
  }),
);
