/**
 * Made-up but plausible query rows for the metrics dashboard (MET-01): unit tests, and `astro dev`
 * where there is no Analytics Engine to ask. Deterministic (seeded), never used by a deployed
 * Worker: the route passes it only when `import.meta.env.DEV` is true.
 */
import type { QueryRows, Row } from './metrics-model';
import { windowDays, type MetricsFilters } from './metrics-sql';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const PAGES = [
  '/',
  '/daily',
  '/learn',
  '/subgenres/deep-house',
  '/compare/deep-house-vs-tech-house',
  '/practice',
  '/me',
  '/subgenres/afro-house',
];
const COUNTRIES = ['NL', 'DE', 'GB', 'US', 'RU', 'FR', 'ES', 'PL'];
const SUBGENRES = [
  'deep-house',
  'tech-house',
  'afro-house',
  'progressive-house',
  'uk-garage',
  'minimal-deep-tech',
];

export function fixtureRows(f: MetricsFilters, now: Date): QueryRows {
  const r = rng(f.days * 31 + (f.bots ? 7 : 0) + (f.mine ? 3 : 0));
  const { current, span } = windowDays(f.days, now);
  // Rows carry the bucket as Analytics Engine writes it: `2026-12-16 00:00:00` or `… 14:00:00`.
  const day = (d: string) => (d.length === 13 ? `${d.replace('T', ' ')}:00:00` : `${d} 00:00:00`);
  const grow = (i: number, len: number) => 0.6 + (0.8 * i) / Math.max(1, len - 1);

  const daily: Row[] = [];
  const starts: Row[] = [];
  span.forEach((d, i) => {
    const g = grow(i, span.length);
    const views = Math.round((80 + r() * 40) * g);
    const started = Math.round(views * (0.22 + r() * 0.05));
    const first = Math.round(started * 0.9);
    const done = Math.round(first * (0.75 + r() * 0.1));
    const shared = Math.round(done * (0.15 + r() * 0.1));
    for (const [event, n, firstFlag] of [
      ['page_view', views, 0],
      ['game_start', started, 0],
      ['game_round', first, 1],
      ['game_round', first * 4, 0],
      ['game_complete', done, 0],
      ['share_tap', shared, 0],
      ['practice_round', Math.round(views * 0.3 * r()), 0],
      ['track_flag', r() > 0.7 ? 1 : 0, 0],
    ] as const) {
      if (n > 0) daily.push({ day: day(d), event, first: firstFlag, n: String(n) });
    }
    const buckets: [string, number][] = [
      ['0', 0.45],
      ['1', 0.15],
      ['2-6', 0.2],
      ['7-29', 0.15],
      ['30+', 0.05],
    ];
    for (const [bucket, share] of buckets) {
      starts.push({ day: day(d), bucket, n: Math.round(started * share) });
    }
  });

  const pages: Row[] = [];
  const countries: Row[] = [];
  const devices: Row[] = [];
  const sources: Row[] = [];
  const completes: Row[] = [];
  const agents: Row[] = [];
  current.forEach((d, i) => {
    const g = grow(i, current.length);
    PAGES.forEach((p, k) =>
      pages.push({ day: day(d), key: p, n: Math.round((40 / (k + 1)) * g * (0.8 + r() * 0.4)) }),
    );
    COUNTRIES.forEach((c, k) =>
      countries.push({ day: day(d), key: c, n: Math.round((30 / (k + 1)) * g) }),
    );
    devices.push({ day: day(d), key: 'mobile', display: 'browser', n: Math.round(60 * g) });
    devices.push({ day: day(d), key: 'mobile', display: 'app', n: Math.round(8 * g) });
    devices.push({ day: day(d), key: 'desktop', display: 'browser', n: Math.round(25 * g) });
    sources.push({
      day: day(d),
      class: 'social',
      site: 'instagram',
      campaign: 'ig_bio',
      n: Math.round(12 * g),
    });
    sources.push({
      day: day(d),
      class: 'search',
      site: 'google',
      campaign: '',
      n: Math.round(9 * g),
    });
    sources.push({ day: day(d), class: 'direct', site: '', campaign: '', n: Math.round(15 * g) });
    sources.push({ day: day(d), class: 'ai', site: 'chatgpt', campaign: '', n: r() > 0.6 ? 1 : 0 });
    for (const [streak, n] of [
      ['1', 10],
      ['2', 4],
      ['3-6', 3],
      ['7-13', 1],
    ] as const) {
      completes.push({ day: day(d), streak, score: Math.floor(r() * 6), n: Math.round(n * g) });
    }
    agents.push({ day: day(d), agent: 'human', reason: '', internal: '', n: Math.round(90 * g) });
    agents.push({ day: day(d), agent: 'human', reason: '', internal: '1', n: 3 });
    agents.push({
      day: day(d),
      agent: 'bot',
      reason: 'webdriver',
      internal: '',
      n: Math.round(6 * r()),
    });
    agents.push({
      day: day(d),
      agent: 'bot',
      reason: 'datacenter',
      internal: '',
      n: Math.round(4 * r()),
    });
  });

  const answers: Row[] = [];
  SUBGENRES.forEach((s, k) => {
    const n = 40 - k * 4;
    const wrong = Math.round(n * (0.15 + k * 0.08));
    answers.push({ event: 'game_round', answer: s, picked: s, correct: 1, n: n - wrong });
    answers.push({
      event: 'game_round',
      answer: s,
      picked: SUBGENRES[(k + 1) % SUBGENRES.length] ?? '',
      correct: 0,
      n: wrong,
    });
  });

  const rounds: Row[] = [];
  for (let round = 1; round <= 5; round++) {
    const difficulty = round <= 2 ? 'easy' : round <= 4 ? 'medium' : 'hard';
    for (const bucket of ['0', '2-6', '7-29']) {
      const n = 30;
      const right = Math.round(n * (0.9 - round * 0.08 + (bucket === '7-29' ? 0.08 : 0)));
      rounds.push({ round, difficulty, correct: 1, hint: 0, bucket, n: right });
      rounds.push({ round, difficulty, correct: 0, hint: round > 3 ? 1 : 0, bucket, n: n - right });
    }
  }

  return {
    daily,
    pages,
    countries,
    devices,
    starts,
    completes,
    answers,
    rounds,
    sources,
    engagement: [
      { event: 'compare_play', key: 'deep-house-vs-tech-house', method: '', n: 34 },
      { event: 'compare_play', key: 'afro-house-vs-organic-house', method: '', n: 21 },
      { event: 'home_listen', key: 'deep-house', method: '', n: 40 },
      { event: 'home_listen', key: 'uk-garage', method: '', n: 18 },
      { event: 'home_sound_on', key: '', method: '', n: 52 },
      { event: 'share_tap', key: '', method: 'web_share', n: 30 },
      { event: 'share_tap', key: '', method: 'story', n: 9 },
    ],
    hours: Array.from({ length: 24 }, (_, hour) => ({
      hour,
      n: Math.round(20 + 60 * Math.max(0, Math.sin(((hour - 6) / 24) * Math.PI * 2))),
    })),
    agents,
  };
}
