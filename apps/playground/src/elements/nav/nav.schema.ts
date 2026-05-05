import { z } from 'zod';

const linkSchema = z.object({
  label: z.string(),
  href: z.string(),
});

export const navSchema = z.object({
  brand: z.object({
    label: z.string(),
    href: z.string().default('/'),
  }),
  links: z.array(linkSchema).default([]),
  cta: linkSchema.optional(),
});

export type NavData = z.infer<typeof navSchema>;

export const navCollection = {
  collection: 'nav',
  schema: navSchema,
};
