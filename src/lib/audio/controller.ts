import {
  DEFAULT_FADE,
  FADE_IN_S,
  FADE_OUT_S,
  MAX_CHANNELS,
  SEEK_STEP_S,
  type FadeStrategy,
} from './config';
import { keyCommand, type KeyLike } from './keys';
import { createResolver, PreviewError, type Preview, type Resolver } from './resolver';
import * as store from './store';
import { normalize, type TrackInput, type TrackRef } from './store';

/** One `<audio>` element per track, kept (paused) so an A/B switch can start without a refetch. */
interface Channel {
  id: string;
  el: HTMLAudioElement;
  preview: Preview;
  /** How this element was built. A built element cannot change strategy (a graph is for life). */
  strategy: FadeStrategy;
  gain: GainNode | null;
  node: MediaElementAudioSourceNode | null;
  /** 0 = first try, 1 = after re-resolving, 2 = after dropping to the volume strategy. */
  attempt: number;
  intent: 'play' | 'pause';
  target: number;
  pendingSeek: number | null;
  pauseTimer?: ReturnType<typeof setTimeout>;
  rampTimer?: ReturnType<typeof setInterval>;
  guardTimer?: ReturnType<typeof setTimeout>;
  disposed: boolean;
}

export interface ControllerDeps {
  resolver?: Resolver;
  newAudio?: () => HTMLAudioElement;
  /** Returns null when Web Audio is unavailable. */
  newContext?: () => AudioContext | null;
  mediaSession?: MediaSession | null;
  keyTarget?: { addEventListener(type: 'keydown', fn: (e: KeyboardEvent) => void): void } | null;
  fade?: FadeStrategy;
}

export interface PlayOptions {
  /** Start (or jump to) this many seconds into the preview. */
  startAt?: number;
}

const ARTWORK_FALLBACK = [{ src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' }];

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * The audio engine. One instance per page, shared by every island through the module-level
 * stores in `store.ts` (see `index.ts`). Dependencies are injectable so it can be unit-tested
 * without a browser.
 *
 * Rules it keeps: exactly one track is audible at a time; `play` while another track plays fades
 * the old one out; a failed load is retried once with a re-resolved URL, then once without Web
 * Audio; the AudioContext is resumed inside the tap that starts playback (iOS).
 */
export function createController(deps: ControllerDeps = {}) {
  const resolver = deps.resolver ?? createResolver();
  const newAudio = deps.newAudio ?? (() => new Audio());
  const newContext =
    deps.newContext ??
    (() => {
      const g = globalThis as unknown as {
        AudioContext?: typeof AudioContext;
        webkitAudioContext?: typeof AudioContext;
      };
      const Ctor = g.AudioContext ?? g.webkitAudioContext;
      return Ctor ? new Ctor() : null;
    });

  let configured: FadeStrategy = deps.fade ?? DEFAULT_FADE;
  let effective: FadeStrategy = configured;
  store.fade.set(effective);

  let ctx: AudioContext | null = null;
  let active: Channel | null = null;
  const pool = new Map<string, Channel>();
  /** Bumped by every user action; async work from an older action stops when it sees a newer one. */
  let token = 0;
  let inited = false;

  // ------------------------------------------------------------------ fade strategy

  function setFadeStrategy(f: FadeStrategy) {
    configured = effective = f;
    store.fade.set(f);
  }

  function degrade(to: FadeStrategy) {
    effective = to;
    store.fade.set(to);
  }

  // ------------------------------------------------------------------ levels

  function stopRamp(ch: Channel) {
    if (ch.rampTimer) clearInterval(ch.rampTimer);
    ch.rampTimer = undefined;
  }

  function jump(ch: Channel, v: number) {
    ch.target = v;
    stopRamp(ch);
    if (ch.gain && ctx) {
      ch.gain.gain.cancelScheduledValues(ctx.currentTime);
      ch.gain.gain.setValueAtTime(v, ctx.currentTime);
    } else if (ch.strategy === 'volume') {
      ch.el.volume = v;
    }
  }

  function ramp(ch: Channel, to: number, seconds: number) {
    if (ch.target === to) return;
    ch.target = to;
    stopRamp(ch);
    if (ch.gain && ctx) {
      const g = ch.gain.gain;
      const t = ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(to, t + seconds);
    } else if (ch.strategy === 'volume') {
      const from = ch.el.volume;
      const steps = Math.max(1, Math.round((seconds * 1000) / 20));
      let i = 0;
      ch.rampTimer = setInterval(() => {
        i += 1;
        ch.el.volume = clamp(from + ((to - from) * i) / steps, 0, 1);
        if (i >= steps) stopRamp(ch);
      }, 20);
    }
  }

  // ------------------------------------------------------------------ channels

  function dispose(ch: Channel) {
    if (ch.disposed) return;
    ch.disposed = true;
    stopRamp(ch);
    clearTimeout(ch.pauseTimer);
    clearTimeout(ch.guardTimer);
    try {
      ch.el.pause();
      ch.el.removeAttribute('src');
      ch.el.load();
      ch.node?.disconnect();
      ch.gain?.disconnect();
    } catch {
      /* already torn down */
    }
    if (pool.get(ch.id) === ch) pool.delete(ch.id);
    if (active === ch) active = null;
  }

  function trim() {
    for (const [, ch] of pool) {
      if (pool.size <= MAX_CHANNELS) break;
      if (ch !== active) dispose(ch);
    }
  }

  function build(id: string, preview: Preview, attempt: number): Channel {
    const el = newAudio();
    el.preload = 'auto';
    let strategy = effective;
    let gain: GainNode | null = null;
    let node: MediaElementAudioSourceNode | null = null;

    if (strategy === 'gain') {
      try {
        ctx ??= newContext();
        if (!ctx) throw new Error('no Web Audio');
        el.crossOrigin = 'anonymous'; // before `src`, or the element is tainted
        node = ctx.createMediaElementSource(el);
        gain = ctx.createGain();
        node.connect(gain);
        gain.connect(ctx.destination);
      } catch {
        // Not worth retrying the graph: drop to volume fades for the rest of the session.
        node = gain = null;
        el.removeAttribute('crossorigin');
        strategy = 'volume';
        degrade('volume');
      }
    }
    if (strategy === 'volume') {
      // iOS ignores writes to `volume`; then fading is impossible and a cut is the honest result.
      el.volume = 0.5;
      if (el.volume !== 0.5) strategy = 'cut';
      el.volume = 1;
    }

    const ch: Channel = {
      id,
      el,
      preview,
      strategy,
      gain,
      node,
      attempt,
      intent: 'pause',
      target: 1,
      pendingSeek: null,
      disposed: false,
    };
    wire(ch);
    el.src = preview.url;
    pool.set(id, ch);
    trim();
    return ch;
  }

  function wire(ch: Channel) {
    const { el } = ch;
    el.addEventListener('loadedmetadata', () => {
      if (ch.disposed) return;
      if (ch.pendingSeek !== null) {
        el.currentTime = ch.pendingSeek;
        ch.pendingSeek = null;
      }
      if (ch === active && Number.isFinite(el.duration)) store.duration.set(el.duration);
    });
    el.addEventListener('timeupdate', () => {
      if (ch !== active || ch.disposed) return;
      store.position.set(el.currentTime);
      updatePositionState(ch);
    });
    el.addEventListener('playing', () => {
      if (ch !== active || ch.disposed) return;
      if (ch.intent === 'play') return markPlaying(ch);
      // Something outside us (OS media key, headset) resumed an element we had paused.
      if (el.paused || ch.pauseTimer) return;
      ch.intent = 'play';
      jump(ch, 1);
      markPlaying(ch);
    });
    el.addEventListener('waiting', () => {
      if (ch === active && ch.intent === 'play' && store.state.get() === 'playing') {
        store.state.set('loading');
      }
    });
    el.addEventListener('pause', () => {
      // Paused from outside (headphones unplugged, OS): follow it. Our own pauses set intent first.
      if (ch !== active || ch.disposed || ch.intent !== 'play' || el.ended) return;
      ch.intent = 'pause';
      store.state.set('paused');
    });
    el.addEventListener('ended', () => {
      if (ch !== active || ch.disposed) return;
      ch.intent = 'pause';
      el.currentTime = 0;
      store.position.set(0);
      store.state.set('paused');
      store.ended.set({ id: ch.id });
    });
    el.addEventListener('error', () => onChannelError(ch));
  }

  function markPlaying(ch: Channel) {
    if (ch !== active || ch.intent !== 'play') return;
    store.state.set('playing');
    ramp(ch, 1, FADE_IN_S);
    guardContext(ch);
  }

  /**
   * An element routed through a graph is silent while the AudioContext is not running (iOS
   * interruptions, a missed resume). If it does not come up, rebuild without Web Audio.
   */
  function guardContext(ch: Channel) {
    if (ch.strategy !== 'gain' || !ctx || ctx.state === 'running') return;
    void ctx.resume().catch(() => undefined);
    clearTimeout(ch.guardTimer);
    ch.guardTimer = setTimeout(() => {
      if (ch !== active || ch.disposed || ch.intent !== 'play' || !ctx || ctx.state === 'running') {
        return;
      }
      degrade('volume');
      const track = store.current.get();
      const at = ch.el.currentTime;
      dispose(ch);
      if (track) void run(track, at, 2, token, false);
    }, 400);
  }

  function onChannelError(ch: Channel) {
    if (ch.disposed) return;
    if (ch !== active) {
      dispose(ch); // a preloaded spare went bad: just drop it
      return;
    }
    const track = store.current.get();
    const at = ch.el.currentTime;
    const { attempt, strategy } = ch;
    dispose(ch);
    if (!track) return;
    if (attempt === 0) {
      // Most likely an expired or rotated URL: ask the API again.
      void run(track, at, 1, token, true);
    } else if (attempt === 1 && strategy === 'gain') {
      // Still failing with crossOrigin on: assume the CDN does not send CORS here.
      degrade('volume');
      void run(track, at, 2, token, true);
    } else {
      fail('This preview could not be played.');
    }
  }

  function fail(message: string) {
    active = null;
    store.error.set(message);
    store.state.set('error');
  }

  function seekChannel(ch: Channel, seconds: number) {
    const max = Number.isFinite(ch.el.duration) ? ch.el.duration : ch.preview.duration;
    const t = clamp(seconds, 0, max);
    if (ch.el.readyState >= 1) ch.el.currentTime = t;
    else ch.pendingSeek = t;
    if (ch === active) store.position.set(t);
  }

  // ------------------------------------------------------------------ start / stop

  function fadeOutAndPause(ch: Channel) {
    ch.intent = 'pause';
    clearTimeout(ch.pauseTimer);
    if (ch.strategy === 'cut' || ch.el.paused) {
      jump(ch, ch.target);
      ch.el.pause();
      return;
    }
    ramp(ch, 0, FADE_OUT_S);
    ch.pauseTimer = setTimeout(
      () => {
        ch.pauseTimer = undefined;
        if (ch.intent === 'pause') ch.el.pause();
      },
      FADE_OUT_S * 1000 + 30,
    );
  }

  function start(ch: Channel, track: TrackRef, startAt: number | undefined, my: number) {
    active = ch;
    clearTimeout(ch.pauseTimer);
    ch.pauseTimer = undefined;
    ch.intent = 'play';
    const at = startAt ?? (ch.el.ended ? 0 : undefined);
    if (at !== undefined) seekChannel(ch, at);
    store.attribution.set({ source: ch.preview.source, link: ch.preview.link });
    store.duration.set(ch.preview.duration || 30);
    store.position.set(at ?? ch.el.currentTime);
    setMetadata(track);
    jump(ch, ch.strategy === 'cut' ? 1 : 0);
    ch.el.play().then(
      () => {
        if (my === token) markPlaying(ch);
      },
      (e: unknown) => {
        if (ch !== active || ch.disposed || my !== token) return;
        const name = e instanceof DOMException ? e.name : '';
        if (name === 'AbortError') return; // we interrupted it ourselves
        if (name === 'NotAllowedError') {
          // The browser wants a tap. The URL is cached, so the next tap starts instantly.
          ch.intent = 'pause';
          store.state.set('paused');
          store.error.set('Tap play to start.');
          return;
        }
        onChannelError(ch);
      },
    );
  }

  async function run(
    track: TrackRef,
    startAt: number | undefined,
    attempt: number,
    my: number,
    force: boolean,
  ) {
    let ch = pool.get(track.id);
    let resumeAt = startAt;
    if (ch && (force || !resolver.isFresh(ch.preview))) {
      // Expired while parked (URLs live 15 min): rebuild, but keep the listener's place.
      resumeAt ??= ch.el.currentTime;
      dispose(ch);
      ch = undefined;
    }
    if (!ch) {
      let preview: Preview;
      try {
        preview = await resolver.get(track.id, { force });
      } catch (e) {
        if (my === token) {
          fail(e instanceof PreviewError ? e.message : 'Could not load this preview.');
        }
        return;
      }
      if (my !== token) return;
      ch = build(track.id, preview, attempt);
    }
    start(ch, track, resumeAt, my);
  }

  // ------------------------------------------------------------------ public API

  /** Play a track, stopping whatever else is playing. Call it from a user gesture. */
  async function play(input: TrackInput, opts: PlayOptions = {}): Promise<void> {
    init();
    resumeContext();
    const track = normalize(input);
    const st = store.state.get();

    if (active && active.id === track.id && active.intent === 'play' && st !== 'error') {
      if (opts.startAt !== undefined) seekChannel(active, opts.startAt);
      return;
    }

    const my = ++token;
    const same = active?.id === track.id;
    if (active && !same) {
      fadeOutAndPause(active);
      active = null;
    }
    store.current.set(track);
    store.error.set(null);
    store.state.set('loading');
    if (!same) {
      store.position.set(opts.startAt ?? 0);
      store.attribution.set(null);
    }
    await run(track, opts.startAt, 0, my, false);
  }

  function pause() {
    token += 1; // also cancels a play() that is still resolving its URL
    if (active) {
      fadeOutAndPause(active);
      if (store.state.get() !== 'error') store.state.set('paused');
    } else if (store.current.get() && store.state.get() === 'loading') {
      store.state.set('paused');
    }
  }

  /** Pause if playing or loading, otherwise play the current track again. */
  function toggle() {
    const st = store.state.get();
    const track = store.current.get();
    if (st === 'playing' || st === 'loading') pause();
    else if (track) void play(track);
  }

  /** Jump to an absolute position (seconds) in the current preview. */
  function seek(seconds: number) {
    if (active) seekChannel(active, seconds);
  }

  function seekBy(delta: number) {
    if (active) seekChannel(active, active.el.currentTime + delta);
  }

  /** Stop and forget the current track (hides the mini player). */
  function stop() {
    token += 1;
    if (active) fadeOutAndPause(active);
    active = null;
    store.current.set(null);
    store.attribution.set(null);
    store.error.set(null);
    store.position.set(0);
    store.state.set('idle');
    clearMediaSession();
  }

  /**
   * Swap to another track (the A/B toggle). With `keepOffset` the new track starts at the position
   * the old one had reached, so the listener hears the same moment in both.
   */
  function switchTo(input: TrackInput, opts: { keepOffset?: boolean } = {}): Promise<void> {
    // Read the element, not the store: `timeupdate` only fires every ~250 ms.
    const startAt = opts.keepOffset ? (active?.el.currentTime ?? store.position.get()) : undefined;
    return play(input, startAt === undefined ? {} : { startAt });
  }

  /** Resolve URLs for tracks about to be shown, in one request. */
  function prefetch(ids: string[]) {
    resolver.prefetch(ids);
  }

  /** Build the element for a track ahead of time (cheaper A/B switches). Never plays. */
  function preload(input: TrackInput) {
    const { id } = normalize(input);
    if (pool.has(id)) return;
    resolver.get(id).then(
      (p) => {
        if (!pool.has(id)) build(id, p, 0);
      },
      () => undefined,
    );
  }

  // ------------------------------------------------------------------ browser integration

  function resumeContext() {
    if (effective !== 'gain') return;
    ctx ??= newContext();
    // Must be called synchronously inside the tap on iOS.
    if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  }

  function setMetadata(track: TrackRef) {
    const ms = deps.mediaSession;
    if (!ms || typeof MediaMetadata === 'undefined') return;
    try {
      ms.metadata = new MediaMetadata({
        title: track.title ?? 'Preview',
        artist: track.artist ?? '',
        album: 'Houser',
        artwork: track.cover ? [{ src: track.cover }] : ARTWORK_FALLBACK,
      });
    } catch {
      /* unsupported artwork */
    }
  }

  function clearMediaSession() {
    const ms = deps.mediaSession;
    if (!ms) return;
    ms.metadata = null;
    ms.playbackState = 'none';
  }

  function updatePositionState(ch: Channel) {
    const ms = deps.mediaSession;
    if (!ms?.setPositionState) return;
    const d = Number.isFinite(ch.el.duration) ? ch.el.duration : ch.preview.duration;
    try {
      ms.setPositionState({
        duration: d,
        position: clamp(ch.el.currentTime, 0, d),
        playbackRate: 1,
      });
    } catch {
      /* position state unsupported */
    }
  }

  function onKey(e: KeyLike & { preventDefault?: () => void }) {
    if (!store.current.get()) return;
    const cmd = keyCommand(e);
    if (!cmd) return;
    if (cmd.type === 'seek' && !active) return;
    e.preventDefault?.();
    if (cmd.type === 'toggle') toggle();
    else seekBy(cmd.by);
  }

  function init() {
    if (inited) return;
    inited = true;
    deps.keyTarget?.addEventListener('keydown', (e) => onKey(e as unknown as KeyLike));
    const ms = deps.mediaSession;
    if (ms) {
      const set = (a: MediaSessionAction, h: MediaSessionActionHandler) => {
        try {
          ms.setActionHandler(a, h);
        } catch {
          /* action not supported on this browser */
        }
      };
      set('play', () => {
        const t = store.current.get();
        if (t) void play(t);
      });
      set('pause', pause);
      set('stop', stop);
      set('seekbackward', (d) => seekBy(-(d.seekOffset ?? SEEK_STEP_S)));
      set('seekforward', (d) => seekBy(d.seekOffset ?? SEEK_STEP_S));
      set('seekto', (d) => {
        if (d.seekTime != null) seek(d.seekTime);
      });
      store.state.listen((s) => {
        ms.playbackState =
          s === 'playing' || s === 'loading' ? 'playing' : s === 'idle' ? 'none' : 'paused';
      });
    }
  }

  return {
    play,
    pause,
    toggle,
    seek,
    seekBy,
    stop,
    switchTo,
    prefetch,
    preload,
    setFadeStrategy,
    getFadeStrategy: () => configured,
    /** Handle a keydown as the controller would (exposed for tests). */
    handleKey: onKey,
  };
}

export type Controller = ReturnType<typeof createController>;
