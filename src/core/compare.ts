/**
 * Helpers for the compare pages (W2-03). Pure: no I/O, no framework imports.
 *
 * A comparison is a pair of subgenres, `a` and `b`; its page plays one track from each and
 * switches between them at the same position (D15).
 */
import type { Comparison, TrackFile } from './content-schema';
import { SLUG_RE } from './slug';
import { previewKeyFor, topReferenceTracks } from './reference-tracks';

export type Side = 'a' | 'b';
export type CueSide = Side | 'both';
export type Cue = Comparison['cues'][number];

// ------------------------------------------------------------------ pair slug

export const PAIR_SEPARATOR = '-vs-';

/** `deep-house`, `tech-house` → `deep-house-vs-tech-house` (the comparison's file name and URL). */
export function buildPairSlug(a: string, b: string): string {
  return `${a}${PAIR_SEPARATOR}${b}`;
}

/**
 * Splits a pair slug into its two subgenre slugs, or `null` when it is not exactly two different
 * slugs around one `-vs-`. (A subgenre slug never contains `-vs-`, so the split is unambiguous.)
 */
export function parsePairSlug(slug: string): { a: string; b: string } | null {
  const parts = slug.split(PAIR_SEPARATOR);
  if (parts.length !== 2) return null;
  const [a, b] = parts as [string, string];
  if (!SLUG_RE.test(a) || !SLUG_RE.test(b) || a === b) return null;
  return { a, b };
}

// --------------------------------------------------------------------- tracks

export interface CompareTrack {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  /** `/api/previews` key, resolved only when someone presses play. */
  readonly previewKey: string;
  /** `true` when the comparison names this track; `false` when it is the top-ranked fallback. */
  readonly chosen: boolean;
}

type TrackPick = Pick<Comparison, 'subgenre_a' | 'subgenre_b' | 'track_a' | 'track_b'>;

function pickTrack(
  side: Side,
  c: TrackPick,
  files: ReadonlyMap<string, TrackFile>,
): CompareTrack | null {
  const wanted = side === 'a' ? c.track_a : c.track_b;
  const own = files.get(side === 'a' ? c.subgenre_a : c.subgenre_b);

  if (wanted !== undefined) {
    // The named track must be approved and playable. It normally lives in the side's own file, but
    // any file is accepted (the content graph check only requires the id to exist somewhere).
    for (const file of [own, ...files.values()]) {
      const t = file?.tracks.find((x) => x.id === wanted && x.status === 'approved');
      const previewKey = t ? previewKeyFor(t.providers) : null;
      if (t && previewKey) {
        return { id: t.id, title: t.title, artist: t.artist_display, previewKey, chosen: true };
      }
    }
  }

  const top = topReferenceTracks(own, 1)[0];
  return top
    ? {
        id: top.id,
        title: top.title,
        artist: top.artist,
        previewKey: top.previewKey,
        chosen: false,
      }
    : null;
}

/**
 * The two tracks a compare page plays. A side uses `track_a` / `track_b` when it is set, approved
 * and has a provider id; otherwise the top-ranked track of that subgenre (D34); otherwise `null`.
 */
export function resolveComparisonTracks(
  c: TrackPick,
  files: ReadonlyMap<string, TrackFile>,
): { a: CompareTrack | null; b: CompareTrack | null } {
  return { a: pickTrack('a', c, files), b: pickTrack('b', c, files) };
}

// ----------------------------------------------------------------------- cues

export interface GroupedCues {
  readonly a: Cue[];
  readonly b: Cue[];
  readonly both: Cue[];
}

/** Cues by the side they describe, in file order. */
export function groupCues(cues: readonly Cue[]): GroupedCues {
  const out: GroupedCues = { a: [], b: [], both: [] };
  for (const c of cues) out[c.side].push(c);
  return out;
}

/** "from ~0:10": loosely phrased, because the time is a pointer, not a promise. */
export function formatCueTime(at: number): string {
  const t = Math.max(0, Math.round(at));
  return `from ~${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/**
 * Where a cue's button should seek, or `null` for a cue without `at` (rendered as plain text). A
 * shared cue (`both`) seeks on whichever side is selected.
 */
export function cueSeek(cue: Cue, selected: Side): { side: Side; at: number } | null {
  if (cue.at === undefined) return null;
  return { side: cue.side === 'both' ? selected : cue.side, at: cue.at };
}

// ------------------------------------------------------------------ body / FAQ

export interface BodySection {
  readonly heading: string;
  /** Plain text, markdown stripped, paragraphs joined by a space. */
  readonly text: string;
}

function plain(md: string): string {
  return md
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|\*|_|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The level-2 sections of a comparison body. Deeper headings stay inside their section's text. */
export function bodySections(markdown: string | undefined): BodySection[] {
  if (!markdown) return [];
  const out: { heading: string; lines: string[] }[] = [];
  for (const line of markdown.split(/\r?\n/)) {
    const h = /^##\s+(.+?)\s*$/.exec(line);
    if (h) out.push({ heading: plain(h[1] ?? ''), lines: [] });
    else out.at(-1)?.lines.push(line);
  }
  return out.map((s) => ({ heading: s.heading, text: plain(s.lines.join('\n')) }));
}

/** The question a body section answers, or `null` when its heading has no natural question. */
function questionFor(heading: string, a: string, b: string): string | null {
  const h = heading.toLowerCase();
  if (/\btell\b.*\bapart\b/.test(h)) return `What is the difference between ${a} and ${b}?`;
  if (/\boverlap/.test(h)) return `Where do ${a} and ${b} overlap?`;
  if (/\bquick test\b/.test(h)) return `What is a quick test to tell ${a} from ${b}?`;
  return null;
}

export interface FaqInput {
  nameA: string;
  nameB: string;
  summary: string;
  sections: readonly BodySection[];
}

/**
 * schema.org `FAQPage` built from text that is visible on the page: the summary answers "How do
 * you tell A from B?", and each body section with a natural question adds one more.
 */
export function comparisonFaqPage({ nameA, nameB, summary, sections }: FaqInput) {
  const q = (name: string, text: string) => ({
    '@type': 'Question',
    name,
    acceptedAnswer: { '@type': 'Answer', text },
  });
  const extra = sections.flatMap((s) => {
    const name = questionFor(s.heading, nameA, nameB);
    return name && s.text ? [q(name, s.text)] : [];
  });
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [q(`How do you tell ${nameA} from ${nameB}?`, summary), ...extra],
  };
}
