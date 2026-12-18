import { z } from 'zod';
export const routes = {
  Mumbai: [
    'Bengaluru',
    'Tumakuru',
    'Chitradurga',
    'Hubballi',
    'Belagavi',
    'Kolhapur',
    'Pune',
    'Mumbai',
  ],
  Sriperumbudur: [
    'Bengaluru',
    'Hosur',
    'Krishnagiri',
    'Vellore',
    'Kanchipuram',
    'Sriperumbudur',
  ],
};
const id = z.string().regex(/^[a-f0-9]{24}$/);
export const create = z
  .object({
    destination: z.enum(['Mumbai', 'Sriperumbudur']),
    customer: id,
    cargo: z
      .object({
        requestId: z.string().uuid(),
        sku: z.string().max(30),
        quantity: z.number().int().positive().max(1000000),
      })
      .strict()
      .optional(),
    eta: z
      .string()
      .datetime()
      .refine((v) => Date.parse(v) > Date.now(), 'Choose a future ETA.'),
  })
  .strict();
export const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('cancel') }).strict(),
  z.object({ action: z.literal('assign'), driver: id }).strict(),
  z.object({ action: z.literal('process') }).strict(),
  z.object({ action: z.literal('ready') }).strict(),
  z.object({ action: z.literal('pickup') }).strict(),
  z.object({ action: z.literal('confirmDispatch') }).strict(),
  z.object({ action: z.literal('transit') }).strict(),
  z.object({ action: z.literal('out') }).strict(),
  z.object({ action: z.literal('dispatch') }).strict(),
  z.object({ action: z.literal('reach'), city: z.string() }).strict(),
  z.object({ action: z.literal('deliver') }).strict(),
  z.object({ action: z.literal('receive') }).strict(),
]);
