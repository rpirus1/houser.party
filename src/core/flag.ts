/**
 * "Wrong subgenre?" flags (G-01, D65): validation of what the browser sends, and the grouping the
 * admin list shows. Pure: the route passes in the known subgenre slugs and the stored rows.
 *
 * A flag says "I think this track is not <labelled>; I would call it <suggested>" (or `other`,
 * "not sure, just not <labelled>"). Nothing identifying is part of it: no id, no IP, no agent.
 */

/** Largest body `/api/flag` reads, in bytes. */
export const MAX_FLAG_BODY_BYTES = 1024;

export const FLAG_SOURCES = ['daily', 'practice'] as const;
export type FlagSource = (typeof FLAG_SOURCES)[number];

/** `suggested` when the player is not sure what it is, only that the label is wrong. */
export const NOT_SURE = 'other';

/** Track ids are kebab-case slugs of "artist title" (content/tracks), at most 120 characters. */
export const TRACK_ID_RE = /^[a-z0-9][a-z0-9-]{0,119}$/;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface Flag {
  track: string;
  labelled: string;
  suggested: string;
  source: FlagSource;
  /** `YYYY-MM-DD`: the game's date (daily), or the day it was flagged (practice). */
  date: string;
}

export type FlagResult = { ok: true; flag: Flag } | { ok: false; error: string };

const byteLength = (s: string): number => new TextEncoder().encode(s).length;

function isRealDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const KEYS: readonly string[] = ['track', 'labelled', 'suggested', 'source', 'date'];

/**
 * Validate a request body. `known` is every published subgenre slug. The labelled subgenre must be
 * known, `suggested` must be known or `other`, and the two must differ.
 */
export function parseFlag(body: string | null, known: readonly string[]): FlagResult {
  if (body === null || byteLength(body) > MAX_FLAG_BODY_BYTES) {
    return { ok: false, error: 'body too large' };
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, error: 'body is not JSON' };
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) {
    return { ok: false, error: 'body must be a JSON object' };
  }
  const o = json as Record<string, unknown>;
  for (const key of Object.keys(o)) {
    if (!KEYS.includes(key)) return { ok: false, error: `unexpected prop: ${key}` };
  }
  const { track, labelled, suggested, source, date } = o;
  if (typeof track !== 'string' || !TRACK_ID_RE.test(track)) {
    return { ok: false, error: 'bad or missing prop: track' };
  }
  if (typeof labelled !== 'string' || !known.includes(labelled)) {
    return { ok: false, error: 'bad or missing prop: labelled' };
  }
  if (typeof suggested !== 'string' || (suggested !== NOT_SURE && !known.includes(suggested))) {
    return { ok: false, error: 'bad or missing prop: suggested' };
  }
  if (suggested === labelled) return { ok: false, error: 'suggested must differ from labelled' };
  if (source !== 'daily' && source !== 'practice') {
    return { ok: false, error: 'bad or missing prop: source' };
  }
  if (typeof date !== 'string' || !isRealDate(date)) {
    return { ok: false, error: 'bad or missing prop: date' };
  }
  return { ok: true, flag: { track, labelled, suggested, source, date } };
}

// ------------------------------------------------------------------------------ admin grouping

/** One stored flag, as the admin query returns it. */
export interface FlagRow {
  track_id: string;
  labelled: string;
  suggested: string;
  game_date: string | null;
  created_at: string;
}

export interface FlaggedTrack {
  track: string;
  labelled: string;
  /** Most chosen first; ties by name. */
  suggestions: { suggested: string; count: number }[];
  total: number;
  /** `YYYY-MM-DD` of the first and last flag. */
  first: string;
  last: string;
}

const dayOf = (r: FlagRow): string => r.created_at.slice(0, 10) || (r.game_date ?? '');

/**
 * Group open flags by track and labelled subgenre (a track relabelled between two flags is two
 * entries), most flagged first, then the most recent.
 */
export function groupFlags(rows: readonly FlagRow[]): FlaggedTrack[] {
  const groups = new Map<string, FlagRow[]>();
  for (const r of rows) {
    const key = `${r.track_id}\u0000${r.labelled}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const out: FlaggedTrack[] = [];
  for (const g of groups.values()) {
    const first = g[0];
    if (!first) continue;
    const counts = new Map<string, number>();
    for (const r of g) counts.set(r.suggested, (counts.get(r.suggested) ?? 0) + 1);
    const days = g.map(dayOf).sort();
    out.push({
      track: first.track_id,
      labelled: first.labelled,
      suggestions: [...counts]
        .map(([suggested, count]) => ({ suggested, count }))
        .sort((a, b) => b.count - a.count || a.suggested.localeCompare(b.suggested)),
      total: g.length,
      first: days[0] ?? '',
      last: days[days.length - 1] ?? '',
    });
  }
  return out.sort(
    (a, b) => b.total - a.total || b.last.localeCompare(a.last) || a.track.localeCompare(b.track),
  );
}
