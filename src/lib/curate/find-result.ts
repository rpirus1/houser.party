/**
 * What one "Find candidates" run reports (P-01d): written by `scripts/find-candidates.ts --result`,
 * uploaded by the workflow as a small JSON artifact, read back by the admin API. Node-free.
 */
export type FindMode = 'artists' | 'playlists' | 'list';
export const FIND_MODES: readonly FindMode[] = ['artists', 'playlists', 'list'];

/** At most this many lines of a pasted list are read; the rest are ignored. */
export const MAX_LIST_LINES = 100;

export interface FindResult {
  slug: string;
  mode: FindMode;
  /** New candidates written. */
  added: number;
  /** A few of their titles ("Artist – Title"), for the message. */
  addedTitles: string[];
  /** Pasted lines with no confident Deezer match (or no preview). */
  unmatched: string[];
  /** Pasted lines whose song is already in a track file. */
  duplicates: string[];
  /** Pasted lines the parser could not split into artist and title. */
  malformed: string[];
  /** Pasted lines beyond the cap that were not read. */
  ignored: number;
  /** Anchor artists Deezer has no exact match for. */
  unresolvedArtists: string[];
  /** Playlists and albums searched. */
  playlists: {
    kind: 'playlist' | 'album';
    id: number;
    title: string;
    poolSize: number;
    added: number;
  }[];
  /** Saved playlist ids Deezer no longer knows. */
  missingPlaylists: number[];
  /** Saved album ids Deezer no longer knows. */
  missingAlbums: number[];
}

export const emptyResult = (slug: string, mode: FindMode): FindResult => ({
  slug,
  mode,
  added: 0,
  addedTitles: [],
  unmatched: [],
  duplicates: [],
  malformed: [],
  ignored: 0,
  unresolvedArtists: [],
  playlists: [],
  missingPlaylists: [],
  missingAlbums: [],
});
