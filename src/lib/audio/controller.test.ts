import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FadeStrategy } from './config';
import { createController } from './controller';
import { createResolver } from './resolver';
import * as store from './store';

class FakeAudio extends EventTarget {
  src = '';
  preload = '';
  crossOrigin: string | null = null;
  duration = 30;
  readyState = 4;
  paused = true;
  ended = false;
  currentTime = 0;
  failPlay: string | null = null;
  private vol = 1;
  /** Mimic iOS: writes to `volume` are ignored. */
  volumeLocked = false;
  get volume() {
    return this.vol;
  }
  set volume(v: number) {
    if (!this.volumeLocked) this.vol = v;
  }
  play() {
    if (this.failPlay) return Promise.reject(new DOMException('nope', this.failPlay));
    this.paused = false;
    queueMicrotask(() => this.dispatchEvent(new Event('playing')));
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  load() {}
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
    if (name === 'crossorigin') this.crossOrigin = null;
  }
  fail() {
    this.dispatchEvent(new Event('error'));
  }
}

function fakeCtx(state: AudioContext['state'] = 'running') {
  const gains: { gain: { value: number; ramps: number[] } }[] = [];
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    createMediaElementSource: () => ({ connect: () => undefined, disconnect: () => undefined }),
    createGain: () => {
      const gain = {
        value: 1,
        ramps: [] as number[],
        cancelScheduledValues: () => undefined,
        setValueAtTime(v: number) {
          this.value = v;
        },
        linearRampToValueAtTime(v: number) {
          this.ramps.push(v);
          this.value = v;
        },
      };
      const node = { gain, connect: () => undefined, disconnect: () => undefined };
      gains.push(node);
      return node;
    },
  };
  return { ctx: ctx as unknown as AudioContext, gains, raw: ctx };
}

const previewFor = (id: string, n: number) => ({
  url: `https://cdn.example/${id}.mp3?n=${n}`,
  expiresAt: Date.now() + 600_000,
  duration: 30,
  source: 'deezer' as const,
});

function setup(fade: FadeStrategy = 'gain', ctxState: AudioContext['state'] = 'running') {
  const audios: FakeAudio[] = [];
  let calls = 0;
  const fetchFn = vi.fn(async (input: string) => {
    const ids = decodeURIComponent(input.split('ids=')[1] ?? '').split(',');
    calls += 1;
    const previews = Object.fromEntries(ids.map((id) => [id, previewFor(id, calls)]));
    return new Response(JSON.stringify({ previews }));
  });
  const fc = fakeCtx(ctxState);
  const newContext = vi.fn(() => fc.ctx);
  const mediaSession = {
    metadata: null,
    playbackState: 'none',
    setActionHandler: vi.fn(),
    setPositionState: vi.fn(),
  } as unknown as MediaSession;
  const keyListeners: ((e: KeyboardEvent) => void)[] = [];
  const c = createController({
    resolver: createResolver({ fetch: fetchFn }),
    newAudio: () => {
      const a = new FakeAudio();
      audios.push(a);
      return a as unknown as HTMLAudioElement;
    },
    newContext,
    mediaSession,
    keyTarget: { addEventListener: (_t, fn) => keyListeners.push(fn) },
    fade,
  });
  return { c, audios, fetchFn, fc, newContext, mediaSession, keyListeners };
}

function nth(audios: FakeAudio[], i: number): FakeAudio {
  const a = audios[i];
  if (!a) throw new Error(`no audio element #${i}`);
  return a;
}
const playing = (audios: FakeAudio[]) => audios.filter((a) => !a.paused);
const settle = () => vi.advanceTimersByTimeAsync(400);

beforeEach(() => {
  vi.useFakeTimers();
  store.current.set(null);
  store.state.set('idle');
  store.position.set(0);
  store.error.set(null);
  store.attribution.set(null);
});
afterEach(() => vi.useRealTimers());

describe('one track at a time', () => {
  it('starting B stops A (after the fade-out) and only B plays', async () => {
    const { c, audios } = setup();
    await c.play({ id: 'dz:1', title: 'A' });
    await settle();
    expect(playing(audios)).toHaveLength(1);
    expect(store.state.get()).toBe('playing');

    await c.play({ id: 'dz:2', title: 'B' });
    expect(store.current.get()?.id).toBe('dz:2');
    await settle();
    expect(audios).toHaveLength(2);
    expect(audios[0]?.paused).toBe(true);
    expect(audios[1]?.paused).toBe(false);
    expect(store.state.get()).toBe('playing');
  });

  it('a second play() of the playing track is a no-op', async () => {
    const { c, audios, fetchFn } = setup();
    await c.play('dz:1');
    await settle();
    await c.play('dz:1');
    expect(audios).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('stops the old track at once even while the new one is still loading', async () => {
    const { c, audios } = setup();
    await c.play('dz:1');
    await settle();
    const p = c.play('dz:2');
    await vi.advanceTimersByTimeAsync(300); // fade-out of A is done, B resolved
    await p;
    expect(audios[0]?.paused).toBe(true);
  });
});

describe('pause, resume and seek', () => {
  it('pause fades out (gain ramps to 0) then pauses; toggle resumes the same element', async () => {
    const { c, audios, fc } = setup();
    await c.play('dz:1');
    await settle();
    c.pause();
    expect(store.state.get()).toBe('paused');
    expect(fc.gains[0]?.gain.ramps.at(-1)).toBe(0);
    await settle();
    expect(audios[0]?.paused).toBe(true);

    c.toggle();
    await settle();
    expect(audios).toHaveLength(1);
    expect(audios[0]?.paused).toBe(false);
    expect(store.state.get()).toBe('playing');
    expect(fc.gains[0]?.gain.ramps.at(-1)).toBe(1);
  });

  it('seek and seekBy clamp to the clip', async () => {
    const { c, audios } = setup();
    await c.play('dz:1');
    await settle();
    c.seek(12);
    expect(audios[0]?.currentTime).toBe(12);
    expect(store.position.get()).toBe(12);
    c.seekBy(-50);
    expect(audios[0]?.currentTime).toBe(0);
    c.seekBy(99);
    expect(audios[0]?.currentTime).toBe(30);
  });

  it('a clip that plays to its end is announced on `ended`', async () => {
    const { c, audios } = setup('cut');
    await c.play('dz:1');
    await settle();
    const seen: (string | undefined)[] = [];
    const off = store.ended.listen((e) => seen.push(e?.id));
    nth(audios, 0).ended = true;
    nth(audios, 0).dispatchEvent(new Event('ended'));
    nth(audios, 0).dispatchEvent(new Event('ended'));
    off();
    expect(seen).toEqual(['dz:1', 'dz:1']);
    expect(store.state.get()).toBe('paused');
  });

  it('stop clears the current track', async () => {
    const { c, audios } = setup();
    await c.play('dz:1');
    await settle();
    c.stop();
    await settle();
    expect(store.current.get()).toBeNull();
    expect(store.state.get()).toBe('idle');
    expect(audios[0]?.paused).toBe(true);
  });

  it('pause while the URL is still resolving cancels the start', async () => {
    const { c, audios } = setup();
    const p = c.play('dz:1');
    c.pause();
    await p;
    await settle();
    expect(playing(audios)).toHaveLength(0);
    expect(store.state.get()).toBe('paused');
  });
});

describe('switchTo', () => {
  it('keepOffset starts the new track where the old one was', async () => {
    const { c, audios } = setup();
    await c.play('dz:1');
    await settle();
    nth(audios, 0).currentTime = 12.5;
    nth(audios, 0).dispatchEvent(new Event('timeupdate'));
    await c.switchTo('dz:2', { keepOffset: true });
    await settle();
    expect(audios[1]?.currentTime).toBe(12.5);
    expect(audios[0]?.paused).toBe(true);
    expect(audios[1]?.paused).toBe(false);
  });

  it('keepOffset uses the live playhead, not the last timeupdate', async () => {
    const { c, audios } = setup();
    await c.play('dz:1');
    await settle();
    nth(audios, 0).currentTime = 4;
    nth(audios, 0).dispatchEvent(new Event('timeupdate'));
    nth(audios, 0).currentTime = 4.2; // moved on, no event yet
    await c.switchTo('dz:2', { keepOffset: true });
    await settle();
    expect(audios[1]?.currentTime).toBe(4.2);
  });

  it('without keepOffset the new track starts at 0', async () => {
    const { c, audios } = setup();
    await c.play('dz:1');
    nth(audios, 0).currentTime = 9;
    nth(audios, 0).dispatchEvent(new Event('timeupdate'));
    await c.switchTo('dz:2');
    expect(audios[1]?.currentTime).toBe(0);
  });

  it('switching back reuses the kept element (no new request, no new element)', async () => {
    const { c, audios, fetchFn } = setup();
    await c.play('dz:1');
    await settle();
    await c.switchTo('dz:2');
    await settle();
    await c.switchTo('dz:1', { keepOffset: true });
    await settle();
    expect(audios).toHaveLength(2);
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(audios[0]?.paused).toBe(false);
    expect(audios[1]?.paused).toBe(true);
  });
});

describe('failure handling', () => {
  it('re-resolves once on an element error, then plays', async () => {
    const { c, audios, fetchFn } = setup();
    await c.play('dz:1');
    await settle();
    nth(audios, 0).currentTime = 4;
    nth(audios, 0).fail();
    await settle();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(audios).toHaveLength(2);
    expect(audios[1]?.src).toContain('n=2');
    expect(audios[1]?.currentTime).toBe(4);
    expect(store.state.get()).toBe('playing');
  });

  it('after two failures with crossOrigin on, drops to the volume strategy without CORS', async () => {
    const { c, audios } = setup('gain');
    await c.play('dz:1');
    await settle();
    nth(audios, 0).fail();
    await settle();
    expect(audios[1]?.crossOrigin).toBe('anonymous');
    nth(audios, 1).fail();
    await settle();
    expect(store.fade.get()).toBe('volume');
    expect(audios[2]?.crossOrigin).toBeNull();
    expect(store.state.get()).toBe('playing');
  });

  it('gives up with an error state after the last retry', async () => {
    const { c, audios } = setup('cut');
    await c.play('dz:1');
    await settle();
    nth(audios, 0).fail();
    await settle();
    nth(audios, 1).fail();
    await settle();
    expect(store.state.get()).toBe('error');
    expect(store.error.get()).toMatch(/could not be played/);
  });

  it('reports a track with no preview', async () => {
    const resolverFetch = vi.fn(async () => new Response(JSON.stringify({ previews: {} })));
    const c2 = createController({
      resolver: createResolver({ fetch: resolverFetch, retryDelayMs: 0 }),
      newAudio: () => new FakeAudio() as unknown as HTMLAudioElement,
      newContext: () => null,
      fade: 'cut',
    });
    await c2.play('dz:404');
    expect(store.state.get()).toBe('error');
    expect(store.error.get()).toMatch(/Try again/);
  });

  it('a blocked autoplay leaves the track paused so the next tap can start it', async () => {
    const { c, audios, fetchFn } = setup('cut');
    await c.play('dz:1');
    await settle();
    c.pause();
    await settle();
    nth(audios, 0).failPlay = 'NotAllowedError';
    await c.play('dz:1');
    await settle();
    expect(store.state.get()).toBe('paused');
    expect(store.error.get()).toMatch(/Tap play/);
    nth(audios, 0).failPlay = null;
    await c.play('dz:1');
    await settle();
    expect(store.state.get()).toBe('playing');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('rebuilds without Web Audio when the AudioContext never starts running', async () => {
    const { c, audios, fc } = setup('gain', 'suspended');
    fc.raw.resume = vi.fn(async () => undefined); // stays suspended
    await c.play('dz:1');
    await settle();
    expect(store.fade.get()).toBe('volume');
    expect(audios).toHaveLength(2);
    expect(audios[1]?.paused).toBe(false);
  });
});

describe('fade strategy switch', () => {
  it('gain: crossOrigin is set and the element goes through the graph', async () => {
    const { c, audios, fc } = setup('gain');
    await c.play('dz:1');
    expect(audios[0]?.crossOrigin).toBe('anonymous');
    expect(fc.gains).toHaveLength(1);
  });

  it('cut: no AudioContext, no crossOrigin, pause is immediate', async () => {
    const { c, audios, newContext } = setup('cut');
    await c.play('dz:1');
    await settle();
    expect(newContext).not.toHaveBeenCalled();
    expect(audios[0]?.crossOrigin).toBeNull();
    c.pause();
    expect(audios[0]?.paused).toBe(true);
  });

  it('volume: fades audio.volume in steps', async () => {
    const { c, audios } = setup('volume');
    await c.play('dz:1');
    await settle();
    c.pause();
    await vi.advanceTimersByTimeAsync(100);
    expect(audios[0]?.volume).toBeLessThan(1);
    expect(audios[0]?.paused).toBe(false);
    await settle();
    expect(audios[0]?.volume).toBe(0);
    expect(audios[0]?.paused).toBe(true);
  });

  it('volume on iOS (volume is read-only) behaves as cut', async () => {
    const locked = new FakeAudio();
    locked.volumeLocked = true;
    const c2 = createController({
      resolver: createResolver({
        fetch: async () =>
          new Response(JSON.stringify({ previews: { 'dz:1': previewFor('dz:1', 1) } })),
      }),
      newAudio: () => locked as unknown as HTMLAudioElement,
      fade: 'volume',
    });
    await c2.play('dz:1');
    await settle();
    c2.pause();
    expect(locked.paused).toBe(true); // no 200 ms wait for a fade that cannot happen
  });

  it('setFadeStrategy changes what new elements use and publishes it', async () => {
    const { c, audios } = setup('gain');
    c.setFadeStrategy('cut');
    expect(store.fade.get()).toBe('cut');
    expect(c.getFadeStrategy()).toBe('cut');
    await c.play('dz:1');
    expect(audios[0]?.crossOrigin).toBeNull();
  });
});

describe('keyboard and Media Session', () => {
  it('Space toggles and arrows seek ±5 s once a track is current', async () => {
    const { c, audios, keyListeners } = setup('cut');
    const press = (key: string, target: object = { tagName: 'BODY' }) => {
      const e = { key, target, preventDefault: vi.fn() };
      keyListeners.forEach((fn) => fn(e as unknown as KeyboardEvent));
      return e;
    };

    // Nothing playing yet: keys are ignored and not swallowed.
    await c.play('dz:1');
    await settle();
    nth(audios, 0).currentTime = 10;
    expect(press('ArrowRight').preventDefault).toHaveBeenCalled();
    expect(audios[0]?.currentTime).toBe(15);
    press('ArrowLeft');
    expect(audios[0]?.currentTime).toBe(10);

    press(' ');
    expect(store.state.get()).toBe('paused');
    press(' ');
    await settle();
    expect(store.state.get()).toBe('playing');

    // A focused slider keeps its arrow keys.
    const e = press('ArrowRight', { tagName: 'INPUT' });
    expect(e.preventDefault).not.toHaveBeenCalled();
    expect(audios[0]?.currentTime).toBe(10);
  });

  it('ignores keys when nothing has been chosen', () => {
    const { keyListeners, c } = setup();
    void c.play('dz:1'); // registers listeners
    c.stop();
    const e = { key: ' ', target: { tagName: 'BODY' }, preventDefault: vi.fn() };
    keyListeners.forEach((fn) => fn(e as unknown as KeyboardEvent));
    expect(e.preventDefault).not.toHaveBeenCalled();
  });

  it('registers Media Session actions and mirrors the playback state', async () => {
    const { c, mediaSession } = setup('cut');
    await c.play('dz:1');
    const names = (mediaSession.setActionHandler as ReturnType<typeof vi.fn>).mock.calls.map(
      (x) => x[0],
    );
    expect(names).toEqual(
      expect.arrayContaining(['play', 'pause', 'stop', 'seekbackward', 'seekforward', 'seekto']),
    );
    await settle();
    expect(mediaSession.playbackState).toBe('playing');
    c.pause();
    expect(mediaSession.playbackState).toBe('paused');
  });

  it('Media Session seek actions move the playhead', async () => {
    const { c, audios, mediaSession } = setup('cut');
    await c.play('dz:1');
    await settle();
    const handlers = new Map(
      (mediaSession.setActionHandler as ReturnType<typeof vi.fn>).mock.calls.map((x) => [
        x[0],
        x[1],
      ]),
    );
    handlers.get('seekto')?.({ action: 'seekto', seekTime: 20 });
    expect(audios[0]?.currentTime).toBe(20);
    handlers.get('seekbackward')?.({ action: 'seekbackward' });
    expect(audios[0]?.currentTime).toBe(15);
    handlers.get('seekforward')?.({ action: 'seekforward', seekOffset: 2 });
    expect(audios[0]?.currentTime).toBe(17);
  });
});

describe('prefetch and expiry', () => {
  it('prefetch batches ids into one request and play then needs none', async () => {
    const { c, fetchFn } = setup('cut');
    c.prefetch(['dz:1', 'dz:2', 'dz:3']);
    await vi.advanceTimersByTimeAsync(80);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await c.play('dz:2');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it('a parked element whose URL expired is rebuilt with a fresh URL at the same place', async () => {
    const { c, audios, fetchFn } = setup('cut');
    await c.play('dz:1');
    await settle();
    nth(audios, 0).currentTime = 7;
    c.pause();
    await settle();
    vi.setSystemTime(Date.now() + 700_000); // past the 600 s test expiry
    await c.play('dz:1');
    await settle();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(audios).toHaveLength(2);
    expect(audios[1]?.currentTime).toBe(7);
    expect(audios[1]?.paused).toBe(false);
  });

  it('preload builds the element without playing it', async () => {
    const { c, audios } = setup('cut');
    c.preload('dz:5');
    await vi.advanceTimersByTimeAsync(10);
    expect(audios).toHaveLength(1);
    expect(audios[0]?.paused).toBe(true);
    await c.play('dz:5');
    expect(audios).toHaveLength(1);
  });

  it('keeps at most 3 elements', async () => {
    const { c, audios } = setup('cut');
    for (const id of ['dz:1', 'dz:2', 'dz:3', 'dz:4']) {
      await c.play(id);
      await settle();
    }
    expect(audios).toHaveLength(4);
    expect(playing(audios)).toHaveLength(1);
  });
});
