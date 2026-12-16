/**
 * The fixed queries behind the admin metrics dashboard (MET-01, D72). Pure: filters in, SQL out.
 *
 * Nothing a request sends reaches the SQL as text: the range is one of three numbers, the switches
 * are booleans, and the start date is computed here.
 *
 * Dialect: the Analytics SQL **binding** (not the older HTTP SQL API). Checked against the live
 * dataset on 16 Dec 2026: the sample column is `sampleInterval` (the HTTP API's `_sample_interval`
 * is unknown here), a time bound is an ISO string (`toDateTime` is refused in a time range), and
 * `toStartOfInterval`, `toHour`, `if` and `sum` work. Every count is `sum(sampleInterval)`, so
 * sampled rows count fully (sampling does happen: rows with an interval of 2 were seen).
 *
 * Column layout: `docs/analytics.md` (blob1 path … blob15 internal).
 */

/** `1` is the last 24 hours, drawn by the hour; the others are whole UTC days. */
export const RANGES = [1, 7, 30, 90] as const;
export type RangeDays = (typeof RANGES)[number];

/** Analytics Engine keeps rows for three months; a previous period past that is incomplete. */
export const RETENTION_DAYS = 90;

export interface MetricsFilters {
  days: RangeDays;
  /** Include events labelled `bot` (MET-01 labels; rows from before then are unlabelled). */
  bots: boolean;
  /** Include Ruslan's own devices (`internal`). */
  mine: boolean;
}

/** Parse `?days=&bots=&mine=`; anything unexpected falls back to the defaults. */
export function parseFilters(params: URLSearchParams): MetricsFilters {
  const days = Number(params.get('days'));
  return {
    days: (RANGES as readonly number[]).includes(days) ? (days as RangeDays) : 30,
    bots: params.get('bots') === '1',
    mine: params.get('mine') === '1',
  };
}

export const QUERY_NAMES = [
  'daily',
  'pages',
  'countries',
  'devices',
  'starts',
  'completes',
  'answers',
  'rounds',
  'sources',
  'engagement',
  'hours',
  'agents',
] as const;
export type QueryName = (typeof QUERY_NAMES)[number];

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` of a UTC date. */
export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);

const HOUR_MS = 3_600_000;

/** `YYYY-MM-DDTHH` of a UTC hour: the slot key of the 24-hour range. */
export const isoHour = (d: Date): string => d.toISOString().slice(0, 13);

/** Whether a range is drawn by the hour (the last 24 hours) or by the day. */
export const isHourly = (days: RangeDays): boolean => days === 1;

/**
 * The slots shown, oldest first, ending now: UTC days (`YYYY-MM-DD`), or for the 24-hour range the
 * last 24 UTC hours (`YYYY-MM-DDTHH`, the current hour included, so it is rolling). `span` covers
 * the previous period too, capped at what Analytics Engine keeps.
 */
export function windowDays(days: RangeDays, now: Date): { current: string[]; span: string[] } {
  if (isHourly(days)) {
    const hourMs = Math.floor(now.getTime() / HOUR_MS) * HOUR_MS;
    const span = Array.from({ length: 48 }, (_, i) =>
      isoHour(new Date(hourMs - (47 - i) * HOUR_MS)),
    );
    return { current: span.slice(-24), span };
  }
  const spanLength = Math.min(days * 2, RETENTION_DAYS);
  const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const span = Array.from({ length: spanLength }, (_, i) =>
    isoDay(new Date(todayMs - (spanLength - 1 - i) * DAY_MS)),
  );
  return { current: span.slice(-days), span };
}

/** The ISO time a slot starts at, for a `timestamp >=` bound. */
export const slotStart = (slot: string | undefined): string =>
  slot && slot.length === 13 ? `${slot}:00:00Z` : `${slot ?? ''}T00:00:00Z`;

const DAY_BUCKET = `toStartOfInterval(timestamp, INTERVAL '1' DAY)`;
const HOUR = `toStartOfInterval(timestamp, INTERVAL '1' HOUR)`;
const N = 'sum(sampleInterval)';

/** The dataset as the binding names it. */
export const TABLE = 'events.analyticsEngine."houser_events"';

/** One query per dashboard section. */
export function buildQueries(
  f: MetricsFilters,
  now: Date,
  table: string = TABLE,
): Record<QueryName, string> {
  const { current, span } = windowDays(f.days, now);
  const since = (slot: string | undefined) => `timestamp >= '${slotStart(slot)}'`;
  // The time bucket every per-slot query groups by (still called `day` in the rows).
  const DAY = isHourly(f.days) ? HOUR : DAY_BUCKET;
  // Own visits: the MET-01 flag, and any admin page (Ruslan's, also from before the flag existed).
  const who = [
    f.bots ? '' : ` AND blob7 != 'bot'`,
    f.mine ? '' : ` AND blob15 = '' AND blob1 NOT LIKE '/admin%'`,
  ].join('');
  const cur = `${since(current[0])}${who}`;
  const wide = `${since(span[0])}${who}`;
  const ev = (name: string) => `index1 = '${name}'`;

  return {
    // Every event per day over both periods: KPIs, sparklines, the funnel, practice, flags.
    // `first` marks round-1 answers, the funnel's second step.
    daily: `SELECT ${DAY} AS day, index1 AS event, if(index1 = 'game_round' AND double1 = 1, 1, 0) AS first, ${N} AS n
FROM ${table} WHERE ${wide}
GROUP BY day, event, first`,
    pages: `SELECT ${DAY} AS day, blob1 AS key, ${N} AS n
FROM ${table} WHERE ${ev('page_view')} AND ${cur}
GROUP BY day, key`,
    countries: `SELECT ${DAY} AS day, blob4 AS key, ${N} AS n
FROM ${table} WHERE ${ev('page_view')} AND ${cur}
GROUP BY day, key`,
    devices: `SELECT ${DAY} AS day, blob5 AS key, blob12 AS display, ${N} AS n
FROM ${table} WHERE ${ev('page_view')} AND ${cur}
GROUP BY day, key, display`,
    // New and returning players: the first-play bucket of each game start, both periods.
    starts: `SELECT ${DAY} AS day, blob6 AS bucket, ${N} AS n
FROM ${table} WHERE ${ev('game_start')} AND ${wide}
GROUP BY day, bucket`,
    // Streaks and scores of finished games.
    completes: `SELECT ${DAY} AS day, blob14 AS streak, double3 AS score, ${N} AS n
FROM ${table} WHERE ${ev('game_complete')} AND ${cur}
GROUP BY day, streak, score`,
    // Misses and confusion pairs, daily game and practice.
    answers: `SELECT index1 AS event, blob2 AS answer, blob13 AS picked, double2 AS correct, ${N} AS n
FROM ${table} WHERE (${ev('game_round')} OR ${ev('practice_round')}) AND ${cur}
GROUP BY event, answer, picked, correct`,
    // The daily game's difficulty curve, hints and accuracy by how long a device has played.
    rounds: `SELECT double1 AS round, blob3 AS difficulty, double2 AS correct, double4 AS hint, blob6 AS bucket, ${N} AS n
FROM ${table} WHERE ${ev('game_round')} AND ${cur}
GROUP BY round, difficulty, correct, hint, bucket`,
    // Landing page views only: a click inside Houser is not a source.
    sources: `SELECT ${DAY} AS day, blob9 AS class, blob10 AS site, blob11 AS campaign, ${N} AS n
FROM ${table} WHERE ${ev('page_view')} AND blob9 != 'site' AND blob9 != '' AND ${cur}
GROUP BY day, class, site, campaign`,
    engagement: `SELECT index1 AS event, blob2 AS key, blob3 AS method, ${N} AS n
FROM ${table} WHERE (${ev('compare_play')} OR ${ev('home_listen')} OR ${ev('home_sound_on')} OR ${ev('share_tap')}) AND ${cur}
GROUP BY event, key, method`,
    hours: `SELECT toHour(timestamp) AS hour, ${N} AS n
FROM ${table} WHERE ${ev('page_view')} AND ${cur}
GROUP BY hour`,
    // Bots and people regardless of the switches, so the dashboard can say what it hides.
    agents: `SELECT ${DAY} AS day, blob7 AS agent, blob8 AS reason, if(blob15 = '1' OR blob1 LIKE '/admin%', 1, 0) AS internal, ${N} AS n
FROM ${table} WHERE ${ev('page_view')} AND ${since(current[0])}
GROUP BY day, agent, reason, internal`,
  };
}
