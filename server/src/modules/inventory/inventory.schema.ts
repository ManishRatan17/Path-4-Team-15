import { z } from 'zod';
export const sites = ['Bengaluru', 'Mumbai', 'Sriperumbudur'] as const;
export type Site = (typeof sites)[number];
const base = z.object({
  site: z.enum(sites),
  sku: z.string().regex(/^A[345]-\d{2,3}$/),
  version: z.number().int().nonnegative(),
});
export const operation = z.discriminatedUnion('action', [
  z
    .object({
      action: z.literal('create'),
      size: z.enum(['A3', 'A4', 'A5']),
      gsm: z.number().int().min(40).max(500),
    })
    .strict(),
  base
    .extend({
      action: z.literal('approve'),
      quantity: z.number().positive().int(),
      day: z.string(),
    })
    .strict(),
  base
    .extend({
      action: z.enum(['sale', 'supply']),
      quantity: z.number().int().positive().max(1000000),
      requestId: z.string().uuid(),
    })
    .strict(),
]);
