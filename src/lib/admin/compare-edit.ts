/**
 * Reading and editing the `track_a` / `track_b` lines of a comparison's front-matter (P-01e).
 * Line based, so nothing else in the file can change: the body, the cues, comments and quoting
 * stay byte-identical, and so do the line endings. No YAML parse (the Workers free plan allows
 * about 10 ms of CPU per request).
 */
import { scalar } from '../curate/known-index';

export type Side = 'a' | 'b';

const KEY: Record<Side, string> = { a: 'track_a', b: 'track_b' };

/** Index of the closing `---` of the front-matter, or -1 if the text has none. */
function closing(lines: readonly string[]): number {
  if (lines[0] !== '---') return -1;
  for (let i = 1; i < lines.length; i++) if (lines[i] === '---') return i;
  return -1;
}

export interface CompareMeta {
  subgenreA: string;
  subgenreB: string;
  title: string;
  status: string;
  /** The explicit picks; `undefined` = follow #1. */
  trackA?: string;
  trackB?: string;
}

/** The fields of the front-matter the admin needs, from its top-level `key: value` lines. */
export function readCompareMeta(text: string): CompareMeta | null {
  const lines = text.split(/\r?\n/);
  const end = closing(lines);
  if (end < 0) return null;
  const v: Record<string, string> = {};
  for (const line of lines.slice(1, end)) {
    const m = /^([a-z_]+):\s*(.*)$/.exec(line);
    if (
      m &&
      ['subgenre_a', 'subgenre_b', 'title', 'status', 'track_a', 'track_b'].includes(m[1] as string)
    ) {
      v[m[1] as string] = scalar(m[2] as string);
    }
  }
  if (!v['subgenre_a'] || !v['subgenre_b']) return null;
  return {
    subgenreA: v['subgenre_a'],
    subgenreB: v['subgenre_b'],
    title: v['title'] ?? '',
    status: v['status'] ?? '',
    ...(v['track_a'] ? { trackA: v['track_a'] } : {}),
    ...(v['track_b'] ? { trackB: v['track_b'] } : {}),
  };
}

/** A value that YAML reads back as the same string. Ids are slugs; the rest is quoted. */
function yamlValue(id: string): string {
  return /^[a-z][a-z0-9-]*$/i.test(id) && !/^(true|false|null|yes|no|on|off)$/i.test(id)
    ? id
    : `'${id.replace(/'/g, "''")}'`;
}

/**
 * `text` with `track_<side>` set to `id`, or removed when `id` is `null` ("follow #1"). Only that
 * line changes. A missing key is inserted where the existing files have it: `track_a` before
 * `track_b`, both before `status:`.
 */
export function setCompareTrack(text: string, side: Side, id: string | null): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const end = closing(lines);
  if (end < 0) throw new Error('no front-matter');
  const find = (key: string) =>
    lines.findIndex((l, i) => i > 0 && i < end && l.startsWith(`${key}:`));

  const at = find(KEY[side]);
  if (id === null) {
    if (at >= 0) lines.splice(at, 1);
  } else if (at >= 0) {
    lines[at] = `${KEY[side]}: ${yamlValue(id)}`;
  } else {
    const other = find(KEY[side === 'a' ? 'b' : 'a']);
    const status = find('status');
    let pos: number;
    if (side === 'a') pos = other >= 0 ? other : status >= 0 ? status : end;
    else pos = other >= 0 ? other + 1 : status >= 0 ? status : end;
    lines.splice(pos, 0, `${KEY[side]}: ${yamlValue(id)}`);
  }
  return lines.join(eol);
}
