import { describe, expect, it } from 'vitest';
import {
  EVENT_NAMES,
  MAX_BODY_BYTES,
  deviceClass,
  handleEvent,
  normaliseCountry,
  normalisePath,
  parseEvent,
  type EventRequest,
} from './analytics-event';

/** The MET-01 columns (7–15) of an event from a person in a browser tab, not a page view. */
const HUMAN = ['human', '', '', '', '', 'browser', '', '', ''];
/** The same for a page view with no referrer: its source is `direct`. */
const VIEW = ['human', '', 'direct', '', '', 'browser', '', '', ''];

const ctx = { country: 'nl', device: 'desktop' } as const;
const ok = (body: unknown) => parseEvent(JSON.stringify(body), ctx);

const request = (over: Partial<EventRequest> = {}): EventRequest => ({
  method: 'POST',
  host: 'houser.example',
  origin: 'https://houser.example',
  referer: null,
  contentLength: null,
  contentType: 'text/plain;charset=UTF-8',
  body: JSON.stringify({ e: 'page_view', path: '/learn' }),
  userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/130',
  country: 'DE',
  ...over,
});

describe('valid events', () => {
  it('track_flag keeps the label, the source and the pick, and nothing else', () => {
    expect(
      ok({
        e: 'track_flag',
        path: '/daily',
        labelled: 'deep-house',
        suggested: 'other',
        source: 'daily',
      }),
    ).toEqual({
      ok: true,
      point: {
        indexes: ['track_flag'],
        blobs: ['/daily', 'deep-house', 'daily', 'NL', 'desktop', 'other', ...HUMAN],
        doubles: [0, 0, 0, 0],
      },
    });
    expect(ok({ e: 'track_flag', labelled: 'deep-house', suggested: 'x', source: 'home' })).toEqual(
      { ok: false, error: 'bad or missing prop: source' },
    );
    expect(ok({ e: 'track_flag', labelled: 'deep-house', source: 'daily' }).ok).toBe(false);
  });

  it('page_view', () => {
    expect(ok({ e: 'page_view', path: '/subgenres/deep-house' })).toEqual({
      ok: true,
      point: {
        indexes: ['page_view'],
        blobs: ['/subgenres/deep-house', '', '', 'NL', 'desktop', '', ...VIEW],
        doubles: [0, 0, 0, 0],
      },
    });
  });

  it('game_start with and without a path', () => {
    expect(ok({ e: 'game_start', path: '/daily' })).toMatchObject({ ok: true });
    expect(ok({ e: 'game_start' })).toMatchObject({ ok: true });
  });

  it('game_start carries only a coarse first-play bucket in the sixth blob (W2-07, D35)', () => {
    for (const bucket of ['0', '1', '2-6', '7-29', '30+']) {
      expect(ok({ e: 'game_start', path: '/daily', days_since_first_play: bucket })).toMatchObject({
        ok: true,
        point: {
          blobs: ['/daily', '', '', 'NL', 'desktop', bucket, ...HUMAN],
          doubles: [0, 0, 0, 0],
        },
      });
    }
  });

  it('game_start refuses anything but a bucket: no exact day count, no date, no id', () => {
    for (const bad of ['3', 3, '2026-11-30', 'abc123', '30', '', '7-30', null]) {
      expect(ok({ e: 'game_start', days_since_first_play: bad })).toMatchObject({ ok: false });
    }
    expect(ok({ e: 'game_start', first_played: '2026-11-30' })).toMatchObject({ ok: false });
    expect(
      ok({
        e: 'game_round',
        round: 1,
        difficulty: 'easy',
        correct: true,
        hint_used: false,
        subgenre: 'deep-house',
        days_since_first_play: '12',
      }),
    ).toMatchObject({ ok: false });
  });

  it('practice_round fills subgenre, correct and hint_used, and nothing else', () => {
    expect(
      ok({
        e: 'practice_round',
        path: '/practice',
        correct: true,
        hint_used: false,
        subgenre: 'deep-house',
      }),
    ).toMatchObject({
      ok: true,
      point: {
        indexes: ['practice_round'],
        blobs: ['/practice', 'deep-house', '', 'NL', 'desktop', '', ...HUMAN],
        doubles: [0, 1, 0, 0],
      },
    });
    expect(
      ok({ e: 'practice_round', correct: false, hint_used: true, subgenre: 'x' }),
    ).toMatchObject({
      ok: true,
      point: { doubles: [0, 0, 0, 1] },
    });
    for (const extra of [{ trackId: 'abc' }, { round: 1 }, { difficulty: 'easy' }, { uid: 'z' }]) {
      expect(
        ok({ e: 'practice_round', correct: true, hint_used: false, subgenre: 'x', ...extra }),
      ).toMatchObject({ ok: false });
    }
    expect(ok({ e: 'practice_round', correct: true, subgenre: 'x' })).toMatchObject({ ok: false });
  });

  it('game_round fills subgenre, difficulty, round, correct and hint_used', () => {
    expect(
      ok({
        e: 'game_round',
        path: '/daily',
        round: 3,
        difficulty: 'medium',
        correct: false,
        hint_used: true,
        subgenre: 'afro-house',
      }),
    ).toEqual({
      ok: true,
      point: {
        indexes: ['game_round'],
        blobs: ['/daily', 'afro-house', 'medium', 'NL', 'desktop', '', ...HUMAN],
        doubles: [3, 0, 0, 1],
      },
    });
  });

  it('game_complete stores the score and the number of hints', () => {
    expect(ok({ e: 'game_complete', path: '/daily', score: 4, hints: 2 })).toEqual({
      ok: true,
      point: {
        indexes: ['game_complete'],
        blobs: ['/daily', '', '', 'NL', 'desktop', '', ...HUMAN],
        doubles: [0, 0, 4, 2],
      },
    });
  });

  it('compare_play and share_tap (wired later) are accepted', () => {
    expect(ok({ e: 'compare_play', subgenre: 'deep-house-vs-tech-house' })).toMatchObject({
      ok: true,
    });
    expect(ok({ e: 'share_tap', score: 3 })).toMatchObject({ ok: true });
    expect(ok({ e: 'share_tap' })).toMatchObject({ ok: true });
  });

  it('share_tap carries how it was shared in blob3, and rejects unknown methods', () => {
    for (const method of ['web_share', 'clipboard', 'story']) {
      expect(ok({ e: 'share_tap', score: 4, method })).toMatchObject({
        ok: true,
        point: { blobs: ['', '', method, 'NL', 'desktop', '', ...HUMAN], doubles: [0, 0, 4, 0] },
      });
    }
    expect(ok({ e: 'share_tap', method: 'carrier-pigeon' })).toMatchObject({ ok: false });
  });

  it('every allowlisted event name has a schema', () => {
    expect(EVENT_NAMES).toHaveLength(10);
  });

  it('home_sound_on and home_listen (H-01) are accepted; home_listen needs a slug', () => {
    expect(ok({ e: 'home_sound_on', path: '/' })).toMatchObject({
      ok: true,
      point: { indexes: ['home_sound_on'], blobs: ['/', '', '', 'NL', 'desktop', '', ...HUMAN] },
    });
    expect(ok({ e: 'home_listen', path: '/', subgenre: 'deep-house' })).toMatchObject({
      ok: true,
      point: { blobs: ['/', 'deep-house', '', 'NL', 'desktop', '', ...HUMAN] },
    });
    expect(ok({ e: 'home_listen' })).toMatchObject({ ok: false });
    expect(ok({ e: 'home_sound_on', subgenre: 'deep-house' })).toMatchObject({ ok: false });
  });

  it('numbers are clamped and rounded, not rejected', () => {
    const r = ok({ e: 'game_complete', score: 9999, hints: -5 });
    expect(r).toMatchObject({ ok: true, point: { doubles: [0, 0, 20, 0] } });
    const round = ok({
      e: 'game_round',
      round: 2.6,
      difficulty: 'easy',
      correct: true,
      hint_used: false,
      subgenre: 'house',
    });
    expect(round).toMatchObject({ ok: true, point: { doubles: [3, 1, 0, 0] } });
  });

  it('a query string or fragment on the path is cut off, never stored', () => {
    expect(ok({ e: 'page_view', path: '/daily?date=2026-11-30&utm=x#top' })).toMatchObject({
      ok: true,
      point: { blobs: ['/daily', '', '', 'NL', 'desktop', '', ...VIEW] },
    });
  });
});

describe('rejections', () => {
  const bad = (body: unknown) => expect(ok(body)).toMatchObject({ ok: false });

  it('unknown event or missing event', () => {
    bad({ e: 'purchase' });
    bad({ e: 'constructor' });
    bad({ path: '/' });
    bad({ e: 1 });
  });

  it('not JSON, not an object', () => {
    expect(parseEvent('hello', ctx)).toMatchObject({ ok: false, error: 'body is not JSON' });
    bad([{ e: 'page_view', path: '/' }]);
    bad('page_view');
    bad(null);
  });

  it('bad or missing props', () => {
    bad({ e: 'page_view' });
    bad({ e: 'page_view', path: 'no-leading-slash' });
    bad({ e: 'page_view', path: '/with space' });
    bad({ e: 'page_view', path: `/${'a'.repeat(120)}` });
    bad({ e: 'page_view', path: 42 });
    bad({ e: 'game_complete', score: '4', hints: 1 });
    bad({ e: 'game_complete', score: Number.NaN, hints: 1 });
    bad({ e: 'game_complete', score: 3 });
    bad({
      e: 'game_round',
      round: 1,
      difficulty: 'impossible',
      correct: true,
      hint_used: false,
      subgenre: 'house',
    });
    bad({
      e: 'game_round',
      round: 1,
      difficulty: 'easy',
      correct: 1,
      hint_used: false,
      subgenre: 'house',
    });
    bad({
      e: 'game_round',
      round: 1,
      difficulty: 'easy',
      correct: true,
      hint_used: false,
      subgenre: 'Not A Slug!',
    });
    bad({ e: 'compare_play', subgenre: 'x'.repeat(41) });
  });

  it('extra props are rejected, so identifiers cannot be smuggled in', () => {
    bad({ e: 'page_view', path: '/', uid: 'abc123' });
    bad({ e: 'game_start', ip: '203.0.113.9' });
    bad({ e: 'game_start', ua: 'Mozilla/5.0' });
    bad({ e: 'game_start', country: 'ZZ' });
  });

  it('a body over 1 KB is rejected', () => {
    const body = JSON.stringify({ e: 'page_view', path: '/', pad: 'x'.repeat(MAX_BODY_BYTES) });
    expect(parseEvent(body, ctx)).toMatchObject({ ok: false, error: 'body too large' });
  });
});

describe('what is stored', () => {
  it('contains only the documented fields, with no IP, user agent or id', () => {
    const r = handleEvent(
      request({
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) UNIQUE-UA-TOKEN',
        country: 'se',
      }),
    );
    expect(r.status).toBe(204);
    if (r.status !== 204) return;
    expect(Object.keys(r.point).sort()).toEqual(['blobs', 'doubles', 'indexes']);
    expect(r.point.blobs).toHaveLength(15);
    expect(r.point.doubles).toHaveLength(4);
    expect(r.point.blobs).toEqual(['/learn', '', '', 'SE', 'mobile', '', ...VIEW]);
    const flat = JSON.stringify(r.point);
    expect(flat).not.toContain('UNIQUE-UA-TOKEN');
    expect(flat).not.toContain('Mozilla');
    expect(flat).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
  });

  it('the country is a two-character code or empty', () => {
    expect(normaliseCountry('nl')).toBe('NL');
    expect(normaliseCountry('T1')).toBe('T1');
    expect(normaliseCountry('Netherlands')).toBe('');
    expect(normaliseCountry(undefined)).toBe('');
    expect(normaliseCountry('<x>')).toBe('');
  });

  it('device class is mobile or desktop, nothing else', () => {
    expect(deviceClass('Mozilla/5.0 (Linux; Android 14; Pixel 7) Mobile Safari')).toBe('mobile');
    expect(deviceClass('Mozilla/5.0 (iPad; CPU OS 18_0)')).toBe('mobile');
    expect(deviceClass('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)')).toBe('desktop');
    expect(deviceClass(null)).toBe('desktop');
  });

  it('paths are normalised the same way the server stores them', () => {
    expect(normalisePath('/')).toBe('/');
    expect(normalisePath('/a/b?x=1')).toBe('/a/b');
    expect(normalisePath('/learn/')).toBe('/learn');
    expect(normalisePath('/daily/?date=2026-11-30')).toBe('/daily');
    expect(normalisePath('?x=1')).toBeNull();
    expect(normalisePath(undefined)).toBeNull();
  });
});

describe('handleEvent (request policy)', () => {
  it('accepts a text/plain beacon and a JSON fetch', () => {
    expect(handleEvent(request()).status).toBe(204);
    expect(handleEvent(request({ contentType: 'application/json' })).status).toBe(204);
    expect(handleEvent(request({ contentType: null })).status).toBe(204);
  });

  it('POST only', () => {
    for (const method of ['GET', 'PUT', 'DELETE', 'OPTIONS']) {
      expect(handleEvent(request({ method })).status).toBe(405);
    }
  });

  it('same origin: Origin first, Referer when there is no Origin', () => {
    expect(handleEvent(request({ origin: 'https://evil.example' })).status).toBe(403);
    expect(handleEvent(request({ origin: 'null' })).status).toBe(403);
    expect(handleEvent(request({ origin: null, referer: null })).status).toBe(403);
    expect(
      handleEvent(request({ origin: null, referer: 'https://houser.example/daily?x=1' })).status,
    ).toBe(204);
    expect(
      handleEvent(request({ origin: null, referer: 'https://evil.example/houser.example' })).status,
    ).toBe(403);
    // A foreign Origin is not rescued by a matching Referer.
    expect(
      handleEvent(request({ origin: 'https://evil.example', referer: 'https://houser.example/' }))
        .status,
    ).toBe(403);
  });

  it('other content types are refused', () => {
    expect(handleEvent(request({ contentType: 'multipart/form-data' })).status).toBe(415);
    expect(handleEvent(request({ contentType: 'application/x-www-form-urlencoded' })).status).toBe(
      415,
    );
  });

  it('oversize bodies are refused before parsing', () => {
    expect(handleEvent(request({ contentLength: '5000' })).status).toBe(413);
    expect(handleEvent(request({ body: null })).status).toBe(413);
    const big = JSON.stringify({ e: 'page_view', path: '/', pad: 'x'.repeat(2000) });
    expect(handleEvent(request({ body: big })).status).toBe(413);
  });

  it('unknown events and bad props are 400', () => {
    expect(handleEvent(request({ body: '{"e":"nope"}' })).status).toBe(400);
    expect(handleEvent(request({ body: '{"e":"page_view","path":"x"}' })).status).toBe(400);
    expect(handleEvent(request({ body: '' })).status).toBe(400);
  });
});

describe('MET-01 columns (D71)', () => {
  const host = 'houser.party';
  const at = (body: unknown, extra: object = {}) =>
    parseEvent(JSON.stringify(body), { country: 'NL', device: 'mobile', host, ...extra });
  const blobs = (r: ReturnType<typeof parseEvent>) => (r.ok ? r.point.blobs : null);

  it('labels a person in a browser tab as human by default', () => {
    expect(blobs(at({ e: 'game_start' }))?.slice(6)).toEqual(HUMAN);
  });

  it('bot reasons, most certain first: user agent, then webdriver, then a cloud network', () => {
    expect(
      blobs(at({ e: 'game_start', wd: true }, { uaBot: true, datacenter: true }))?.slice(6, 8),
    ).toEqual(['bot', 'ua']);
    expect(blobs(at({ e: 'game_start', wd: true }, { datacenter: true }))?.slice(6, 8)).toEqual([
      'bot',
      'webdriver',
    ]);
    expect(blobs(at({ e: 'game_start' }, { datacenter: true }))?.slice(6, 8)).toEqual([
      'bot',
      'datacenter',
    ]);
  });

  it('page_view: source class, known site name and campaign; the referrer host is not stored', () => {
    const r = at({ e: 'page_view', path: '/', ref: 'l.instagram.com', utm: 'IG_Reel' });
    expect(blobs(r)?.slice(8, 11)).toEqual(['social', 'instagram', 'ig_reel']);
    expect(JSON.stringify(r)).not.toContain('l.instagram.com');
    expect(
      blobs(at({ e: 'page_view', path: '/learn', ref: 'houser.party' }))?.slice(8, 10),
    ).toEqual(['site', '']);
    expect(blobs(at({ e: 'page_view', path: '/', ref: 'blog.example' }))?.slice(8, 10)).toEqual([
      'referral',
      '',
    ]);
  });

  it('odd referrer or campaign values never lose the page view', () => {
    expect(at({ e: 'page_view', path: '/', ref: 42, utm: { x: 1 } })).toMatchObject({ ok: true });
    expect(blobs(at({ e: 'page_view', path: '/', utm: 'not a tag' }))?.[10]).toBe('other');
  });

  it('ref and utm are page_view only', () => {
    expect(at({ e: 'game_start', ref: 'google.com' })).toMatchObject({ ok: false });
    expect(at({ e: 'game_start', utm: 'x' })).toMatchObject({ ok: false });
  });

  it('installed app and internal flags; wrong types are ignored, not rejected', () => {
    expect(blobs(at({ e: 'game_start', app: true, int: true }))?.slice(11)).toEqual([
      'app',
      '',
      '',
      '1',
    ]);
    const odd = at({ e: 'game_start', app: 'yes', int: 1, wd: 'true' });
    expect(odd).toMatchObject({ ok: true });
    expect(blobs(odd)?.slice(6)).toEqual(HUMAN);
  });

  it('game_round and practice_round carry the pick and the first-play bucket', () => {
    const round = at({
      e: 'game_round',
      round: 2,
      difficulty: 'hard',
      correct: false,
      hint_used: false,
      subgenre: 'deep-house',
      picked: 'soulful-house',
      days_since_first_play: '7-29',
    });
    expect(blobs(round)?.[5]).toBe('7-29');
    expect(blobs(round)?.[12]).toBe('soulful-house');
    const practice = at({
      e: 'practice_round',
      correct: true,
      hint_used: true,
      subgenre: 'afro-house',
      picked: 'afro-house',
      days_since_first_play: '0',
    });
    expect(blobs(practice)?.[12]).toBe('afro-house');
    expect(
      at({
        e: 'practice_round',
        correct: true,
        hint_used: false,
        subgenre: 'a',
        picked: 'Not A Slug',
      }),
    ).toMatchObject({ ok: false });
  });

  it('game_complete carries a streak bucket and nothing finer', () => {
    const done = at({
      e: 'game_complete',
      score: 4,
      hints: 0,
      streak: '7-13',
      days_since_first_play: '7-29',
    });
    expect(blobs(done)?.[13]).toBe('7-13');
    expect(blobs(done)?.[5]).toBe('7-29');
    for (const bad of ['8', 8, '0', '2026-12-01']) {
      expect(at({ e: 'game_complete', score: 4, hints: 0, streak: bad })).toMatchObject({
        ok: false,
      });
    }
  });

  it('handleEvent derives the bot labels from the user agent and network, and drops both', () => {
    const r = handleEvent(
      request({
        body: JSON.stringify({ e: 'page_view', path: '/' }),
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/131.0',
        asn: 16509,
      }),
    );
    expect(r).toMatchObject({ status: 204 });
    if (r.status !== 204) return;
    expect(r.point.blobs.slice(6, 8)).toEqual(['bot', 'ua']);
    expect(JSON.stringify(r.point)).not.toContain('16509');
    expect(JSON.stringify(r.point)).not.toContain('HeadlessChrome');
    const cloud = handleEvent(request({ asn: 24940 }));
    expect(cloud.status === 204 && cloud.point.blobs.slice(6, 8)).toEqual(['bot', 'datacenter']);
  });
});
