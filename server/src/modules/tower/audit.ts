import { model, Schema } from 'mongoose';
import { randomUUID } from 'node:crypto';
const schema = new Schema(
  {
    _id: { type: String, default: randomUUID },
    actor: { type: String, required: true },
    action: String,
    key: String,
    reason: String,
    outcome: String,
    details: Schema.Types.Mixed,
  },
  { timestamps: true },
);
schema.index({ createdAt: -1 });
schema.index(
  { key: 1 },
  { unique: true, partialFilterExpression: { key: { $type: 'string' } } },
);
export const Decision = model('OptimizationDecision', schema);
export async function log(
  actor: string,
  action: string,
  outcome: string,
  reason: string,
  details: unknown,
  key?: string,
  id?: string,
) {
  await Decision.create({
    _id: id,
    actor,
    action,
    outcome,
    reason,
    details,
    key,
  });
}
