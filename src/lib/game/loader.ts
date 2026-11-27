/**
 * Client loader for the static daily games (`public/daily/*.json`, written by
 * `scripts/build-daily-games.ts`, D8/D28).
 *
 * Today's file is chosen by the device's local date. A missing file is a normal state, not an
 * error: before any track is approved there are no daily files at all, and a deploy may be a day
 * behind. Only a network failure is reported as an error.
 */
import type { DailyGame, TrackProviders } from '../../core/game';
import { isValidDate, nearestDate } from './date';

export const DAILY_BASE = '/daily';

export type LoadResult =
  | { kind: 'game'; game: DailyGame }
  /** No game for this date. `nearest` is set in dev only (to let a developer play another day). */
  | { kind: 'none'; nearest: string | null }
  | { kind: 'error'; message: string };

export interface LoadOptions {
  /** Local date, `YYYY-MM-DD`. */
  today: string;
  fetch?: (input: string) => Promise<Response>;
  /** Dev only: offer the nearest available date when today has no game. */
  dev?: boolean;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

/** Shape check for a fetched game. Anything else (an HTML fallback page, old format) is "missing". */
export function isDailyGame(v: unknown): v is DailyGame {
  if (!isObject(v) || typeof v['date'] !== 'string' || !Array.isArray(v['rounds'])) return false;
  const rounds = v['rounds'] as unknown[];
  return (
    rounds.length > 0 &&
    rounds.every(
      (r) =>
        isObject(r) &&
        typeof r['trackId'] === 'string' &&
        typeof r['answer'] === 'string' &&
        Array.isArray(r['options']) &&
        r['options'].every((o) => typeof o === 'string') &&
        r['options'].includes(r['answer']) &&
        (r['hint'] === null || typeof r['hint'] === 'string') &&
        isObject(r['providers']),
    )
  );
}

/** Fetches JSON; `undefined` for 404s and non-JSON bodies (a static host may serve a fallback page). */
async function getJson(url: string, doFetch: NonNullable<LoadOptions['fetch']>): Promise<unknown> {
  const res = await doFetch(url);
  if (!res.ok) return undefined;
  try {
    return await res.json();
  } catch {
    return undefined;
  }
}

export async function loadDailyGame(opts: LoadOptions): Promise<LoadResult> {
  const doFetch = opts.fetch ?? ((u) => fetch(u));
  if (!isValidDate(opts.today)) return { kind: 'error', message: `Bad date "${opts.today}"` };
  try {
    const game = await getJson(`${DAILY_BASE}/${opts.today}.json`, doFetch);
    if (isDailyGame(game)) return { kind: 'game', game };

    let nearest: string | null = null;
    if (opts.dev) {
      const index = await getJson(`${DAILY_BASE}/index.json`, doFetch);
      const dates = isObject(index) && Array.isArray(index['dates']) ? index['dates'] : [];
      nearest = nearestDate(
        dates.filter((d): d is string => typeof d === 'string'),
        opts.today,
      );
    }
    return { kind: 'none', nearest };
  } catch {
    return { kind: 'error', message: 'Could not reach the server. Check your connection.' };
  }
}

/**
 * The `/api/previews` key for a round: `dz:<id>`, `it:<id>`, or the fallback pair
 * `dz:<id>|it:<id>` (Deezer first, D24). `null` when the track has no provider id.
 */
export function previewKey(round: { readonly providers: TrackProviders }): string | null {
  const { deezer_id: dz, itunes_id: it } = round.providers;
  const parts = [dz ? `dz:${dz}` : null, it ? `it:${it}` : null].filter(Boolean);
  return parts.length > 0 ? parts.join('|') : null;
}
