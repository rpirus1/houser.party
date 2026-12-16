import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseEvent } from '../core/analytics-event';
import { ENDPOINT, INTERNAL_FLAG, contextProps, eventBody, track } from './analytics';

/** The MET-01 columns (7–15) of an event from a person in a browser tab, not a page view. */
const HUMAN = ['human', '', '', '', '', 'browser', '', '', ''];

const ctx = { country: 'NL', device: 'desktop' } as const;

describe('eventBody', () => {
  it('adds the path and produces a body the server accepts', () => {
    const body = eventBody(
      'game_round',
      { round: 2, difficulty: 'easy', correct: true, hint_used: false, subgenre: 'deep-house' },
      '/daily',
    );
    expect(JSON.parse(body)).toMatchObject({ e: 'game_round', path: '/daily', round: 2 });
    expect(parseEvent(body, ctx)).toMatchObject({ ok: true });
    expect(parseEvent(eventBody('game_start', {}, '/daily'), ctx)).toMatchObject({ ok: true });
  });
});

describe('game_start cohort bucket (W2-07, D35)', () => {
  it('carries only the coarse bucket: no id, no date, no exact day count', () => {
    for (const bucket of ['0', '1', '2-6', '7-29', '30+'] as const) {
      const body = eventBody('game_start', { days_since_first_play: bucket }, '/daily');
      expect(JSON.parse(body)).toEqual({
        e: 'game_start',
        path: '/daily',
        days_since_first_play: bucket,
      });
      expect(parseEvent(body, ctx)).toMatchObject({
        ok: true,
        point: {
          indexes: ['game_start'],
          blobs: ['/daily', '', '', 'NL', 'desktop', bucket, ...HUMAN],
        },
      });
    }
  });

  it('the server refuses anything finer than a bucket', () => {
    const wire = (extra: object) => JSON.stringify({ e: 'game_start', path: '/daily', ...extra });
    expect(parseEvent(wire({ days_since_first_play: '12' }), ctx)).toMatchObject({ ok: false });
    expect(parseEvent(wire({ days_since_first_play: '2026-11-30' }), ctx)).toMatchObject({
      ok: false,
    });
    expect(parseEvent(wire({ first_played: '2026-11-30' }), ctx)).toMatchObject({ ok: false });
    expect(parseEvent(wire({ trackId: 'abc' }), ctx)).toMatchObject({ ok: false });
  });

  it('a practice_round event is accepted with only its three props', () => {
    const body = eventBody(
      'practice_round',
      { correct: true, hint_used: false, subgenre: 'deep-house' },
      '/practice',
    );
    expect(parseEvent(body, ctx)).toMatchObject({
      ok: true,
      point: { indexes: ['practice_round'] },
    });
  });
});

describe('track', () => {
  beforeEach(() => {
    vi.stubGlobal('location', { pathname: '/daily', search: '?date=2026-11-30', hash: '#x' });
    vi.stubGlobal('localStorage', {
      getItem: vi.fn(),
      setItem: vi.fn(),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('sends one beacon with the path only, and writes no storage', () => {
    const sendBeacon = vi.fn(() => true);
    vi.stubGlobal('navigator', { sendBeacon });
    track('game_complete', { score: 3, hints: 1 });
    expect(sendBeacon).toHaveBeenCalledTimes(1);
    const [url, body] = sendBeacon.mock.calls[0] as unknown as [string, string];
    expect(url).toBe(ENDPOINT);
    expect(JSON.parse(body)).toEqual({ e: 'game_complete', path: '/daily', score: 3, hints: 1 });
    expect(body).not.toContain('date=');
    const storage = (globalThis as unknown as { localStorage: Record<string, unknown> })
      .localStorage;
    // The one read is Ruslan's own device flag (MET-01); nothing is ever written.
    expect(storage['getItem']).toHaveBeenCalledWith(INTERNAL_FLAG);
    expect(storage['getItem']).toHaveBeenCalledTimes(1);
    expect(storage['setItem']).not.toHaveBeenCalled();
  });

  it('falls back to fetch when sendBeacon is missing or refuses', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('offline')));
    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('navigator', { sendBeacon: () => false });
    track('game_start');
    vi.stubGlobal('navigator', {});
    track('game_start');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // The rejected promise is swallowed: give it a tick and nothing is unhandled.
    await Promise.resolve();
  });

  it('never throws, whatever fails', () => {
    vi.stubGlobal('navigator', {
      sendBeacon: () => {
        throw new Error('boom');
      },
    });
    expect(() => track('game_start')).not.toThrow();
    vi.stubGlobal('navigator', undefined);
    expect(() => track('game_start')).not.toThrow();
  });
});

describe('contextProps (MET-01, D71)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const stub = (o: {
    webdriver?: boolean;
    standalone?: boolean;
    display?: boolean;
    flag?: string;
  }) => {
    vi.stubGlobal('navigator', { webdriver: o.webdriver ?? false, standalone: o.standalone });
    vi.stubGlobal('matchMedia', () => ({ matches: o.display ?? false }));
    vi.stubGlobal('localStorage', { getItem: () => o.flag ?? null });
  };

  it('is empty for an ordinary browser tab', () => {
    stub({});
    expect(contextProps()).toEqual({});
  });

  it('flags an automated browser, the installed app and the admin device, each only when true', () => {
    stub({ webdriver: true, display: true, flag: '1' });
    expect(contextProps()).toEqual({ wd: true, app: true, int: true });
    stub({ standalone: true });
    expect(contextProps()).toEqual({ app: true });
    stub({ flag: '0' });
    expect(contextProps()).toEqual({});
  });

  it('survives blocked storage and a missing matchMedia', () => {
    vi.stubGlobal('navigator', { webdriver: true });
    vi.stubGlobal('matchMedia', undefined);
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
    });
    expect(() => contextProps()).not.toThrow();
    expect(contextProps()).toEqual({ wd: true });
  });

  it('the server accepts every flag on any event', () => {
    const body = eventBody('game_start', {}, '/daily', { wd: true, app: true, int: true });
    expect(parseEvent(body, ctx)).toMatchObject({ ok: true });
  });
});
