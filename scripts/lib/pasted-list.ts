/**
 * "Paste a list" (P-01d, source C): turn lines of "Artist – Title", copied by hand from a chart
 * page, into confident Deezer matches. No I/O: the Deezer search comes in through `SearchApi`.
 * Nothing here fetches a chart site (BeatStats answers bots with 403); the curator pastes text.
 */
import {
  artistDisplay,
  hasPreview,
  isUsableRelease,
  normalizeName,
  titleKey,
  type DeezerTopTrack,
} from './candidates.ts';
import { MAX_LIST_LINES } from '../../src/lib/curate/find-result.ts';

export { MAX_LIST_LINES };
export const MAX_LINE_CHARS = 200;

export interface ListLine {
  /** The line as pasted (trimmed), for reporting. */
  raw: string;
  artist: string;
  title: string;
}

export interface ParsedList {
  lines: ListLine[];
  /** Lines with no separator or an empty side. */
  malformed: string[];
  /** Lines beyond {@link MAX_LIST_LINES} that were not read. */
  ignored: number;
}

/** Numbering such as "1.", "12)", "03 -", "#4". */
const NUMBERING = /^\s*#?\d{1,3}\s*[.):]\s+|^\s*#?\d{1,3}\s+[-–—]\s+/;
/** A dash with spaces around it, or an en/em dash anywhere (artists like "Jay-Z" keep their hyphen). */
const SEPARATOR = /\s+[-–—]\s+|\s*[–—]\s*/;

/**
 * Blank lines and numbering are ignored; the first separator (`–`, `-` with spaces, `—`) splits
 * artist from title, so "Artist – Title - Radio Edit" keeps its suffix in the title.
 */
export function parseList(text: string): ParsedList {
  const lines: ListLine[] = [];
  const malformed: string[] = [];
  let ignored = 0;
  for (const rawLine of text.split(/\r?\n/)) {
    const raw = rawLine.trim();
    if (raw === '') continue;
    if (lines.length + malformed.length >= MAX_LIST_LINES) {
      ignored++;
      continue;
    }
    const body = raw.replace(NUMBERING, '').trim().slice(0, MAX_LINE_CHARS);
    const m = SEPARATOR.exec(body);
    if (!m) {
      malformed.push(raw);
      continue;
    }
    const artist = body.slice(0, m.index).trim();
    const title = body.slice(m.index + m[0].length).trim();
    if (artist === '' || title === '') malformed.push(raw);
    else lines.push({ raw, artist, title });
  }
  return { lines, malformed, ignored };
}

// ------------------------------------------------------------------ matching

export interface SearchApi {
  searchTracks(query: string): Promise<DeezerTopTrack[]>;
}

/** Deezer's field search first, then a plain query. Quotes inside the words are dropped. */
export function queriesFor(line: Pick<ListLine, 'artist' | 'title'>): string[] {
  const clean = (s: string) => s.replace(/"/g, ' ').replace(/\s+/g, ' ').trim();
  const a = clean(line.artist);
  const t = clean(line.title);
  return [`artist:"${a}" track:"${t}"`, `${a} ${t}`];
}

/** Does Deezer's credit match the artist that was typed (all of it, or one of several)? */
function sameArtist(credit: string, want: string): boolean {
  const w = normalizeName(want);
  const c = normalizeName(credit);
  if (c === w) return true;
  // "Kerri Chandler, Dennis Quin" vs "Kerri Chandler": every wanted name is in the credit.
  const parts = (s: string) =>
    s
      .split(/,|&|\band\b|\bx\b|\bfeat\.?\b|\bft\.?\b|\bvs\.?\b/i)
      .map(normalizeName)
      .filter(Boolean);
  const have = new Set(parts(credit));
  const wanted = parts(want);
  return wanted.length > 0 && wanted.every((p) => have.has(p));
}

export type Confidence = 'exact' | 'version';

/**
 * A match is confident when the artist is the same and the title is the same song: exactly
 * (normalised), or after dropping remix/edit/feat. suffixes on both sides (`titleKey`). Exact wins
 * over version; among equals the first Deezer returns (its own ranking) wins.
 */
export function pickMatch(
  rows: readonly DeezerTopTrack[],
  line: Pick<ListLine, 'artist' | 'title'>,
): { row: DeezerTopTrack; confidence: Confidence } | undefined {
  const wantTitle = normalizeName(line.title);
  const wantKey = titleKey(line.title);
  let version: DeezerTopTrack | undefined;
  for (const row of rows) {
    if (!hasPreview(row) || !isUsableRelease(row.title, row.duration)) continue;
    if (!sameArtist(artistDisplay(row as never) || row.artist?.name || '', line.artist)) continue;
    if (normalizeName(row.title) === wantTitle) return { row, confidence: 'exact' };
    if (!version && titleKey(row.title) === wantKey) version = row;
  }
  return version ? { row: version, confidence: 'version' } : undefined;
}

export type LineResult =
  | { line: ListLine; kind: 'match'; row: DeezerTopTrack; confidence: Confidence }
  | { line: ListLine; kind: 'unmatched' };

/** Tries the field query, then the plain one; stops at the first confident match. */
export async function matchLine(api: SearchApi, line: ListLine): Promise<LineResult> {
  for (const q of queriesFor(line)) {
    const hit = pickMatch(await api.searchTracks(q), line);
    if (hit) return { line, kind: 'match', ...hit };
  }
  return { line, kind: 'unmatched' };
}
