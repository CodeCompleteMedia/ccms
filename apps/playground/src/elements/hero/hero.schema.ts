import { z } from 'zod';

export const heroSchema = z.object({
  eyebrow: z.string().optional(),
  headline: z.string(),
  subhead: z.string().optional(),
  cta: z
    .object({
      label: z.string(),
      href: z.string(),
    })
    .optional(),
});

export type HeroData = z.infer<typeof heroSchema>;

export const heroCollection = {
  collection: 'hero',
  schema: heroSchema,
};
