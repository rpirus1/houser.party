/**
 * "Add a track by hand" (W1-12, D29): what the curator may type, and how a Deezer track becomes a
 * `content/tracks` entry. No I/O: the Deezer calls live in `deezer-lookup.ts`.
 *
 * Accepted input: a deezer.com track link, a Deezer track id, an ISRC (the code Spotify and most
 * stores show for a recording), or free text such as "Kerri Chandler - Rain". Spotify links are
 * refused on purpose: reading them means calling Spotify, a third party outside D12.
 */
import { trackSchema, type Track } from '../../core/content-schema';
import { DEFAULT_CONFIDENCE, planAction } from '../../core/curate';
import { PREVIEW_SECONDS } from '../preview-provider';
import {
  artistDisplay,
  hasPreview,
  makeTrackId,
  type DeezerTrackDetail,
} from '../../../scripts/lib/candidates';

export type ParsedQuery =
  | { kind: 'empty' }
  | { kind: 'id'; id: number }
  | { kind: 'isrc'; isrc: string }
  | { kind: 'text'; text: string }
  | { kind: 'unsupported'; message: string };

const ISRC_RE = /^[A-Z]{2}[A-Z0-9]{3}\d{7}$/;
const QUERY_MAX = 100;

export function parseQuery(input: string): ParsedQuery {
  const q = input.trim();
  if (q === '') return { kind: 'empty' };

  if (/spotify\.com|^spotify:/i.test(q)) {
    return {
      kind: 'unsupported',
      message:
        'Spotify links cannot be read here. Type the artist and title instead (for example "Kerri Chandler Rain"), or paste the ISRC.',
    };
  }

  const link = /deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?track\/(\d+)/i.exec(q);
  if (link?.[1]) return { kind: 'id', id: Number(link[1]) };
  if (/^https?:\/\//i.test(q) || /^(?:link\.)?deezer\./i.test(q)) {
    return {
      kind: 'unsupported',
      message:
        'Not a deezer.com track link. Open the song on deezer.com and copy the address (it contains /track/…).',
    };
  }

  const bare = /^(?:dz:)?(\d{3,})$/i.exec(q);
  if (bare?.[1]) return { kind: 'id', id: Number(bare[1]) };

  const isrc = q.replace(/[\s-]/g, '').toUpperCase();
  if (ISRC_RE.test(isrc)) return { kind: 'isrc', isrc };

  const text = q
    .replace(/[-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, QUERY_MAX);
  return { kind: 'text', text };
}

/** One row of the search list shown to the curator. */
export interface SearchHit {
  id: number;
  title: string;
  artist: string;
  album?: string;
  /** Seconds. */
  duration?: number;
  previewable: boolean;
  /** Set when the song is already in a track file (by id, ISRC or artist + title). */
  already?: { slug: string; status: string };
}

export interface SearchResponse {
  hits: SearchHit[];
  /** Why there is nothing to show, or a hint. */
  message?: string;
}

export interface AddOptions {
  /** The subgenre file it is added to. */
  slug: string;
  /** Add as `approved` with a curator label instead of `candidate`. */
  approve?: boolean;
  confidence?: number;
  /** Track ids already used in any file (ids must be unique across files). */
  taken: ReadonlySet<string>;
}

export class AddTrackError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Turns Deezer's `/track/{id}` into a validated entry, ready to append to a YAML file. */
export function buildAddedTrack(d: DeezerTrackDetail, opts: AddOptions): Track {
  const artist = artistDisplay(d);
  if (!artist || !d.title?.trim()) throw new AddTrackError(422, 'Deezer has no title or artist');
  if (!hasPreview(d)) {
    throw new AddTrackError(422, 'This track has no 30 s preview on Deezer, so it cannot be used');
  }
  const bpm = d.bpm && d.bpm > 0 ? Math.round(d.bpm * 10) / 10 : undefined;
  const base = trackSchema.safeParse({
    id: makeTrackId(artist, d.title, d.id, opts.taken),
    title: d.title.trim(),
    artist_display: artist,
    providers: {
      deezer_id: d.id,
      ...(d.isrc && ISRC_RE.test(d.isrc) ? { isrc: d.isrc } : {}),
    },
    ...(bpm !== undefined ? { bpm } : {}),
    preview_duration: PREVIEW_SECONDS,
    labels: [],
    status: 'candidate',
    notes: 'Added by hand',
  });
  if (!base.success) throw new AddTrackError(422, 'Deezer returned a track that fails validation');
  if (!opts.approve) return base.data;

  const plan = planAction(base.data, opts.slug, {
    type: 'approve',
    confidence: opts.confidence ?? DEFAULT_CONFIDENCE,
  });
  return { ...base.data, status: plan.status, labels: plan.labels };
}
