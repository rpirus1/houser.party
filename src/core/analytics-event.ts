/**
 * Product-analytics events (W2-10, D9, D35): validation and normalisation, pure.
 *
 * The browser POSTs one small JSON object per event to `/api/e`. This module decides whether it is
 * acceptable and turns it into a Workers Analytics Engine data point. Nothing here reads a request
 * header, an IP or a user agent: `handleEvent` is given the already-extracted facts it may use
 * (`origin`, `host`, a coarse `country`, a `device` class) and returns the data point to write, so
 * a test can assert that nothing identifying can end up in it.
 *
 * Data point layout (documented for queries in `docs/analytics.md`):
 *
 *   indexes[0] = event name
 *   blobs      = [path, subgenre, difficulty, country, device, cohort]   (always 6, '' when not applicable)
 *   doubles    = [round, correct, score, hint_used]              (always 4, 0 when not applicable)
 */

export const EVENT_NAMES = [
  'page_view',
  'game_start',
  'game_round',
  'game_complete',
  'compare_play',
  'share_tap',
  'practice_round',
  'home_sound_on',
  'home_listen',
  'track_flag',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const DIFFICULTIES = ['easy', 'medium', 'hard'] as const;
export type EventDifficulty = (typeof DIFFICULTIES)[number];

/** How a result was shared (W2-06): the Web Share sheet, the clipboard, or the 9:16 story image. */
export const SHARE_METHODS = ['web_share', 'clipboard', 'story'] as const;
export type ShareMethod = (typeof SHARE_METHODS)[number];

/**
 * Coarse "days since this device first played" bucket (W2-07, D35). Derived on the device from the
 * progress store and sent with `game_start`; the date itself never leaves it.
 */
export const FIRST_PLAY_BUCKETS = ['0', '1', '2-6', '7-29', '30+'] as const;
export type EventFirstPlayBucket = (typeof FIRST_PLAY_BUCKETS)[number];

/** Largest body `/api/e` reads, in bytes. */
export const MAX_BODY_BYTES = 1024;

/** Rounds in a daily game are 1…5 today; the cap leaves room without trusting the client. */
const MAX_ROUND = 20;
const MAX_SCORE = 20;

export type DeviceClass = 'mobile' | 'desktop';

/** What a client may send, per event. `path` is optional everywhere: the server stores '' without it. */
export interface EventProps {
  page_view: { path: string };
  game_start: { path?: string; days_since_first_play?: EventFirstPlayBucket };
  game_round: {
    path?: string;
    round: number;
    difficulty: EventDifficulty;
    correct: boolean;
    hint_used: boolean;
    /** The subgenre slug the round was about (the right answer). */
    subgenre: string;
  };
  game_complete: { path?: string; score: number; hints: number };
  /** Wired by W2-03. `subgenre` holds the comparison slug (`a-vs-b`). */
  compare_play: { path?: string; subgenre: string };
  /** Wired by W2-06. `method` is stored in `blob3`. */
  share_tap: { path?: string; score?: number; method?: ShareMethod };
  /** `/practice` answer (W2-07). No round number or difficulty: practice has neither. */
  practice_round: { path?: string; correct: boolean; hint_used: boolean; subgenre: string };
  /** Home listening strip (H-01): the sound toggle was switched on. */
  home_sound_on: { path?: string };
  /** Home listening strip (H-01): a subgenre's #1 track started. `subgenre` is its slug. */
  home_listen: { path?: string; subgenre: string };
  /** "Wrong subgenre?" flag sent (G-01): the label, the pick (`other` = not sure) and where. */
  track_flag: { path?: string; labelled: string; suggested: string; source: 'daily' | 'practice' };
}

/** The wire format: `{ e: <event name>, ...props }`. */
export type WireEvent<E extends EventName = EventName> = { e: E } & EventProps[E];

export interface DataPoint {
  indexes: [EventName];
  blobs: [
    path: string,
    subgenre: string,
    difficulty: string,
    country: string,
    device: string,
    cohort: string,
  ];
  doubles: [round: number, correct: number, score: number, hint_used: number];
}

export type Parsed = { ok: true; point: DataPoint } | { ok: false; error: string };

/** Facts about the request that the server derived itself. Never client-supplied. */
export interface Context {
  /** Two-letter country from `request.cf.country`, or undefined. */
  country?: string | undefined;
  device: DeviceClass;
}

// ----------------------------------------------------------------------------- primitives

type Obj = Record<string, unknown>;
const byteLength = (s: string): number => new TextEncoder().encode(s).length;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/;
const PATH = /^\/[A-Za-z0-9\-._~%/]{0,99}$/;

/**
 * A page path: leading `/`, no query string or fragment, short, URL-safe characters only. A query
 * string or fragment sent by mistake is cut off rather than rejected, so it can never be stored. A trailing slash is dropped.
 */
export function normalisePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const path = raw.split(/[?#]/, 1)[0] ?? '';
  if (!PATH.test(path)) return null;
  // Cloudflare serves pages as `/learn/`: store one form so `/learn` and `/learn/` are not two rows.
  return path.replace(/\/+$/, '') || '/';
}

/** Whole number clamped to `[min, max]`; anything that is not a finite number is rejected. */
function clampInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  return Math.min(max, Math.max(min, Math.round(raw)));
}

const bool = (raw: unknown): 0 | 1 | null => (typeof raw === 'boolean' ? (raw ? 1 : 0) : null);

/** Country codes are `AA`…`ZZ` plus Cloudflare's `XX` / `T1` markers; anything else is dropped. */
export function normaliseCountry(raw: unknown): string {
  return typeof raw === 'string' && /^[A-Za-z][A-Za-z0-9]$/.test(raw) ? raw.toUpperCase() : '';
}

/** Coarse device class from the user agent string. The string itself is never kept. */
export function deviceClass(userAgent: string | null | undefined): DeviceClass {
  return /Mobi|Android|iPhone|iPad|iPod/i.test(userAgent ?? '') ? 'mobile' : 'desktop';
}

// ---------------------------------------------------------------------------------- schemas

interface Fields {
  path?: string;
  subgenre?: string;
  labelled?: string;
  suggested?: string;
  source?: string;
  difficulty?: string;
  method?: string;
  days_since_first_play?: string;
  round?: number;
  correct?: number;
  score?: number;
  hint_used?: number;
  hints?: number;
}

/** Each event lists the props it allows. A prop that is not listed, or a missing required one, rejects. */
type Schema = Record<string, (raw: unknown) => unknown>;
const optional =
  (parse: (raw: unknown) => unknown) =>
  (raw: unknown): unknown =>
    raw === undefined ? undefined : parse(raw);

const pathProp = (raw: unknown) => normalisePath(raw);
const slugProp = (raw: unknown) => (typeof raw === 'string' && SLUG.test(raw) ? raw : null);

const SCHEMAS: Record<EventName, { required: Schema; optional: Schema }> = {
  page_view: { required: { path: pathProp }, optional: {} },
  game_start: {
    required: {},
    optional: {
      path: pathProp,
      days_since_first_play: (r) =>
        typeof r === 'string' && (FIRST_PLAY_BUCKETS as readonly string[]).includes(r) ? r : null,
    },
  },
  game_round: {
    required: {
      round: (r) => clampInt(r, 1, MAX_ROUND),
      difficulty: (r) =>
        typeof r === 'string' && (DIFFICULTIES as readonly string[]).includes(r) ? r : null,
      correct: bool,
      hint_used: bool,
      subgenre: slugProp,
    },
    optional: { path: pathProp },
  },
  game_complete: {
    required: { score: (r) => clampInt(r, 0, MAX_SCORE), hints: (r) => clampInt(r, 0, MAX_SCORE) },
    optional: { path: pathProp },
  },
  compare_play: { required: { subgenre: slugProp }, optional: { path: pathProp } },
  practice_round: {
    required: { correct: bool, hint_used: bool, subgenre: slugProp },
    optional: { path: pathProp },
  },
  home_sound_on: { required: {}, optional: { path: pathProp } },
  home_listen: { required: { subgenre: slugProp }, optional: { path: pathProp } },
  track_flag: {
    required: {
      labelled: slugProp,
      suggested: slugProp,
      source: (r) => (r === 'daily' || r === 'practice' ? r : null),
    },
    optional: { path: pathProp },
  },
  share_tap: {
    required: {},
    optional: {
      path: pathProp,
      score: (r) => clampInt(r, 0, MAX_SCORE),
      method: (r) =>
        typeof r === 'string' && (SHARE_METHODS as readonly string[]).includes(r) ? r : null,
    },
  },
};

const isEventName = (v: unknown): v is EventName =>
  typeof v === 'string' && (EVENT_NAMES as readonly string[]).includes(v);

/** Validate one decoded JSON value. Returns the normalised fields, or why it was rejected. */
function validate(
  value: unknown,
): { ok: true; event: EventName; f: Fields } | { ok: false; error: string } {
  if (!isObj(value)) return { ok: false, error: 'body must be a JSON object' };
  const event = value['e'];
  if (!isEventName(event)) return { ok: false, error: 'unknown event' };
  const schema = SCHEMAS[event];

  const allowed = new Set(['e', ...Object.keys(schema.required), ...Object.keys(schema.optional)]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) return { ok: false, error: `unexpected prop: ${key}` };
  }

  const out: Record<string, unknown> = {};
  for (const [key, parse] of Object.entries(schema.required)) {
    const v = parse(value[key]);
    if (v === null || v === undefined) return { ok: false, error: `bad or missing prop: ${key}` };
    out[key] = v;
  }
  for (const [key, parse] of Object.entries(schema.optional)) {
    const v = optional(parse)(value[key]);
    if (v === null) return { ok: false, error: `bad prop: ${key}` };
    if (v !== undefined) out[key] = v;
  }
  return { ok: true, event, f: out as Fields };
}

/** Decode a request body (already size-checked) and build the data point to write. */
export function parseEvent(body: string, ctx: Context): Parsed {
  if (byteLength(body) > MAX_BODY_BYTES) {
    return { ok: false, error: 'body too large' };
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false, error: 'body is not JSON' };
  }
  const v = validate(json);
  if (!v.ok) return v;
  const f = v.f;
  return {
    ok: true,
    point: {
      indexes: [v.event],
      blobs: [
        f.path ?? '',
        // track_flag: the label the track carries.
        f.subgenre ?? f.labelled ?? '',
        // game_round: the difficulty; share_tap: how it was shared; track_flag: daily / practice.
        f.difficulty ?? f.method ?? f.source ?? '',
        normaliseCountry(ctx.country),
        ctx.device,
        // game_start: the coarse days-since-first-play bucket (W2-07); '' elsewhere.
        // track_flag: the player's pick (a slug or `other`).
        f.days_since_first_play ?? f.suggested ?? '',
      ],
      doubles: [
        f.round ?? 0,
        f.correct ?? 0,
        f.score ?? 0,
        // game_round sends a flag, game_complete the count of rounds that used a hint.
        f.hint_used ?? f.hints ?? 0,
      ],
    },
  };
}

// ----------------------------------------------------------------------- request decision

export interface EventRequest {
  method: string;
  /** Host the request was sent to (`new URL(request.url).host`). */
  host: string;
  origin: string | null;
  referer: string | null;
  /** Value of `Content-Length`, if any. */
  contentLength: string | null;
  contentType: string | null;
  /** The body, read with a cap of `MAX_BODY_BYTES + 1` bytes, or null when it was over the cap. */
  body: string | null;
  userAgent: string | null;
  country?: string | undefined;
}

export type Decision =
  { status: 204; point: DataPoint } | { status: 400 | 403 | 405 | 413 | 415; error: string };

/** Hostname of an `Origin` / `Referer` header value, or null. */
function hostOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

/**
 * Whole policy of `/api/e` in one pure function: method, same-origin, content type, size, then the
 * event itself. The user agent is only used to pick `mobile` / `desktop` and is not returned.
 */
export function handleEvent(req: EventRequest): Decision {
  if (req.method !== 'POST') return { status: 405, error: 'POST only' };

  // `Origin` is sent on every POST; fall back to `Referer`. Neither present, or a different host, is spam.
  const from = hostOf(req.origin) ?? (req.origin ? null : hostOf(req.referer));
  if (!from || from !== req.host) return { status: 403, error: 'cross-origin' };

  // sendBeacon with a string is text/plain; fetch fallbacks may use JSON. Nothing else.
  const type = (req.contentType ?? 'text/plain').split(';', 1)[0]?.trim().toLowerCase();
  if (type !== 'text/plain' && type !== 'application/json') {
    return { status: 415, error: 'unsupported content type' };
  }

  const length = req.contentLength === null ? 0 : Number(req.contentLength);
  if (length > MAX_BODY_BYTES || req.body === null || byteLength(req.body) > MAX_BODY_BYTES) {
    return { status: 413, error: 'body too large' };
  }

  const parsed = parseEvent(req.body, { country: req.country, device: deviceClass(req.userAgent) });
  return parsed.ok ? { status: 204, point: parsed.point } : { status: 400, error: parsed.error };
}
