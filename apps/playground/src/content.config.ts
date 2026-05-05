import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { heroCollection } from './elements/hero/hero.schema';
import { navCollection } from './elements/nav/nav.schema';
import {
  featuredWorkCollection,
  projectsCollection,
} from './elements/featured-work/featured-work.schema';

export const collections = {
  [heroCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.md', base: './src/content/hero' }),
    schema: heroCollection.schema,
  }),
  [navCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.md', base: './src/content/nav' }),
    schema: navCollection.schema,
  }),
  [featuredWorkCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.md', base: './src/content/featured-work' }),
    schema: featuredWorkCollection.schema,
  }),
  [projectsCollection.collection]: defineCollection({
    loader: glob({ pattern: '**/*.md', base: './src/content/projects' }),
    schema: projectsCollection.schema,
  }),
};
