/**
 * A cheap read of the track files for the Worker (P-01b fix). The Workers free plan allows about
 * 10 ms of CPU per request; parsing the 15 track files as YAML takes 65–130 ms, and doing it once
 * per search hit took over a second. So the admin API reads what it only needs to *look at* (ids,
 * Deezer ids, ISRCs, titles, artists, status, label confidence) with a line scan of the text,
 * about 100× cheaper. Files are only parsed as YAML when one is about to be edited.
 *
 * The scan relies on the layout the writers produce (`renderDoc`, `find-candidates`): tracks at
 * two spaces, their keys at four, `providers` and `labels` entries deeper. A test runs it over
 * every real file and compares with the full parse, so a drift in the layout fails there.
 */
import type { CurateStatus, CurateSummary } from '../../core/curate';
import { summarize } from '../../core/curate';
import { trackKey } from '../../../scripts/lib/candidates';
import { titleize, type SubgenreOverview } from './snapshot';

export interface LightLabel {
  subgenre: string;
  confidence: number;
  source: string;
}
export interface LightTrack {
  id: string;
  title: string;
  artist: string;
  deezerId?: number;
  itunesId?: number;
  isrc?: string;
  status: CurateStatus;
  labels: LightLabel[];
}

/** The text of a YAML scalar on one line: quotes removed, a trailing ` # comment` dropped. */
export function scalar(raw: string): string {
  const v = raw.replace(/\r$/, '').trim();
  if (v.startsWith("'")) {
    const end = v.lastIndexOf("'");
    return v.slice(1, end > 0 ? end : undefined).replace(/''/g, "'");
  }
  if (v.startsWith('"')) {
    const end = v.lastIndexOf('"');
    const inner = v.slice(0, end > 0 ? end + 1 : undefined);
    try {
      return JSON.parse(inner) as string;
    } catch {
      return inner.slice(1, -1);
    }
  }
  return v.replace(/\s+#.*$/, '');
}

const STATUSES: readonly string[] = ['approved', 'candidate', 'rejected'];

/** Tracks of one file, in file order. */
export function scanTracks(text: string): LightTrack[] {
  const out: LightTrack[] = [];
  let cur: LightTrack | undefined;
  let label: LightLabel | undefined;
  for (const line of text.split(/\r?\n/)) {
    let m: RegExpExecArray | null;
    if ((m = /^ {2}- id:\s*(.*)$/.exec(line))) {
      cur = { id: scalar(m[1] as string), title: '', artist: '', status: 'candidate', labels: [] };
      label = undefined;
      out.push(cur);
      continue;
    }
    if (!cur) continue;
    if ((m = /^ {4}(title|artist_display|status):\s*(.*)$/.exec(line))) {
      const v = scalar(m[2] as string);
      if (m[1] === 'title') cur.title = v;
      else if (m[1] === 'artist_display') cur.artist = v;
      else if (STATUSES.includes(v)) cur.status = v as CurateStatus;
    } else if ((m = /^ {6}(deezer_id|itunes_id|isrc):\s*(.*)$/.exec(line))) {
      const v = scalar(m[2] as string);
      if (m[1] === 'isrc') cur.isrc = v;
      else if (/^\d+$/.test(v)) {
        if (m[1] === 'itunes_id') cur.itunesId = Number(v);
        else cur.deezerId = Number(v);
      }
    } else if ((m = /^ {6}- subgenre:\s*(.*)$/.exec(line))) {
      label = { subgenre: scalar(m[1] as string), confidence: 0, source: '' };
      cur.labels.push(label);
    } else if (label && (m = /^ {8}(confidence|source):\s*(.*)$/.exec(line))) {
      const v = scalar(m[2] as string);
      if (m[1] === 'source') label.source = v;
      else label.confidence = Number(v);
    }
  }
  return out;
}

/** The overview row of a file without parsing it as YAML; same numbers as `buildOverviewRow`. */
export function lightOverviewRow(
  slug: string,
  text: string,
  names: ReadonlyMap<string, string>,
): SubgenreOverview {
  const summary: CurateSummary = summarize(scanTracks(text), slug, new Set(names.keys()));
  return { slug, name: names.get(slug) ?? titleize(slug), summary };
}

export interface Existing {
  slug: string;
  status: string;
}
export interface Probe {
  deezerId?: number | undefined;
  isrc?: string | undefined;
  artist: string;
  title: string;
}

/** Every track of every file, indexed for "is this song already here?". Built once per request. */
export interface ExistingIndex {
  /** Every track id, for making a new unique one. */
  ids: ReadonlySet<string>;
  find(probe: Probe): Existing | undefined;
}

export function buildExistingIndex(files: ReadonlyMap<string, string>): ExistingIndex {
  const ids = new Set<string>();
  const byDeezer = new Map<number, Existing>();
  const byIsrc = new Map<string, Existing>();
  const byKey = new Map<string, Existing>();
  // First file (in map order) wins, as in a file-by-file search.
  for (const [slug, text] of files) {
    for (const t of scanTracks(text)) {
      const at = { slug, status: t.status };
      ids.add(t.id);
      if (t.deezerId !== undefined && !byDeezer.has(t.deezerId)) byDeezer.set(t.deezerId, at);
      if (t.isrc && !byIsrc.has(t.isrc)) byIsrc.set(t.isrc, at);
      const key = trackKey(t.artist, t.title);
      if (!byKey.has(key)) byKey.set(key, at);
    }
  }
  return {
    ids,
    find(p) {
      const hit: Existing | undefined =
        (p.deezerId !== undefined ? byDeezer.get(p.deezerId) : undefined) ??
        (p.isrc ? byIsrc.get(p.isrc) : undefined) ??
        byKey.get(trackKey(p.artist, p.title));
      return hit;
    },
  };
}
