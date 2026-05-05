import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { heroCollection } from './components/ccms/hero/hero.schema';
import { navCollection } from './components/ccms/nav/nav.schema';
import { featuredWorkCollection } from './components/ccms/featured-work/featured-work.schema';
import { projectsCollection } from './components/ccms/featured-work/featured-work.schema';

export const collections = {
  [projectsCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/projects' }),
    schema: projectsCollection.schema,
  }),
  [featuredWorkCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/featured-work' }),
    schema: featuredWorkCollection.schema,
  }),
  [navCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/nav' }),
    schema: navCollection.schema,
  }),
  [heroCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/hero' }),
    schema: heroCollection.schema,
  }),
};
