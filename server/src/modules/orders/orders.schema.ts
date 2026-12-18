import { z } from 'zod';
export const checkout = z
  .object({
    requestId: z.string().uuid(),
    contact: z.string().trim().min(2).max(100),
    phone: z
      .string()
      .trim()
      .regex(/^\+?\d[\d -]{7,17}\d$/, 'Enter a valid phone number.'),
    address: z.string().trim().min(8).max(400),
    pin: z.string().regex(/^[1-9]\d{5}$/, 'Enter a six-digit Indian PIN.'),
    dropoff: z
      .tuple([z.number().min(6).max(38), z.number().min(68).max(98)])
      .optional(),
    payment: z.literal('COD'),
    lines: z
      .array(
        z
          .object({
            sku: z.string().regex(/^A[345]-\d{2,3}$/),
            quantity: z.number().int().positive().max(1000000),
            price: z.number().int().positive(),
          })
          .strict(),
      )
      .min(1)
      .max(50)
      .refine(
        (rows) => new Set(rows.map((r) => r.sku)).size === rows.length,
        'Duplicate product.',
      ),
  })
  .strict();
export const decision = z.discriminatedUnion('action', [
  z.object({ action: z.literal('reject') }).strict(),
  z
    .object({
      action: z.literal('accept'),
      deadline: z
        .string()
        .datetime()
        .refine((t) => Date.parse(t) > Date.now(), 'Choose a future deadline.')
        .optional(),
      driver: z.string().regex(/^[a-f0-9]{24}$/),
      eta: z
        .string()
        .datetime()
        .refine((t) => Date.parse(t) > Date.now(), 'Choose a future ETA.')
        .optional(),
    })
    .strict(),
]);
