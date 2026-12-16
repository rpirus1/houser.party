/**
 * Content schemas and graph checks. Pure: no I/O, no framework imports.
 * Shared by `src/content.config.ts` (Astro collections) and `scripts/validate-content.ts`.
 */
import { z } from 'astro/zod';
import { SLUG_RE } from './slug';

export { SLUG_RE };

// ---------------------------------------------------------------- primitives

export const slugSchema = z
  .string()
  .regex(SLUG_RE, 'must be a lowercase kebab-case slug (e.g. "afro-house")');

export const statusSchema = z.enum(['draft', 'reviewed']);
export type ContentStatus = z.infer<typeof statusSchema>;

const dnaValue = z.number().int().min(0).max(10);

export const dnaSchema = z.object({
  tempo: dnaValue,
  groove: dnaValue,
  percussion: dnaValue,
  melody: dnaValue,
  vocals: dnaValue,
  energy: dnaValue,
});

/** `at` is seconds into the 30 s preview. */
export const cueSchema = z.object({
  text: z.string().trim().min(1),
  at: z.number().min(0).max(30).optional(),
});

const sourceSchema = z.object({
  title: z.string().trim().min(1),
  url: z.url(),
});

function wordCount(s: string): number {
  return s.trim().split(/\s+/).filter(Boolean).length;
}

// ----------------------------------------------------------------- subgenres

export const SUMMARY_MAX_WORDS = 60;
/** The first line on a page and on cards: a feeling or a scene (docs/voice.md). */
export const TAGLINE_MAX_CHARS = 45;

const taglineSchema = z
  .string()
  .trim()
  .min(1)
  .max(TAGLINE_MAX_CHARS, `tagline must be at most ${TAGLINE_MAX_CHARS} characters`)
  .optional();

export const subgenreSchema = z
  .object({
    name: z.string().trim().min(1),
    family: z.enum(['house', 'neighbour']),
    dna: dnaSchema,
    bpm_min: z.number().int().min(60).max(220),
    bpm_max: z.number().int().min(60).max(220),
    era: z.string().trim().min(1),
    tagline: taglineSchema,
    summary: z
      .string()
      .trim()
      .min(1)
      .refine((s) => wordCount(s) <= SUMMARY_MAX_WORDS, {
        message: `summary must be at most ${SUMMARY_MAX_WORDS} words`,
      }),
    cues: z.array(cueSchema).min(3).max(5),
    relations: z.object({
      related: z.array(slugSchema).default([]),
      often_confused: z.array(slugSchema).default([]),
      evolved_from: z.array(slugSchema).default([]),
    }),
    anchors: z.object({
      artists: z.array(z.string().trim().min(1)).default([]),
      labels: z.array(z.string().trim().min(1)).default([]),
    }),
    discogs_styles: z.array(z.string().trim().min(1)).default([]),
    sources: z.array(sourceSchema).min(2),
    status: statusSchema,
  })
  .refine((v) => v.bpm_min <= v.bpm_max, {
    message: 'bpm_min must be <= bpm_max',
    path: ['bpm_min'],
  });
export type Subgenre = z.infer<typeof subgenreSchema>;

// --------------------------------------------------------------- comparisons

/** Filename (= slug) of a comparison is `<subgenre_a>-vs-<subgenre_b>`. */
export const comparisonSchema = z
  .object({
    subgenre_a: slugSchema,
    subgenre_b: slugSchema,
    title: z.string().trim().min(1),
    tagline: taglineSchema,
    summary: z
      .string()
      .trim()
      .min(1)
      .refine((s) => wordCount(s) <= SUMMARY_MAX_WORDS, {
        message: `summary must be at most ${SUMMARY_MAX_WORDS} words`,
      }),
    /** Which side a cue describes; `both` for a shared feature. */
    cues: z.array(cueSchema.extend({ side: z.enum(['a', 'b', 'both']).default('both') })).min(2),
    track_a: z.string().trim().min(1).optional(),
    track_b: z.string().trim().min(1).optional(),
    status: statusSchema,
  })
  .refine((v) => v.subgenre_a !== v.subgenre_b, {
    message: 'subgenre_a and subgenre_b must differ',
    path: ['subgenre_b'],
  });
export type Comparison = z.infer<typeof comparisonSchema>;

// -------------------------------------------------------------------- tracks

export const trackSchema = z.object({
  id: z.string().trim().min(1),
  title: z.string().trim().min(1),
  artist_display: z.string().trim().min(1),
  providers: z
    .object({
      deezer_id: z.number().int().positive().optional(),
      itunes_id: z.number().int().positive().optional(),
      isrc: z
        .string()
        .regex(/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/, 'ISRC is 12 characters, e.g. "GBAYE0601498"')
        .optional(),
    })
    .default({}),
  bpm: z.number().positive().optional(),
  preview_duration: z.number().positive().optional(),
  labels: z
    .array(
      z.object({
        subgenre: slugSchema,
        confidence: z.number().min(0).max(1),
        source: z.string().trim().min(1),
      }),
    )
    .default([]),
  status: z.enum(['candidate', 'approved', 'rejected']),
  notes: z.string().optional(),
});
export type Track = z.infer<typeof trackSchema>;

/** One YAML file per subgenre (`content/tracks/<slug>.yaml`). */
export const trackFileSchema = z.object({ tracks: z.array(trackSchema).default([]) });
export type TrackFile = z.infer<typeof trackFileSchema>;

// ------------------------------------------------------------ publishedOnly

/**
 * Keeps only `reviewed` entries. Drafts are let through only when `includeDrafts` is true
 * (pass `import.meta.env.DEV`). The default is the safe one: production behaviour.
 */
export function publishedOnly<T extends { data: { status: ContentStatus } }>(
  entries: readonly T[],
  includeDrafts = false,
): T[] {
  return includeDrafts ? [...entries] : entries.filter((e) => e.data.status === 'reviewed');
}

// -------------------------------------------------------------- graph checks

export interface Issue {
  /** File the issue belongs to, relative to the content root (e.g. `subgenres/afro-house.md`). */
  file: string;
  message: string;
}

export interface ContentSet {
  /** slug → parsed subgenre */
  subgenres: ReadonlyMap<string, Subgenre>;
  /** slug (`<a>-vs-<b>`) → parsed comparison */
  comparisons: ReadonlyMap<string, Comparison>;
  /** subgenre slug → parsed track file */
  tracks: ReadonlyMap<string, TrackFile>;
}

export const MIN_OFTEN_CONFUSED = 2;

const subgenreFile = (slug: string) => `subgenres/${slug}.md`;
const comparisonFile = (slug: string) => `comparisons/${slug}.md`;
const trackFile = (slug: string) => `tracks/${slug}.yaml`;

type SymmetricKey = 'related' | 'often_confused';

export function checkSubgenreGraph(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  const { subgenres } = set;

  for (const [slug, sg] of subgenres) {
    const file = subgenreFile(slug);

    for (const key of ['related', 'often_confused', 'evolved_from'] as const) {
      const targets = sg.relations[key];
      if (new Set(targets).size !== targets.length) {
        issues.push({ file, message: `relations.${key} lists the same slug twice` });
      }
      for (const target of targets) {
        if (target === slug) {
          issues.push({ file, message: `relations.${key} points at itself ("${target}")` });
        } else if (!subgenres.has(target)) {
          issues.push({
            file,
            message: `relations.${key} references unknown subgenre "${target}"`,
          });
        }
      }
    }

    for (const key of ['related', 'often_confused'] as SymmetricKey[]) {
      for (const target of sg.relations[key]) {
        const other = subgenres.get(target);
        if (other && target !== slug && !other.relations[key].includes(slug)) {
          issues.push({
            file,
            message: `relations.${key} is not symmetric: "${slug}" lists "${target}" but "${target}" does not list "${slug}"`,
          });
        }
      }
    }

    for (const target of sg.relations.evolved_from) {
      const other = subgenres.get(target);
      if (other?.relations.evolved_from.includes(slug)) {
        issues.push({
          file,
          message: `relations.evolved_from is circular: "${slug}" and "${target}" each evolved from the other`,
        });
      }
    }

    if (sg.relations.often_confused.length < MIN_OFTEN_CONFUSED) {
      issues.push({
        file,
        message: `needs at least ${MIN_OFTEN_CONFUSED} often_confused entries (has ${sg.relations.often_confused.length}); the game builds its distractors from them`,
      });
    }
  }
  return issues;
}

export function checkComparisonGraph(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  for (const [slug, c] of set.comparisons) {
    const file = comparisonFile(slug);
    for (const key of ['subgenre_a', 'subgenre_b'] as const) {
      if (!set.subgenres.has(c[key])) {
        issues.push({ file, message: `${key} references unknown subgenre "${c[key]}"` });
      }
    }
    const expected = `${c.subgenre_a}-vs-${c.subgenre_b}`;
    if (slug !== expected) {
      issues.push({
        file,
        message: `file name should be "${expected}.md" to match subgenre_a/subgenre_b`,
      });
    }
  }
  return issues;
}

export function checkTrackGraph(set: ContentSet): Issue[] {
  const issues: Issue[] = [];
  const seenIds = new Map<string, string>();

  for (const [slug, tf] of set.tracks) {
    const file = trackFile(slug);
    if (!set.subgenres.has(slug)) {
      issues.push({ file, message: `no subgenre "${slug}" for this track file` });
    }
    for (const t of tf.tracks) {
      const prev = seenIds.get(t.id);
      if (prev !== undefined) {
        issues.push({ file, message: `duplicate track id "${t.id}" (also in ${prev})` });
      }
      seenIds.set(t.id, file);
      for (const l of t.labels) {
        if (!set.subgenres.has(l.subgenre)) {
          issues.push({
            file,
            message: `track "${t.id}": label references unknown subgenre "${l.subgenre}"`,
          });
        }
      }
    }
  }

  const known = new Set(seenIds.keys());
  for (const [slug, c] of set.comparisons) {
    for (const key of ['track_a', 'track_b'] as const) {
      const id = c[key];
      if (id !== undefined && !known.has(id)) {
        issues.push({
          file: comparisonFile(slug),
          message: `${key} references unknown track id "${id}"`,
        });
      }
    }
  }
  return issues;
}

export function checkContentGraph(set: ContentSet): Issue[] {
  return [...checkSubgenreGraph(set), ...checkComparisonGraph(set), ...checkTrackGraph(set)];
}

/** Files still at `status: draft` (not an error: informational). */
export function listDrafts(set: ContentSet): string[] {
  const out: string[] = [];
  for (const [slug, v] of set.subgenres) if (v.status === 'draft') out.push(subgenreFile(slug));
  for (const [slug, v] of set.comparisons) if (v.status === 'draft') out.push(comparisonFile(slug));
  return out.sort();
}

// ------------------------------------------------------------- error output

/** Turns a zod error into readable one-line messages: `dna.tempo: Too big: …`. */
export function formatZodError(error: z.ZodError): string[] {
  return error.issues.map((i) => {
    const path = i.path.map(String).join('.');
    return path ? `${path}: ${i.message}` : i.message;
  });
}
