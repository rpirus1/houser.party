import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { comparisonSchema, subgenreSchema, trackFileSchema } from './core/content-schema';

// Files and folders starting with `_` (e.g. `content/_example/`) are ignored by `glob`.
// Use `publishedOnly(entries, import.meta.env.DEV)` from `core/content-schema` when listing entries.

const subgenres = defineCollection({
  loader: glob({ pattern: '[^_]*.md', base: './content/subgenres' }),
  schema: subgenreSchema,
});

const comparisons = defineCollection({
  loader: glob({ pattern: '[^_]*.md', base: './content/comparisons' }),
  schema: comparisonSchema,
});

const tracks = defineCollection({
  loader: glob({ pattern: '[^_]*.yaml', base: './content/tracks' }),
  schema: trackFileSchema,
});

export const collections = { subgenres, comparisons, tracks };
