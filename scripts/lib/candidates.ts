/**
 * Candidate-track logic for `scripts/find-candidates.ts`. No I/O: the Deezer calls come in through
 * the `DeezerApi` interface, so everything here is unit-testable with a fake.
 *
 * Why artist top lists and not text search: Deezer's `/search/track?q=artist:"Black Coffee"` is
 * fuzzy ("Bossa Nova Musician Artist" matches), and `label:` search matches album titles, not
 * labels (D26). So we resolve each anchor artist to an exact-name Deezer artist and take that
 * artist's top tracks. Labels in the front-matter stay a curation signal, not a search input.
 */
import { PREVIEW_SECONDS } from '../../src/lib/preview-provider.ts';
import { trackSchema, type Subgenre, type Track } from '../../src/core/content-schema.ts';

// ----------------------------------------------------------------- Deezer API

export interface DeezerArtist {
  id: number;
  name: string;
  nb_fan?: number;
}

/** A row of `/artist/{id}/top` (no BPM there). */
export interface DeezerTopTrack {
  id: number;
  title: string;
  duration?: number;
  preview?: string;
  readable?: boolean;
  artist?: { name?: string };
}

/** `/track/{id}`. `bpm` is 0 when Deezer does not know it. */
export interface DeezerTrackDetail {
  id: number;
  title: string;
  isrc?: string;
  duration?: number;
  preview?: string;
  readable?: boolean;
  bpm?: number;
  artist?: { name?: string };
  contributors?: { name?: string }[];
}

/** A Deezer playlist or album (P-01d): its title and (the first page of) its tracks. */
export interface DeezerPlaylist {
  /** Default `playlist`. */
  kind?: 'playlist' | 'album';
  id: number;
  title: string;
  tracks: DeezerTopTrack[];
}

export interface DeezerApi {
  searchArtists(name: string): Promise<DeezerArtist[]>;
  artistTop(artistId: number): Promise<DeezerTopTrack[]>;
  track(id: number): Promise<DeezerTrackDetail | null>;
  /** `null` when Deezer has no such playlist. Only the playlists and list modes call this. */
  playlist?(id: number): Promise<DeezerPlaylist | null>;
  /** `null` when Deezer has no such album. Same use as `playlist`. */
  album?(id: number): Promise<DeezerPlaylist | null>;
  /** `/search/track?q=…`, for the pasted-list mode. */
  searchTracks?(query: string): Promise<DeezerTopTrack[]>;
}

// ------------------------------------------------------------- normalisation

/** Lowercase, no diacritics, `&` → `and`, punctuation → single spaces. */
export function normalizeName(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/ł/g, 'l')
    .replace(/[&+]/g, ' and ') // "Klein + M.B.O." must find Deezer's "Klein & M.B.O."
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function slugify(s: string): string {
  return normalizeName(s).replace(/ /g, '-');
}

/**
 * Identity of a song across its releases: the title without bracketed versions ("(Edit)"),
 * " - Radio Edit" tails and "feat." credits. "Drive (feat. X) (Edit)" and "Drive" share a key.
 */
export function titleKey(title: string): string {
  const base = title
    .replace(/[([][^)\]]*[)\]]/g, ' ')
    .replace(/\s+[-–—]\s+.*$/, ' ')
    .replace(/\b(?:feat|ft|featuring)\.?\s.*$/i, ' ');
  return normalizeName(base) || normalizeName(title);
}

/** Dedupe key: same artist credit + same song. */
export function trackKey(artist: string, title: string): string {
  return `${normalizeName(artist)}|${titleKey(title)}`;
}

const MIN_SECONDS = 120;
const MAX_SECONDS = 600;
const SKIP_TITLE =
  /\b(?:remixes|dj mix|continuous mix|mixed by|megamix|acapella|a cappella|karaoke)\b|[([]\s*mixed\s*[)\]]/i;

/** Compilations, DJ mixes, snippets and vocal-only cuts do not make good ear-training anchors. */
export function isUsableRelease(title: string, duration: number | undefined): boolean {
  if (SKIP_TITLE.test(title)) return false;
  if (duration !== undefined && (duration < MIN_SECONDS || duration > MAX_SECONDS)) return false;
  return true;
}

// ------------------------------------------------------------ artist lookup

/**
 * Exact (normalised) name match only, most fans first. Returns undefined when Deezer has no
 * artist of that name: better to report it than to guess a lookalike.
 */
export function pickArtist(results: DeezerArtist[], name: string): DeezerArtist | undefined {
  const want = normalizeName(name);
  return results
    .filter((a) => normalizeName(a.name) === want)
    .sort((a, b) => (b.nb_fan ?? 0) - (a.nb_fan ?? 0))[0];
}

// ---------------------------------------------------------------- track ids

const ID_MAX = 60;

/** `black-coffee-superman`; falls back to `…-<deezer id>` when that id is already taken. */
export function makeTrackId(
  artist: string,
  title: string,
  deezerId: number,
  taken: ReadonlySet<string>,
): string {
  const base = slugify(`${artist} ${title}`).slice(0, ID_MAX).replace(/-+$/, '') || 'track';
  return taken.has(base) ? `${base}-${deezerId}` : base;
}

// -------------------------------------------------------------- known index

/** What is already in `content/tracks/*`, across all subgenres, so one song is never listed twice. */
export class KnownTracks {
  readonly ids = new Set<string>();
  private readonly deezer = new Set<number>();
  private readonly isrc = new Set<string>();
  private readonly keys = new Set<string>();

  add(t: Track): void {
    this.ids.add(t.id);
    if (t.providers.deezer_id !== undefined) this.deezer.add(t.providers.deezer_id);
    if (t.providers.isrc) this.isrc.add(t.providers.isrc);
    this.keys.add(trackKey(t.artist_display, t.title));
  }

  has(t: Track): boolean {
    return (
      this.ids.has(t.id) ||
      (t.providers.deezer_id !== undefined && this.deezer.has(t.providers.deezer_id)) ||
      (!!t.providers.isrc && this.isrc.has(t.providers.isrc)) ||
      this.keys.has(trackKey(t.artist_display, t.title))
    );
  }

  hasDeezerId(id: number): boolean {
    return this.deezer.has(id);
  }
}

// -------------------------------------------------------------------- merge

/** Entries that count towards the target: candidates under review and approved tracks. */
export function liveCount(tracks: readonly Track[]): number {
  return tracks.filter((t) => t.status !== 'rejected').length;
}

export interface MergeResult {
  tracks: Track[];
  added: Track[];
}

/**
 * Merge, never overwrite: existing entries (any status) are kept as they are, in order. New ones
 * are appended as candidates until `limit` non-rejected entries exist, skipping anything already
 * known (this file or `known`, which covers the other subgenre files). Because the target is a
 * total and not a number to add, a second run with unchanged input adds nothing.
 */
export function mergeTracks(
  existing: readonly Track[],
  incoming: readonly Track[],
  limit: number,
  known: KnownTracks = new KnownTracks(),
): MergeResult {
  const index = new KnownTracks();
  for (const t of existing) {
    index.add(t);
    known.add(t);
  }
  const tracks = [...existing];
  const added: Track[] = [];
  for (const t of incoming) {
    if (liveCount(tracks) >= limit) break;
    if (index.has(t) || known.has(t)) continue;
    const fresh: Track = { ...t, status: 'candidate', labels: [] };
    index.add(fresh);
    known.add(fresh);
    tracks.push(fresh);
    added.push(fresh);
  }
  return { tracks, added };
}

// ------------------------------------------------------------ building tracks

const ISRC_RE = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;

export function artistDisplay(d: DeezerTrackDetail): string {
  const names = [...new Set((d.contributors ?? []).map((c) => c.name?.trim()).filter(Boolean))];
  return names.length > 0 ? names.join(', ') : (d.artist?.name?.trim() ?? '');
}

/** True when the track has a playable preview. */
export function hasPreview(d: { preview?: string; readable?: boolean }): boolean {
  return !!d.preview && d.readable !== false;
}

export function buildTrack(
  d: DeezerTrackDetail,
  ctx: {
    anchorArtist: string;
    bpmMin: number;
    bpmMax: number;
    taken: ReadonlySet<string>;
    /** Replaces "Anchor artist: …" in the note, for tracks that did not come from an artist. */
    source?: string;
  },
): Track | undefined {
  const artist = artistDisplay(d);
  if (!artist || !d.title.trim() || !hasPreview(d)) return undefined;
  const bpm = d.bpm && d.bpm > 0 ? Math.round(d.bpm * 10) / 10 : undefined;
  const notes = [ctx.source ?? `Anchor artist: ${ctx.anchorArtist}`];
  if (bpm !== undefined && (bpm < ctx.bpmMin - 8 || bpm > ctx.bpmMax + 8)) {
    notes.push(
      `Deezer BPM ${bpm} is outside this style's ${ctx.bpmMin}–${ctx.bpmMax} (possibly a half/double-time or detection error)`,
    );
  }
  const track = {
    id: makeTrackId(artist, d.title, d.id, ctx.taken),
    title: d.title.trim(),
    artist_display: artist,
    providers: {
      deezer_id: d.id,
      ...(d.isrc && ISRC_RE.test(d.isrc) ? { isrc: d.isrc } : {}),
    },
    ...(bpm !== undefined ? { bpm } : {}),
    preview_duration: PREVIEW_SECONDS,
    labels: [],
    status: 'candidate' as const,
    notes: notes.join('; '),
  };
  const parsed = trackSchema.safeParse(track);
  return parsed.success ? parsed.data : undefined;
}

// ------------------------------------------------------------- the pipeline

export interface CollectOptions {
  /** Target number of non-rejected entries in the file. */
  limit: number;
  /** Fewer than this many entries is reported as a shortfall. Default 20. */
  min?: number;
  /** Anchor name → Deezer artist id, for names the exact-match lookup gets wrong. */
  overrides?: Readonly<Record<string, number>>;
  /**
   * Deezer playlists saved for this subgenre (P-01d). Their tracks form one more pool, taken
   * round-robin with the artists' so neither crowds out the other. Same filters as artist tracks.
   */
  playlists?: readonly DeezerPlaylist[];
  /** Leave the anchor artists out: only the playlists are searched. */
  skipArtists?: boolean;
}

export interface PlaylistOutcome {
  kind: 'playlist' | 'album';
  id: number;
  title: string;
  poolSize: number;
  added: number;
}

export interface ArtistOutcome {
  name: string;
  deezerId: number;
  /** Usable tracks in the artist's Deezer top list (previewable, deduped). */
  poolSize: number;
  added: number;
}

export interface CollectResult extends MergeResult {
  artists: ArtistOutcome[];
  playlists: PlaylistOutcome[];
  unresolved: string[];
  /** How many entries short of `min` the file is (0 = fine). */
  shortfall: number;
}

/** Round-robin over the lists so one prolific artist cannot crowd out the others. */
export function interleave<T>(lists: readonly (readonly T[])[], capPerList = Infinity): T[] {
  const out: T[] = [];
  const rounds = Math.min(capPerList, Math.max(0, ...lists.map((l) => l.length)));
  for (let i = 0; i < rounds; i++) {
    for (const list of lists) if (i < list.length) out.push(list[i] as T);
  }
  return out;
}

export async function collectSubgenre(
  subgenre: Pick<Subgenre, 'anchors' | 'bpm_min' | 'bpm_max'>,
  existing: readonly Track[],
  known: KnownTracks,
  api: DeezerApi,
  opts: CollectOptions,
): Promise<CollectResult> {
  const names = subgenre.anchors.artists;
  const artists: ArtistOutcome[] = [];
  const unresolved: string[] = [];
  const playlists: PlaylistOutcome[] = [];
  const pools: { anchor: string; t: DeezerTopTrack; playlist?: DeezerPlaylist }[][] = [];
  const poolCount = (opts.skipArtists ? 0 : names.length) + (opts.playlists?.length ?? 0);
  const cap = Math.max(8, Math.ceil(opts.limit / Math.max(1, poolCount)) + 2);

  // Nothing to find when the file already holds enough: skip the network entirely.
  if (liveCount(existing) < opts.limit) {
    for (const name of opts.skipArtists ? [] : names) {
      const override = opts.overrides?.[name];
      const artist =
        override !== undefined
          ? { id: override, name }
          : pickArtist(await api.searchArtists(name), name);
      if (!artist) {
        unresolved.push(name);
        continue;
      }
      const seen = new Set<string>();
      const usable = (await api.artistTop(artist.id)).filter((t) => {
        if (!hasPreview(t) || !isUsableRelease(t.title, t.duration)) return false;
        const k = titleKey(t.title);
        if (seen.has(k)) return false; // another release of a song already in this list
        seen.add(k);
        return true;
      });
      pools.push(usable.map((t) => ({ anchor: name, t })));
      artists.push({ name, deezerId: artist.id, poolSize: usable.length, added: 0 });
    }

    for (const pl of opts.playlists ?? []) {
      const seen = new Set<string>();
      const usable = pl.tracks.filter((t) => {
        if (!hasPreview(t) || !isUsableRelease(t.title, t.duration)) return false;
        const k = `${normalizeName(t.artist?.name ?? '')}|${titleKey(t.title)}`;
        if (seen.has(k)) return false; // another release of a song already in this playlist
        seen.add(k);
        return true;
      });
      const kind = pl.kind ?? 'playlist';
      pools.push(usable.map((t) => ({ anchor: `${kind} ${pl.id}`, t, playlist: pl })));
      playlists.push({ kind, id: pl.id, title: pl.title, poolSize: usable.length, added: 0 });
    }
  }

  // Detail calls (BPM, ISRC) are spent only on tracks that could actually be added.
  const taken = new Set(known.ids);
  for (const t of existing) taken.add(t.id);
  const built: Track[] = [];
  const index = new KnownTracks();
  for (const t of existing) index.add(t);

  // First `cap` per artist, round-robin; only if that falls short, the rest of each list.
  const order = [
    ...interleave(pools, cap),
    ...interleave(
      pools.map((p) => p.slice(cap)),
      Infinity,
    ),
  ];
  for (const { anchor, t, playlist } of order) {
    if (liveCount(existing) + built.length >= opts.limit) break;
    if (known.hasDeezerId(t.id) || index.hasDeezerId(t.id)) continue;
    const detail = await api.track(t.id);
    if (!detail) continue;
    const track = buildTrack(detail, {
      anchorArtist: anchor,
      bpmMin: subgenre.bpm_min,
      bpmMax: subgenre.bpm_max,
      taken,
      ...(playlist
        ? { source: `From Deezer ${playlist.kind ?? 'playlist'}: ${playlist.title}` }
        : {}),
    });
    if (!track || known.has(track) || index.has(track)) continue;
    taken.add(track.id);
    index.add(track);
    built.push(track);
    if (playlist) {
      const p = playlists.find(
        (x) => x.id === playlist.id && x.kind === (playlist.kind ?? 'playlist'),
      );
      if (p) p.added++;
    } else {
      const outcome = artists.find((a) => a.name === anchor);
      if (outcome) outcome.added++;
    }
  }

  const merged = mergeTracks(existing, built, opts.limit, known);
  return {
    ...merged,
    artists,
    playlists,
    unresolved,
    shortfall: Math.max(0, (opts.min ?? 20) - liveCount(merged.tracks)),
  };
}
