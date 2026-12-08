import { z } from 'zod';

export const NUMBER_KINDS = ['token', 'percent', 'currency', 'count', 'speed'] as const;
export type NumberKind = (typeof NUMBER_KINDS)[number];

export const NumberStyleSchema = z.enum(['precise', 'compact', 'whole']);
export type NumberStyle = z.infer<typeof NumberStyleSchema>;

export const NumberFormatSchema = z.object({
  style: NumberStyleSchema.optional(),
  precision: z.number().int().min(0).max(6).optional(),
});

export type NumberFormat = z.infer<typeof NumberFormatSchema>;

export const GlobalNumberFormatSchema = z.object({
  token: NumberFormatSchema.optional(),
  percent: NumberFormatSchema.optional(),
  currency: NumberFormatSchema.optional(),
  count: NumberFormatSchema.optional(),
  speed: NumberFormatSchema.optional(),
});

export type GlobalNumberFormat = z.infer<typeof GlobalNumberFormatSchema>;
