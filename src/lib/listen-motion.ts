/**
 * "Four things to listen for" driver (L-01): one Star-style SVG that shows each listening step's
 * illustration in turn, Lift & Land between them (H-02), and makes each one act its idea out on
 * the beat (`src/core/listen-art.ts`). Timing comes from `src/core/dna-morph.ts`; this file keeps
 * the clock, the slide order and writes SVG attributes.
 *
 * The clock counts beats within the current slide. Going to a slide (tap, swipe, key) starts its
 * change at once and runs the clock faster (`tapSpeed`) until it lands. Paused, nothing moves; a
 * change asked for while paused still plays, then the art holds still again.
 *
 * Markup: an `svg.dna` like `SoundDna` draws (echo, shadow, body, clip path, print group with an
 * inner `translate(-R -R)` group), wrapped in a `g[data-art]` that this driver tilts and bounces.
 */
import {
  MORPH,
  backOut,
  echoesAt,
  liftAt,
  printPhase,
  smootherstep,
  staggerK,
  transitionAt,
  type MorphTiming,
} from '../core/dna-morph';
import { DNA_R, angleOf, driftOf, printSpec, type Drift } from '../core/dna-shape';
import {
  LISTEN_STEPS,
  actAt,
  artOutline,
  flowAt,
  morphOutline,
  outlinePath,
  pressAt,
  stabAt,
  swingAt,
  type ListenArt,
  type Outline,
} from '../core/listen-art';
import { DIMENSIONS } from '../core/types';
import { drawPrint, sizeItem, type PrintItem } from './star-motion';

export type ListenEvent = 'leave' | 'morph' | 'land';

export interface ListenState {
  /** Slide on show (during a change: the one being left). */
  index: number;
  /** Slide coming next. */
  next: number;
  /** Beats into the slide on show (0 = its landing). */
  beat: number;
  /** Share of the slide's showing time gone, 0–1 (1 once it starts to leave). */
  progress: number;
  morphing: boolean;
  /** A change is under way (from the print clearing to the landing). */
  changing: boolean;
}

export interface ListenOptions extends Partial<MorphTiming> {
  /** Tempo of the illustration, BPM. */
  bpm?: number;
  /** Clock speed: 1 = real tempo, 0.25 = slow motion. */
  speed?: number;
  /** Clock speed while a change someone asked for runs. */
  tapSpeed?: number;
  /** Extra shadow offset when fully lifted (resting offset is 16). */
  lift?: number;
  /** Print ink per slide. */
  tones?: 'pink' | 'green' | 'paper' | 'alternate';
  /** Echo outlines: every beat, only on the landing, or none. */
  echoes?: 'beat' | 'landing' | 'off';
  /** Let each illustration act out its idea. */
  behaviours?: boolean;
  /** How strongly (0–2). */
  intensity?: number;
  /** Move on by itself when a slide's time is up; off = hold and keep acting. */
  auto?: boolean;
  /** Treat as reduced motion (no clock: changes are instant). Defaults to the media query. */
  reduced?: boolean;
  onEvent?: (type: ListenEvent, state: ListenState) => void;
  onFrame?: (state: ListenState) => void;
}

export interface ListenMotion {
  play(): void;
  pause(): void;
  readonly paused: boolean;
  readonly index: number;
  go(index: number): void;
  next(): void;
  prev(): void;
  set(options: ListenOptions): void;
  /** Change what a slide shows. */
  setArt(index: number, art: ListenArt): void;
  destroy(): void;
}

const REST = 16;
type Required2 = Required<Omit<ListenOptions, 'onEvent' | 'onFrame' | 'reduced'>> &
  Pick<ListenOptions, 'onEvent' | 'onFrame' | 'reduced'>;

interface RingItem extends PrintItem {
  r: number;
}

export function startListenMotion(
  svg: SVGSVGElement,
  arts: readonly ListenArt[],
  options: ListenOptions = {},
): ListenMotion {
  const steps = LISTEN_STEPS;
  const count = steps.length;
  let opts: Required2 = {
    ...MORPH,
    beatsPerShape: 24,
    morphBeats: 1,
    bpm: 124,
    speed: 1,
    tapSpeed: 2,
    lift: 10,
    tones: 'alternate',
    echoes: 'landing',
    behaviours: true,
    intensity: 1,
    auto: true,
    ...options,
  };
  const timing = (): MorphTiming => ({ ...MORPH, ...opts });
  const wrap = (i: number) => ((i % count) + count) % count;
  const art = arts.slice(0, count);
  while (art.length < count) art.push('star');
  let outlines: Outline[] = steps.map((s, i) => artOutline(s, art[i] ?? 'star'));
  const drifts = steps.map((s) => driftOf(s.dna, s.id));

  const group = svg.querySelector<SVGGElement>('[data-art]');
  const echo = svg.querySelector<SVGPathElement>('.dna__echo');
  const shadow = svg.querySelector<SVGPathElement>('.dna__shadow');
  const body = svg.querySelector<SVGPathElement>('.dna__body');
  const clip = svg.querySelector<SVGPathElement>('clipPath path');
  const printOuter = svg.querySelector<SVGGElement>('.dna__print');
  const printInner = printOuter?.querySelector<SVGGElement>(':scope > g');
  if (!group || !echo || !shadow || !body || !clip || !printOuter || !printInner) {
    throw new Error('startListenMotion: the SVG is missing a part');
  }
  const echo2 = echo.cloneNode() as SVGPathElement;
  echo.after(echo2);
  const echoes = [echo, echo2] as const;
  svg.dataset.motion = 'driven';

  const reduced = () => opts.reduced ?? matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Clock and order.
  let cur = 0;
  let nxt = 1;
  let prv = count - 1;
  let local = 1; // the first print is already in
  let rushing = false; // a change someone asked for
  let queued: number | null = null;
  let paused = false;
  let freezeAfterLanding = false;
  let onScreen = true;
  let frame = 0;
  let last = 0;
  let lastPhase = '';

  // Print.
  let printKey = '';
  let items: PrintItem[] = [];
  let rings: RingItem[] = [];
  let ghost: SVGCircleElement | null = null;
  let ringGap = 0;

  const lastD = new WeakMap<Element, string>();
  const setD = (el: SVGPathElement, d: string) => {
    if (lastD.get(el) === d) return;
    el.setAttribute('d', d);
    lastD.set(el, d);
  };
  const slideOf = (rel: number) => (rel < 0 ? prv : rel === 0 ? cur : nxt);
  const toneOf = (i: number) =>
    opts.tones === 'alternate' ? (i % 2 ? 'green' : 'pink') : opts.tones;
  const leaveAt = () => {
    const tm = timing();
    return tm.beatsPerShape - tm.morphBeats - tm.clearBeats;
  };

  const buildPrint = (i: number) => {
    const step = steps[i];
    if (!step) return;
    items = drawPrint(printInner, step.dna);
    rings = [];
    ghost = null;
    if (printSpec(step.dna).motif === 'rings') {
      rings = items
        .map((it) => ({ ...it, r: Number(it.el.getAttribute('r')) }))
        .sort((a, b) => a.r - b.r);
      ringGap = rings.length > 1 ? (rings[1] as RingItem).r - (rings[0] as RingItem).r : 40;
      ghost = (rings[0]?.el.cloneNode() as SVGCircleElement | undefined) ?? null;
      if (ghost) printInner.prepend(ghost);
    }
  };

  const state = (): ListenState => {
    const tm = timing();
    const tr = transitionAt(local, tm);
    return {
      index: cur,
      next: nxt,
      beat: local,
      progress: Math.min(1, Math.max(0, local / leaveAt())),
      morphing: tr.raw > 0,
      changing: local >= leaveAt(),
    };
  };

  const render = () => {
    const tm = timing();
    const tr = transitionAt(local, tm);
    const A = outlines[slideOf(tr.from)] as Outline;
    const B = outlines[slideOf(tr.to)] as Outline;
    const path = outlinePath(morphOutline(A, B, tr.raw, tm.liquid));
    const lift = liftAt(local, tm);
    const step = steps[cur];
    const still = reduced();
    const act = opts.behaviours && !still ? actAt(local, tm) * opts.intensity : 0;

    // Behaviour, by step.
    let press = 0;
    let sway = 0;
    let stab = 0;
    let bounce = 0;
    if (act > 0 && step) {
      if (step.id === 'pulse') press = pressAt(local) * act;
      if (step.id === 'groove') sway = swingAt(local) * act;
      if (step.id === 'chords') {
        stab = act;
        bounce = pressAt(local) * act;
      }
    }

    const scale = 1 + 0.04 * lift - 0.035 * press;
    const scaleT = `scale(${scale.toFixed(4)})`;
    setD(body, path);
    setD(clip, path);
    body.setAttribute('transform', scaleT);
    printOuter.setAttribute('transform', scaleT);
    group.setAttribute(
      'transform',
      `translate(0 ${(5 * bounce).toFixed(2)}) rotate(${(3 * sway).toFixed(3)})`,
    );

    // Shadow: trails the body a little, lifts further out, pressed in by a press.
    const ts = transitionAt(local - tm.shadowLag * tm.morphBeats, tm);
    const sA = outlines[slideOf(ts.from)] as Outline;
    const sB = outlines[slideOf(ts.to)] as Outline;
    setD(shadow, outlinePath(morphOutline(sA, sB, ts.raw, tm.liquid)));
    const drift = drifts[slideOf(tr.from)] as Drift;
    const theta = 2 * Math.PI * (local / drift.loop + drift.phase);
    const off = REST + opts.lift * lift - 10 * press;
    const dx = off + (still ? 0 : drift.rx * Math.cos(theta));
    const dy = off + (still ? 0 : drift.ry * Math.sin(theta));
    shadow.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)}) ${scaleT}`);

    // Echoes.
    const e2 = echoesAt(local, tm);
    e2.forEach((e, i) => {
      const el = echoes[i] ?? echo;
      const landing = tr.raw === 0 && tr.beat < 1;
      const show = !still && (opts.echoes === 'beat' || (opts.echoes === 'landing' && landing));
      el.style.opacity = show ? e.opacity.toFixed(3) : '0';
      if (!show || e.opacity <= 0) return;
      setD(el, path);
      el.setAttribute('transform', `scale(${(e.scale * scale).toFixed(4)})`);
      el.style.strokeWidth = String(5 * e.width);
    });

    svg.dataset.tone = toneOf(tr.raw > 0 ? nxt : cur);

    // Print: grows in after landing, clears before the change.
    // (Absent while morphing; after the landing it is the new slide's.)
    const p = printPhase(local, tm);
    if (printKey !== String(cur)) {
      buildPrint(cur);
      printKey = String(cur);
    }
    const stepP = steps[cur];
    // Groove: the waves slide across with the sway.
    if (stepP) {
      const a = angleOf(DIMENSIONS.indexOf(printSpec(stepP.dna).runner));
      const w = [Math.sin(a), -Math.cos(a)];
      const s = 14 * sway;
      printInner.setAttribute(
        'transform',
        `translate(${(-DNA_R + (w[0] ?? 0) * s).toFixed(2)} ${(-DNA_R + (w[1] ?? 0) * s).toFixed(2)})`,
      );
    }
    const growClear = (item: PrintItem) => {
      const grow = p.grow >= 1 ? 1 : backOut(staggerK(p.grow, item.t));
      const clear = p.clear <= 0 ? 0 : smootherstep(staggerK(p.clear, 1 - item.t));
      return tr.raw > 0 ? 0 : grow * (1 - clear);
    };
    if (rings.length && ghost) {
      // Voice: the rings flow outward in phrases; a new one is born at the centre.
      const start = tm.bloomBeats + 1;
      const flow = act > 0 ? flowAt(Math.max(0, local - start)) : 0;
      const f = flow - Math.floor(flow);
      rings.forEach((ring, i) => {
        const nextW = rings[i + 1]?.base ?? 0;
        ring.el.setAttribute('r', (ring.r + f * ringGap).toFixed(2));
        const width = ring.base + (nextW - ring.base) * f;
        ring.el.setAttribute('stroke-width', (width * growClear(ring)).toFixed(2));
      });
      const first = rings[0] as RingItem;
      ghost.setAttribute('r', Math.max(0.1, first.r - ringGap + f * ringGap).toFixed(2));
      ghost.setAttribute('stroke-width', (first.base * f * growClear(first)).toFixed(2));
    } else {
      for (const item of items) {
        let k = growClear(item);
        if (press > 0) k *= 1 + 0.7 * press;
        if (stab > 0) k *= 1 + 0.55 * stabAt(local - item.t * 0.35) * stab;
        sizeItem(item, k);
      }
    }

    // Events.
    const phase = tr.raw > 0 ? 'morph' : local >= leaveAt() ? 'leave' : 'hold';
    if (phase !== lastPhase) {
      if (phase === 'leave' || (phase === 'morph' && lastPhase !== 'leave'))
        opts.onEvent?.('leave', state());
      if (phase === 'morph') opts.onEvent?.('morph', state());
      lastPhase = phase;
    }
    opts.onFrame?.(state());
  };

  const land = () => {
    prv = cur;
    cur = nxt;
    nxt = wrap(cur + 1);
    rushing = false;
    lastPhase = 'hold';
    opts.onEvent?.('land', state());
    if (queued !== null) {
      const q = queued;
      queued = null;
      if (q !== cur) go(q);
    }
  };

  const advance = (beats: number) => {
    const tm = timing();
    const n = tm.beatsPerShape;
    local += beats;
    // Holding (no auto-play): loop the middle of the slide, 8 beats at a time, so the
    // illustration keeps acting but never leaves. Every behaviour repeats within 8 beats.
    if (!opts.auto && !rushing && local >= leaveAt() - 1 && local - beats < leaveAt() - 1) {
      local -= 8;
    }
    if (local >= n) {
      local -= n;
      land();
    }
    // Paused, a change still plays; the art holds still again once the new print is in.
    if (freezeAfterLanding && !rushing && local >= tm.bloomBeats && local < leaveAt()) {
      freezeAfterLanding = false;
    }
  };

  const tick = (now: number) => {
    const dt = last ? Math.min(now - last, 100) : 0;
    last = now;
    const moving = () => !reduced() && (!paused || rushing || freezeAfterLanding);
    if (moving()) {
      advance((dt / 60000) * opts.bpm * opts.speed * (rushing ? opts.tapSpeed : 1));
    }
    render();
    frame = moving() && onScreen ? requestAnimationFrame(tick) : 0;
  };
  const run = () => {
    if (frame > 0 || !onScreen || document.hidden || reduced()) return;
    if (paused && !rushing && !freezeAfterLanding) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  function go(index: number) {
    const k = wrap(index);
    const tm = timing();
    const tr = transitionAt(local, tm);
    if (reduced()) {
      if (k === cur) return;
      prv = cur;
      opts.onEvent?.('leave', { ...state(), next: k });
      cur = k;
      nxt = wrap(k + 1);
      local = tm.bloomBeats + 1;
      printKey = '';
      opts.onEvent?.('land', state());
      render();
      return;
    }
    if (tr.raw > 0 || (rushing && local >= leaveAt())) {
      queued = k;
      if (tr.raw === 0) nxt = k; // still clearing: just retarget
      return;
    }
    if (k === cur) return;
    nxt = k;
    if (local < leaveAt()) local = leaveAt();
    rushing = true;
    if (paused) freezeAfterLanding = true;
    render();
    run();
  }

  const io = new IntersectionObserver(([e]) => {
    onScreen = !!e?.isIntersecting;
    if (onScreen) run();
    else stop();
  });
  io.observe(svg);
  const onVisibility = () => (document.hidden ? stop() : run());
  document.addEventListener('visibilitychange', onVisibility);

  render();
  run();

  return {
    play() {
      paused = false;
      freezeAfterLanding = false;
      run();
    },
    pause() {
      paused = true;
      if (rushing) freezeAfterLanding = true;
      else stop();
      render();
    },
    get paused() {
      return paused;
    },
    get index() {
      return cur;
    },
    go,
    next() {
      go((rushing || local >= leaveAt() ? nxt : cur) + 1);
    },
    prev() {
      go((rushing || local >= leaveAt() ? nxt : cur) - 1);
    },
    set(next) {
      opts = { ...opts, ...next };
      printKey = '';
      render();
      run();
    },
    setArt(index, a) {
      art[wrap(index)] = a;
      outlines = steps.map((s, i) => artOutline(s, art[i] ?? 'star'));
      render();
    },
    destroy() {
      stop();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      echo2.remove();
      ghost?.remove();
    },
  };
}
