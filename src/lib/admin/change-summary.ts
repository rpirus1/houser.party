/**
 * What Publish shows (P-01b): per subgenre, how the track files on `curation` differ from `main`.
 * Pure: two sets of file texts in, a list of changes out.
 *
 * Counts follow what a listener of the site would notice:
 *   - approved:      newly in the ranking (not approved in `main`)
 *   - removed:       was approved, no longer is (rejected, back to candidate, or gone)
 *   - rankChanges:   approved in both, in a different place relative to the other tracks approved
 *                    in both, with either rank in the top 10. A track that only shifts because
 *                    another was added or removed is not a change.
 *   - movedIn/Out:   the id is in another file now (a move touches both files, so both are in the
 *                    changed set)
 *   - rejects:       tracks that became rejected
 *   - added:         tracks that were not in any changed file before
 */
import { PUBLISHED_COUNT, normalizeOrder } from '../../core/curate';
import { scanTracks } from '../curate/known-index';
import { parseFile, titleize } from '../curate/snapshot';
import { readCompareMeta } from './compare-edit';
import type { CompareChange } from './compare-line';

export type { CompareChange };
import { readTracks } from '../curate/yaml-edit';

export interface TrackRef {
  id: string;
  title: string;
  artist: string;
}
export interface RankChange extends TrackRef {
  from: number;
  to: number;
}
export interface SubgenreChange {
  slug: string;
  name: string;
  approved: TrackRef[];
  removed: TrackRef[];
  rankChanges: RankChange[];
  movedIn: (TrackRef & { from: string })[];
  movedOut: (TrackRef & { to: string })[];
  rejects: number;
  added: number;
}

interface Seen {
  slug: string;
  status: string;
  /** 1-based rank among the approved of its file; `undefined` if not approved. */
  rank?: number;
  ref: TrackRef;
}

function index(files: ReadonlyMap<string, string | undefined>): Map<string, Seen> {
  const out = new Map<string, Seen>();
  for (const [slug, text] of files) {
    if (text === undefined) continue;
    let rank = 0;
    for (const t of normalizeOrder(readTracks(parseFile(slug, text)))) {
      const ref = { id: t.id, title: t.title, artist: t.artist_display };
      const approved = t.status === 'approved';
      out.set(t.id, { slug, status: t.status, ...(approved ? { rank: ++rank } : {}), ref });
    }
  }
  return out;
}

/**
 * `before` and `after` map slug → file text (`undefined`: the file does not exist on that side).
 * Only changed files need to be passed. Subgenres with no visible change are left out.
 */
export function summarizeChanges(
  before: ReadonlyMap<string, string | undefined>,
  after: ReadonlyMap<string, string | undefined>,
  names: ReadonlyMap<string, string> = new Map(),
): SubgenreChange[] {
  const was = index(before);
  const now = index(after);
  const rows = new Map<string, SubgenreChange>();
  const row = (slug: string) => {
    let r = rows.get(slug);
    if (!r) {
      r = {
        slug,
        name: names.get(slug) ?? titleize(slug),
        approved: [],
        removed: [],
        rankChanges: [],
        movedIn: [],
        movedOut: [],
        rejects: 0,
        added: 0,
      };
      rows.set(slug, r);
    }
    return r;
  };

  for (const [id, b] of was) {
    const a = now.get(id);
    if (!a) {
      if (b.status === 'approved') row(b.slug).removed.push(b.ref);
      continue;
    }
    if (a.slug !== b.slug) {
      row(b.slug).movedOut.push({ ...b.ref, to: a.slug });
      row(a.slug).movedIn.push({ ...a.ref, from: b.slug });
      continue;
    }
    const r = () => row(a.slug);
    if (b.status !== 'approved' && a.status === 'approved') r().approved.push(a.ref);
    if (b.status === 'approved' && a.status !== 'approved') r().removed.push(a.ref);
    if (b.status !== 'rejected' && a.status === 'rejected') r().rejects += 1;
  }
  for (const [id, a] of now) {
    if (was.has(id)) continue;
    const r = row(a.slug);
    r.added += 1;
    if (a.status === 'approved') r.approved.push(a.ref);
    if (a.status === 'rejected') r.rejects += 1;
  }

  // Rank changes: order of the tracks approved on both sides, per file.
  for (const slug of new Set([...before.keys(), ...after.keys()])) {
    const common = [...was]
      .filter(
        ([id, b]) => b.slug === slug && b.rank !== undefined && now.get(id)?.rank !== undefined,
      )
      .filter(([id]) => now.get(id)?.slug === slug)
      .map(([id, b]) => ({ id, b, a: now.get(id) as Seen }));
    const byBefore = [...common].sort((x, y) => (x.b.rank as number) - (y.b.rank as number));
    const byAfter = [...common].sort((x, y) => (x.a.rank as number) - (y.a.rank as number));
    byBefore.forEach((c, i) => {
      if (byAfter[i]?.id === c.id) return;
      const from = c.b.rank as number;
      const to = c.a.rank as number;
      if (Math.min(from, to) > PUBLISHED_COUNT) return;
      row(slug).rankChanges.push({ ...c.a.ref, from, to });
    });
  }

  return [...rows.values()]
    .filter(
      (r) =>
        r.approved.length +
          r.removed.length +
          r.rankChanges.length +
          r.movedIn.length +
          r.movedOut.length +
          r.rejects +
          r.added >
        0,
    )
    .sort((x, y) => x.slug.localeCompare(y.slug));
}

// ---------------------------------------------------------------- compare pages (P-01e)

/**
 * Compare pages whose chosen tracks differ between `before` and `after` (slug → file text).
 * `tracks` is slug → track file text of the subgenres involved, to name the chosen tracks.
 */
export function summarizeCompareChanges(
  before: ReadonlyMap<string, string | undefined>,
  after: ReadonlyMap<string, string | undefined>,
  tracks: ReadonlyMap<string, string>,
): CompareChange[] {
  const out: CompareChange[] = [];
  for (const slug of [...after.keys()].sort()) {
    const now = after.get(slug);
    const was = before.get(slug);
    const b = now === undefined ? null : readCompareMeta(now);
    if (!b) continue;
    const a = was === undefined ? null : readCompareMeta(was);
    for (const side of ['a', 'b'] as const) {
      const pick = side === 'a' ? b.trackA : b.trackB;
      const prev = side === 'a' ? a?.trackA : a?.trackB;
      if (pick === prev) continue;
      const sub = side === 'a' ? b.subgenreA : b.subgenreB;
      const found = pick ? scanTracks(tracks.get(sub) ?? '').find((t) => t.id === pick) : undefined;
      out.push({
        slug,
        title: b.title || slug,
        side,
        to: pick ? { id: pick, title: found?.title ?? pick, artist: found?.artist ?? '' } : null,
      });
    }
  }
  return out;
}
