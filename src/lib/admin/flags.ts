/**
 * Admin side of "Wrong subgenre?" flags (G-01, D65): read the open flags from D1, group them per
 * track, and mark a track's flags handled. The player-facing insert is `src/pages/api/flag.ts`.
 */
import { TRACK_ID_RE, groupFlags, type FlagRow, type FlaggedTrack } from '../../core/flag';

/** Title and artist of a track in `content/tracks`, when it is there. */
export interface TrackInfo {
  title: string;
  artist: string;
}

export interface FlaggedTrackView extends FlaggedTrack {
  title?: string;
  artist?: string;
}

export async function listOpenFlags(
  db: D1Database,
  trackInfo: (id: string) => TrackInfo | undefined = () => undefined,
): Promise<FlaggedTrackView[]> {
  const { results } = await db
    .prepare(
      'SELECT track_id, labelled, suggested, game_date, created_at FROM track_flag WHERE resolved_at IS NULL',
    )
    .all<FlagRow>();
  return groupFlags(results).map((g) => {
    const info = trackInfo(g.track);
    return info ? { ...g, title: info.title, artist: info.artist } : g;
  });
}

/** How many flags are open (the nav shows it). */
export async function countOpenFlags(db: D1Database): Promise<number> {
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM track_flag WHERE resolved_at IS NULL')
    .first<{ n: number }>();
  return row?.n ?? 0;
}

/** Mark every open flag of a track handled. Returns how many rows changed (0 for a bad id). */
export async function resolveTrackFlags(db: D1Database, track: string): Promise<number> {
  if (!TRACK_ID_RE.test(track)) return 0;
  const res = await db
    .prepare(
      "UPDATE track_flag SET resolved_at = datetime('now') WHERE track_id = ?1 AND resolved_at IS NULL",
    )
    .bind(track)
    .run();
  const changes = res.meta['changes'];
  return typeof changes === 'number' ? changes : 0;
}
