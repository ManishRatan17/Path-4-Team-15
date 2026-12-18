import { Schema, model } from 'mongoose';
import { z } from 'zod';
import { Failure } from '../../common/failure.js';
import { env } from '../../config/env.js';

export type Clock = {
  anchor: Date;
  virtualMs: number;
  multiplier: number;
  paused: boolean;
  revision: number;
};
const ClockModel = model(
  'SimulationClock',
  new Schema(
    {
      _id: { type: String, required: true },
      anchor: { type: Date, required: true },
      virtualMs: { type: Number, required: true },
      multiplier: { type: Number, enum: [1, 10, 60, 100], required: true },
      paused: { type: Boolean, required: true },
      revision: { type: Number, required: true },
    },
    { versionKey: false, timestamps: true },
  ),
);
const key = 'fleet';
const changes = z
  .object({
    revision: z.number().int().nonnegative(),
    multiplier: z
      .union([z.literal(1), z.literal(10), z.literal(60), z.literal(100)])
      .optional(),
    paused: z.boolean().optional(),
  })
  .strict()
  .refine((v) => v.multiplier !== undefined || v.paused !== undefined);
export async function readClock(preview = false): Promise<Clock> {
  const existing = await ClockModel.findById(key).lean();
  if (existing) return existing;
  const anchor = new Date();
  if (preview)
    return {
      anchor,
      virtualMs: +anchor,
      multiplier: 1,
      paused: false,
      revision: 0,
    };
  return ClockModel.findOneAndUpdate(
    { _id: key },
    {
      $setOnInsert: {
        anchor,
        virtualMs: +anchor,
        multiplier: 1,
        paused: false,
        revision: 0,
      },
    },
    { upsert: true, new: true },
  )
    .lean()
    .orFail();
}
// Integrate the old rate up to each change. No per-tick clock writes or timer drift.
export function virtualTime(clock: Clock, now: Date) {
  return (
    clock.virtualMs +
    (clock.paused ? 0 : Math.max(0, +now - +clock.anchor) * clock.multiplier)
  );
}
export async function changeClock(body: unknown) {
  const input = changes.parse(body);
  const clock = await readClock();
  const anchor = new Date();
  const stale = new Failure(
    409,
    'Simulation settings changed. Reload the latest settings.',
  );
  if (clock.revision !== input.revision) throw stale;
  const updated = await ClockModel.findOneAndUpdate(
    { _id: key, revision: input.revision },
    {
      $set: {
        anchor,
        virtualMs: virtualTime(clock, anchor),
        multiplier: input.multiplier ?? clock.multiplier,
        paused: input.paused ?? clock.paused,
      },
      $inc: { revision: 1 },
    },
    { new: true },
  ).lean();
  if (!updated) throw stale;
  return updated;
}
export function playback(clock: Clock, now: Date, remainingMs: number) {
  return {
    multiplier: clock.multiplier,
    paused: clock.paused && remainingMs > 0,
    demoEndsAt:
      remainingMs <= 0
        ? now
        : clock.paused
          ? null
          : new Date(+now + Math.ceil(remainingMs / clock.multiplier)),
  };
}
// Stops consume virtual time only; crossing several checkpoints in one tick is valid.
export function routeProgress(
  elapsedMs: number,
  driveMs: number,
  stops: number[],
  dwell = env.ETA_STOP_MINUTES * 60000,
) {
  const total = driveMs + dwell * stops.length;
  const elapsed = Math.min(total, Math.max(0, elapsedMs));
  let driving = elapsed;
  let stopped = false;
  for (const fraction of stops) {
    const reached = driveMs * fraction;
    if (driving < reached) break;
    if (driving < reached + dwell) {
      driving = reached;
      stopped = true;
      break;
    }
    driving -= dwell;
  }
  const fraction = elapsed >= total ? 1 : Math.min(1, driving / driveMs);
  return {
    fraction,
    driving,
    elapsed,
    stopped,
    remainingMs: total - elapsed,
    remainingStopMs: Math.max(0, total - elapsed - (driveMs - driving)),
  };
}
