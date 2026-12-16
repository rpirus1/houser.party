import { getCollection } from 'astro:content';
import { previewIdsOf } from './preview-provider';

/**
 * Ids from `content/tracks`, bundled into the Worker at build time (no I/O), loaded once per
 * isolate. Every status counts: a track is in the content before it is approved, and the ids are
 * not secret, only a bound on what the public routes will act on.
 */
let tracks: Promise<{ ids: Set<string>; previews: Set<string> }> | undefined;

function load() {
  tracks ??= getCollection('tracks').then((files) => {
    const all = files.flatMap((f) => f.data.tracks);
    return {
      ids: new Set(all.map((t) => t.id)),
      previews: previewIdsOf(all.map((t) => t.providers)),
    };
  });
  return tracks;
}

/** Track ids (`artist-title` slugs) in the content. */
export const knownTrackIds = async (): Promise<ReadonlySet<string>> => (await load()).ids;

/** Provider ids of those tracks, as `/api/previews` keys (`dz:1`, `it:2`). */
export const knownPreviewIds = async (): Promise<ReadonlySet<string>> => (await load()).previews;
