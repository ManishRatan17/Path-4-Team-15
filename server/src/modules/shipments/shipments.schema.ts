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
    eta: z
      .string()
      .datetime()
      .refine((v) => Date.parse(v) > Date.now(), 'Choose a future ETA.'),
  })
  .strict();
export const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('assign'), driver: id }).strict(),
  z.object({ action: z.literal('dispatch') }).strict(),
  z.object({ action: z.literal('reach'), city: z.string() }).strict(),
  z.object({ action: z.literal('deliver') }).strict(),
]);
