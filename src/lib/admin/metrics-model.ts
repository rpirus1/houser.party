/**
 * Query rows → what the metrics dashboard draws (MET-01, D72). Pure and deterministic: the Worker
 * runs the queries in `metrics-sql.ts`, hands the rows here, and sends the result to the island,
 * which only renders. Days are UTC. Every number is a count of events (sampling already weighted),
 * not of people: Houser has no visitor id (D35, D71).
 */
import {
  QUERY_NAMES,
  isHourly,
  windowDays,
  type MetricsFilters,
  type QueryName,
} from './metrics-sql';

export type Row = Record<string, unknown>;
export type QueryRows = Record<QueryName, readonly Row[]>;

/** One named line or stack layer, one value per day of `MetricsModel.dates`. */
export interface Series {
  key: string;
  label: string;
  values: number[];
}

export interface Kpi {
  id: string;
  label: string;
  value: number;
  /** Same measure over the previous period; null when that period is not fully kept. */
  previous: number | null;
  format: 'count' | 'percent' | 'ratio';
  /** One point per day of the current period. */
  trend: number[];
  /** A short line under the number saying what it counts. */
  note: string;
}

export interface Ranked {
  key: string;
  label: string;
  value: number;
  /** Optional second figure for the table view and tooltip (a rate, a count). */
  detail?: string;
}

export interface MetricsModel {
  days: number;
  /** `hour` for the last 24 hours: then `dates` are UTC hours (`YYYY-MM-DDTHH`). */
  granularity: 'day' | 'hour';
  filters: MetricsFilters;
  generatedAt: string;
  dates: string[];
  previousComplete: boolean;
  kpis: Kpi[];
  traffic: {
    pages: Series[];
    countries: Series[];
    devices: Series[];
    sources: Series[];
    topPages: Ranked[];
    topCountries: Ranked[];
    sourceSites: Ranked[];
    campaigns: Ranked[];
    installedShare: number | null;
  };
  funnel: {
    steps: Ranked[];
    daily: Series[];
  };
  players: {
    returning: Series[];
    streaks: Series[];
    streakTotals: Ranked[];
  };
  learning: {
    missed: Ranked[];
    confusions: Ranked[];
    byRound: Ranked[];
    byCohort: Ranked[];
    hints: Ranked[];
    scores: Ranked[];
  };
  engagement: {
    practice: Series[];
    flags: Series[];
    compares: Ranked[];
    homeListens: Ranked[];
    homeSoundOn: number;
    shareMethods: Ranked[];
    hours: Ranked[];
  };
  agents: {
    daily: Series[];
    reasons: Ranked[];
    unlabelled: number;
    internal: number;
  };
}

// ---------------------------------------------------------------------------------- helpers

/** Analytics Engine may send numbers as strings; anything else counts as 0. */
export const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
export const str = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v));
/** `2026-12-16 00:00:00` (or an ISO string) → `2026-12-16`. */
export const dayOf = (v: unknown): string => str(v).slice(0, 10);
/** `2026-12-16 14:00:00` (or an ISO string) → `2026-12-16T14`, the hourly slot key. */
export const hourOf = (v: unknown): string => str(v).replace(' ', 'T').slice(0, 13);

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const rate = (part: number, whole: number): number | null => (whole > 0 ? part / whole : null);
const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}%`);

/**
 * Per-slot totals of rows matching `pick`, aligned to `dates` (missing slots are 0). Rows have
 * their `day` already turned into a slot key by `buildModel`.
 */
function perDay(rows: readonly Row[], dates: readonly string[], pick: (r: Row) => boolean) {
  const at = new Map(dates.map((d, i) => [d, i]));
  const out = dates.map(() => 0);
  for (const r of rows) {
    const i = at.get(str(r['day']));
    if (i !== undefined && pick(r)) out[i] = (out[i] ?? 0) + num(r['n']);
  }
  return out;
}

/**
 * Stack layers for a categorical column: the `top` biggest keys in fixed order by total, the rest
 * folded into "Other" (never more hues than the palette has, D72). `order` pins a natural order.
 */
function layers(
  rows: readonly Row[],
  dates: readonly string[],
  keyOf: (r: Row) => string,
  opts: { top?: number; order?: readonly string[]; label?: (k: string) => string } = {},
): Series[] {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(keyOf(r), (totals.get(keyOf(r)) ?? 0) + num(r['n']));
  const label = opts.label ?? ((k: string) => k || 'Unknown');
  let keys: string[];
  let rest: string[];
  if (opts.order) {
    keys = opts.order.filter((k) => totals.has(k));
    rest = [...totals.keys()].filter((k) => !opts.order?.includes(k));
  } else {
    const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    const top = opts.top ?? 5;
    keys = ranked.slice(0, top).map(([k]) => k);
    rest = ranked.slice(top).map(([k]) => k);
  }
  const series = keys.map((k) => ({
    key: k,
    label: label(k),
    values: perDay(rows, dates, (r) => keyOf(r) === k),
  }));
  if (rest.length > 0) {
    const others = new Set(rest);
    series.push({
      key: '__other',
      label: 'Other',
      values: perDay(rows, dates, (r) => others.has(keyOf(r))),
    });
  }
  return series;
}

/** Ranked totals of a column, biggest first, at most `limit`. */
function ranked(
  rows: readonly Row[],
  keyOf: (r: Row) => string,
  opts: { limit?: number; label?: (k: string) => string; skip?: (k: string) => boolean } = {},
): Ranked[] {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const k = keyOf(r);
    if (opts.skip?.(k)) continue;
    totals.set(k, (totals.get(k) ?? 0) + num(r['n']));
  }
  const label = opts.label ?? ((k: string) => k || 'Unknown');
  return [...totals.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, opts.limit ?? 10)
    .map(([key, value]) => ({ key, label: label(key), value }));
}

// ------------------------------------------------------------------------------- labels

const FIRST_PLAY_ORDER = ['0', '1', '2-6', '7-29', '30+'] as const;
const FIRST_PLAY_LABEL: Record<string, string> = {
  '0': 'New today',
  '1': 'Since yesterday',
  '2-6': '2–6 days',
  '7-29': '7–29 days',
  '30+': '30+ days',
};
const STREAK_ORDER = ['1', '2', '3-6', '7-13', '14-29', '30+'] as const;
const STREAK_LABEL: Record<string, string> = {
  '1': '1 day',
  '2': '2 days',
  '3-6': '3–6 days',
  '7-13': '7–13 days',
  '14-29': '14–29 days',
  '30+': '30+ days',
};
const SOURCE_ORDER = ['search', 'social', 'ai', 'referral', 'direct'] as const;
const SOURCE_LABEL: Record<string, string> = {
  search: 'Search',
  social: 'Social',
  ai: 'AI assistants',
  referral: 'Other sites',
  direct: 'Direct',
};
const DEVICE_LABEL: Record<string, string> = { mobile: 'Phone', desktop: 'Desktop' };
const REASON_LABEL: Record<string, string> = {
  ua: 'Says it is a bot',
  webdriver: 'Automated browser',
  datacenter: 'Cloud network',
};
const SHARE_LABEL: Record<string, string> = {
  web_share: 'Share sheet',
  clipboard: 'Copied',
  story: 'Story image',
};

/** `deep-house` → `Deep house`; '' → `Unknown`. */
export const slugLabel = (slug: string): string =>
  slug ? `${slug[0]?.toUpperCase() ?? ''}${slug.slice(1).replace(/-/g, ' ')}` : 'Unknown';

/** A path as shown: `/` is Home. */
export const pathLabel = (path: string): string => (path === '/' ? 'Home' : path || 'Unknown');

// --------------------------------------------------------------------------------- model

export function buildModel(
  rows: Partial<QueryRows>,
  filters: MetricsFilters,
  now: Date,
): MetricsModel {
  const hourly = isHourly(filters.days);
  const slotOf = hourly ? hourOf : dayOf;
  // One slot key per row (`YYYY-MM-DD` or `YYYY-MM-DDTHH`), so per-slot sums are plain lookups.
  const q = Object.fromEntries(
    QUERY_NAMES.map((n) => [
      n,
      (rows[n] ?? []).map((r) => ('day' in r ? { ...r, day: slotOf(r['day']) } : r)),
    ]),
  ) as unknown as QueryRows;
  const { current: dates, span } = windowDays(filters.days, now);
  const previousDates = span.slice(0, span.length - dates.length);
  const previousComplete = previousDates.length === dates.length;

  // Per-event daily counts over both periods.
  const daily = (event: string, extra: (r: Row) => boolean = () => true) =>
    perDay(q.daily, span, (r) => str(r['event']) === event && extra(r));
  const cut = (values: number[]) => ({
    cur: values.slice(-dates.length),
    prev: values.slice(0, values.length - dates.length),
  });

  const views = cut(daily('page_view'));
  const starts = cut(daily('game_start'));
  const round1 = cut(daily('game_round', (r) => num(r['first']) === 1));
  const completes = cut(daily('game_complete'));
  const shares = cut(daily('share_tap'));
  const practice = cut(daily('practice_round'));
  const flags = cut(daily('track_flag'));

  const returningOf = (ds: readonly string[]) => {
    const all = sum(perDay(q.starts, ds, (r) => str(r['bucket']) !== ''));
    const back = sum(perDay(q.starts, ds, (r) => !['', '0'].includes(str(r['bucket']))));
    return rate(back, all);
  };
  const prevOr = (v: number | null) => (previousComplete ? v : null);
  const ratioTrend = (a: number[], b: number[]) => a.map((x, i) => rate(x, b[i] ?? 0) ?? 0);

  const kpis: Kpi[] = [
    {
      id: 'views',
      label: 'Page views',
      value: sum(views.cur),
      previous: prevOr(sum(views.prev)),
      format: 'count',
      trend: views.cur,
      note: 'Every page load',
    },
    {
      id: 'players',
      label: 'Daily games started',
      value: sum(starts.cur),
      previous: prevOr(sum(starts.prev)),
      format: 'count',
      trend: starts.cur,
      note: 'About one per player per day',
    },
    {
      id: 'completion',
      label: 'Finish rate',
      value: rate(sum(completes.cur), sum(starts.cur)) ?? 0,
      previous: prevOr(rate(sum(completes.prev), sum(starts.prev))),
      format: 'percent',
      trend: ratioTrend(completes.cur, starts.cur),
      note: 'Finished ÷ started',
    },
    {
      id: 'shares',
      label: 'Shares per finished game',
      value: rate(sum(shares.cur), sum(completes.cur)) ?? 0,
      previous: prevOr(rate(sum(shares.prev), sum(completes.prev))),
      format: 'percent',
      trend: ratioTrend(shares.cur, completes.cur),
      note: 'Completed shares ÷ finished games',
    },
    {
      id: 'returning',
      label: 'Returning players',
      value: returningOf(dates) ?? 0,
      previous: prevOr(returningOf(previousDates)),
      format: 'percent',
      trend: dates.map((d) => returningOf([d]) ?? 0),
      note: 'Games from a device that played before',
    },
    {
      id: 'practice',
      label: 'Practice answers',
      value: sum(practice.cur),
      previous: prevOr(sum(practice.prev)),
      format: 'count',
      trend: practice.cur,
      note: 'Rounds answered in practice',
    },
  ];

  // Traffic
  const country = (r: Row) => str(r['key']);
  const devices = q.devices;
  const viewsTotal = sum(devices.map((r) => num(r['n'])));
  const appViews = sum(devices.filter((r) => str(r['display']) === 'app').map((r) => num(r['n'])));
  const landing = q.sources;

  // Learning
  const answers = q.answers;
  const missRows: (Row & { wrong: boolean })[] = answers.map((r) => ({
    ...r,
    wrong: num(r['correct']) === 0,
  }));
  const bySubgenre = new Map<string, { n: number; wrong: number }>();
  for (const r of missRows) {
    const k = str(r['answer']);
    const e = bySubgenre.get(k) ?? { n: 0, wrong: 0 };
    e.n += num(r['n']);
    if (r.wrong) e.wrong += num(r['n']);
    bySubgenre.set(k, e);
  }
  const missed = [...bySubgenre.entries()]
    .filter(([k]) => k !== '')
    .map(([key, e]) => ({ key, e, r: rate(e.wrong, e.n) ?? 0 }))
    .sort((a, b) => b.r - a.r || b.e.n - a.e.n)
    .slice(0, 10)
    .map(({ key, e, r }) => ({
      key,
      label: slugLabel(key),
      value: r,
      detail: `${e.wrong} of ${e.n} missed`,
    }));
  const confusions = ranked(
    missRows.filter((r) => r.wrong && str(r['picked']) !== ''),
    (r) => `${str(r['answer'])}→${str(r['picked'])}`,
    {
      limit: 10,
      label: (k) => {
        const [a = '', p = ''] = k.split('→');
        return `${slugLabel(a)} heard as ${slugLabel(p)}`;
      },
    },
  );

  const groupRate = (rows: readonly Row[], keyOf: (r: Row) => string, order: readonly string[]) =>
    order
      .map((k) => {
        const of = rows.filter((r) => keyOf(r) === k);
        const n = sum(of.map((r) => num(r['n'])));
        const right = sum(of.filter((r) => num(r['correct']) === 1).map((r) => num(r['n'])));
        return { k, n, right };
      })
      .filter((g) => g.n > 0);

  const roundKeys = ['1', '2', '3', '4', '5'];
  const byRound = groupRate(q.rounds, (r) => String(num(r['round'])), roundKeys).map((g) => {
    const diff = q.rounds.find((r) => String(num(r['round'])) === g.k);
    return {
      key: g.k,
      label: `Round ${g.k}${diff && str(diff['difficulty']) ? ` (${str(diff['difficulty'])})` : ''}`,
      value: rate(g.right, g.n) ?? 0,
      detail: `${g.right} of ${g.n} right`,
    };
  });
  const byCohort = groupRate(q.rounds, (r) => str(r['bucket']), FIRST_PLAY_ORDER).map((g) => ({
    key: g.k,
    label: FIRST_PLAY_LABEL[g.k] ?? g.k,
    value: rate(g.right, g.n) ?? 0,
    detail: `${g.right} of ${g.n} right`,
  }));
  const hints = groupRate(q.rounds, (r) => String(num(r['hint'])), ['0', '1']).map((g) => ({
    key: g.k,
    label: g.k === '1' ? 'With a hint' : 'Without a hint',
    value: rate(g.right, g.n) ?? 0,
    detail: `${g.right} of ${g.n} right`,
  }));
  const scores = ['0', '1', '2', '3', '4', '5'].map((s) => ({
    key: s,
    label: `${s} / 5`,
    value: sum(q.completes.filter((r) => String(num(r['score'])) === s).map((r) => num(r['n']))),
  }));

  // Engagement
  const eng = (event: string) => q.engagement.filter((r) => str(r['event']) === event);

  // Agents (always unfiltered)
  const agents = q.agents;
  const agentOf = (r: Row) => str(r['agent']);

  return {
    days: filters.days,
    granularity: hourly ? 'hour' : 'day',
    filters,
    generatedAt: now.toISOString(),
    dates,
    previousComplete,
    kpis,
    traffic: {
      pages: layers(q.pages, dates, (r) => str(r['key']), { label: pathLabel }),
      countries: layers(q.countries, dates, country),
      devices: layers(devices, dates, (r) => str(r['key']), {
        order: ['mobile', 'desktop'],
        label: (k) => DEVICE_LABEL[k] ?? (k || 'Unknown'),
      }),
      sources: layers(landing, dates, (r) => str(r['class']), {
        order: SOURCE_ORDER,
        label: (k) => SOURCE_LABEL[k] ?? k,
      }),
      topPages: ranked(q.pages, (r) => str(r['key']), { label: pathLabel }),
      topCountries: ranked(q.countries, country),
      sourceSites: ranked(landing, (r) => str(r['site']), { skip: (k) => k === '' }),
      campaigns: ranked(landing, (r) => str(r['campaign']), { skip: (k) => k === '' }),
      installedShare: rate(appViews, viewsTotal),
    },
    funnel: {
      steps: [
        { key: 'started', label: 'Started', value: sum(starts.cur) },
        { key: 'round1', label: 'Answered round 1', value: sum(round1.cur) },
        { key: 'finished', label: 'Finished', value: sum(completes.cur) },
        { key: 'shared', label: 'Shared', value: sum(shares.cur) },
      ].map((s, i, all) => {
        const prev = i > 0 ? all[i - 1]?.value : undefined;
        return prev === undefined ? s : { ...s, detail: `${pct(rate(s.value, prev))} of previous` };
      }),
      daily: [
        { key: 'started', label: 'Started', values: starts.cur },
        { key: 'round1', label: 'Answered round 1', values: round1.cur },
        { key: 'finished', label: 'Finished', values: completes.cur },
        { key: 'shared', label: 'Shared', values: shares.cur },
      ],
    },
    players: {
      returning: layers(
        q.starts.filter((r) => str(r['bucket']) !== ''),
        span,
        (r) => str(r['bucket']),
        { order: FIRST_PLAY_ORDER, label: (k) => FIRST_PLAY_LABEL[k] ?? k },
      ).map((s) => ({ ...s, values: s.values.slice(-dates.length) })),
      streaks: layers(
        q.completes.filter((r) => str(r['streak']) !== ''),
        dates,
        (r) => str(r['streak']),
        { order: STREAK_ORDER, label: (k) => STREAK_LABEL[k] ?? k },
      ),
      streakTotals: STREAK_ORDER.map((k) => ({
        key: k,
        label: STREAK_LABEL[k] ?? k,
        value: sum(q.completes.filter((r) => str(r['streak']) === k).map((r) => num(r['n']))),
      })),
    },
    learning: { missed, confusions, byRound, byCohort, hints, scores },
    engagement: {
      practice: [{ key: 'practice', label: 'Practice answers', values: practice.cur }],
      flags: [{ key: 'flags', label: 'Flags', values: flags.cur }],
      compares: ranked(eng('compare_play'), (r) => str(r['key']), {
        label: (k) => k.split('-vs-').map(slugLabel).join(' vs '),
      }),
      homeListens: ranked(eng('home_listen'), (r) => str(r['key']), { label: slugLabel }),
      homeSoundOn: sum(eng('home_sound_on').map((r) => num(r['n']))),
      shareMethods: ranked(eng('share_tap'), (r) => str(r['method']), {
        label: (k) => SHARE_LABEL[k] ?? (k || 'Unknown'),
      }),
      hours: Array.from({ length: 24 }, (_, h) => ({
        key: String(h),
        label: `${String(h).padStart(2, '0')}:00`,
        value: sum(q.hours.filter((r) => num(r['hour']) === h).map((r) => num(r['n']))),
      })),
    },
    agents: {
      daily: [
        {
          key: 'human',
          label: 'People',
          values: perDay(agents, dates, (r) => agentOf(r) !== 'bot'),
        },
        { key: 'bot', label: 'Bots', values: perDay(agents, dates, (r) => agentOf(r) === 'bot') },
      ],
      reasons: ranked(
        agents.filter((r) => agentOf(r) === 'bot'),
        (r) => str(r['reason']),
        { label: (k) => REASON_LABEL[k] ?? (k || 'Unknown') },
      ),
      unlabelled: sum(agents.filter((r) => agentOf(r) === '').map((r) => num(r['n']))),
      internal: sum(
        agents
          .filter((r) => num(r['internal']) === 1 || str(r['internal']) === '1')
          .map((r) => num(r['n'])),
      ),
    },
  };
}
