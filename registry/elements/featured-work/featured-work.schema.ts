import { z } from 'zod';

export const projectSchema = z.object({
  title: z.string(),
  year: z.number().int().min(2000).max(2100),
  roles: z.array(z.string()).min(1),
  summary: z.string().optional(),
  cover: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('image'), src: z.string(), alt: z.string() }),
    z.object({
      kind: z.literal('typographic'),
      treatment: z.enum(['grid', 'monogram', 'bleed']),
    }),
  ]),
  alwaysFeature: z.boolean().default(false),
  body: z.string().optional(),
});

const linkSchema = z.object({
  label: z.string(),
  href: z.string(),
});

export const featuredWorkSchema = z.object({
  eyebrow: z.string().default('Selected work'),
  title: z.string(),
  count: z.number().int().min(1).max(6).default(3),
  viewAll: linkSchema.optional(),
});

export type Project = z.infer<typeof projectSchema>;
export type FeaturedWorkData = z.infer<typeof featuredWorkSchema>;

export const featuredWorkCollection = {
  collection: 'featured-work',
  schema: featuredWorkSchema,
};

export const projectsCollection = {
  collection: 'projects',
  schema: projectSchema,
};
