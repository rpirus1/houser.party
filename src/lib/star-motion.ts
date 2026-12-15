/**
 * "Lift & Land" driver (H-02): takes over a `SoundDna` Star (rendered by `SoundDna.astro`, any
 * size, no labels) and moves it through a list of styles on the beat. All timing lives in
 * `src/core/dna-morph.ts`; this file only keeps the clock and writes SVG attributes.
 *
 * Every frame is drawn from one number, the beat position, so pause, slow motion and "next" are
 * just changes to that number. It runs only while the Star is on screen and the tab is visible,
 * and never with reduced motion (the server-drawn first shape stays).
 *
 * Reuse: any page can hand it one Star and two or more shapes. `beatsPerShape` and the rest of
 * `MorphTiming` set the pace; for a one-off change (game reveal, compare switch), call `next()`.
 */
import {
  MORPH,
  backOut,
  bpmAt,
  echoesAt,
  liftAt,
  morphStar,
  printOrigin,
  printPhase,
  printStagger,
  smootherstep,
  staggerK,
  transitionAt,
  type MorphTiming,
} from '../core/dna-morph';
import {
  DNA_R,
  driftOf,
  printElements,
  starPath,
  starReach,
  type PrintElement,
} from '../core/dna-shape';
import type { Dna } from '../core/types';

export interface MotionShape {
  dna: Dna;
  bpm: number;
  label: string;
}

export interface MotionOptions extends Partial<MorphTiming> {
  /** Clock speed: 1 = real tempo, 0.25 = slow motion. */
  speed?: number;
  /** `alternate` swaps the print ink (pink ↔ green) on every new shape. */
  tones?: 'fixed' | 'alternate';
  /** Extra shadow offset when fully lifted, in user units (the resting offset is 16). */
  lift?: number;
  /**
   * The SVG box: `fit` holds the biggest shape in the list (smaller prints), `first` keeps the
   * first shape's box (the print as big as before; bigger shapes spill past it).
   */
  box?: 'fit' | 'first';
  /** Called on every whole beat; `beat` counts from 0 at each landing. */
  onBeat?: (state: MotionState) => void;
}

export interface MotionState {
  from: MotionShape;
  to: MotionShape;
  /** Beat within the current shape (0 = the landing). */
  beat: number;
  bpm: number;
  morphing: boolean;
}

export interface StarMotion {
  play(): void;
  pause(): void;
  readonly paused: boolean;
  /** Skip to just before the next change. */
  next(): void;
  set(options: MotionOptions): void;
  destroy(): void;
}

const NS = 'http://www.w3.org/2000/svg';
const REST = 16; // resting shadow offset, as in components.css

export interface PrintItem {
  el: SVGElement;
  kind: PrintElement['kind'];
  base: number;
  t: number;
}

export function drawPrint(group: SVGGElement, dna: Dna): PrintItem[] {
  const elements = printElements(dna, 2 * DNA_R);
  const stagger = printStagger(dna, elements);
  const [ox, oy] = printOrigin(dna);
  const items: PrintItem[] = [];
  const frag = document.createDocumentFragment();
  elements.forEach((e, i) => {
    let el: SVGElement;
    let base = 1;
    if (e.kind === 'circle') {
      el = document.createElementNS(NS, 'circle');
      el.setAttribute('cx', String(e.cx));
      el.setAttribute('cy', String(e.cy));
      base = e.r;
    } else if (e.kind === 'ring') {
      el = document.createElementNS(NS, 'circle');
      el.setAttribute('cx', String(e.cx));
      el.setAttribute('cy', String(e.cy));
      el.setAttribute('r', String(e.r));
      base = e.width;
    } else if (e.kind === 'line') {
      el = document.createElementNS(NS, 'line');
      el.setAttribute('x1', String(e.x1));
      el.setAttribute('y1', String(e.y1));
      el.setAttribute('x2', String(e.x2));
      el.setAttribute('y2', String(e.y2));
      base = e.width;
    } else if (e.kind === 'polyline') {
      el = document.createElementNS(NS, 'polyline');
      el.setAttribute('points', e.points);
      base = e.width;
    } else {
      el = document.createElementNS(NS, 'polygon');
      el.setAttribute('points', e.points);
      el.dataset.ox = String(ox);
      el.dataset.oy = String(oy);
    }
    if (e.kind !== 'circle' && e.kind !== 'polygon') el.setAttribute('class', 'dna__stroke');
    items.push({ el, kind: e.kind, base, t: stagger[i] ?? 0 });
    frag.append(el);
  });
  group.replaceChildren(frag);
  return items;
}

/** Size an element of the print: 0 = gone, 1 = as drawn. */
export function sizeItem(item: PrintItem, k: number) {
  const v = Math.max(0, k);
  if (item.kind === 'circle') item.el.setAttribute('r', (item.base * v).toFixed(2));
  else if (item.kind === 'polygon') {
    const { ox, oy } = item.el.dataset;
    item.el.setAttribute(
      'transform',
      `translate(${ox} ${oy}) scale(${v.toFixed(3)}) translate(${-Number(ox)} ${-Number(oy)})`,
    );
  } else item.el.setAttribute('stroke-width', (item.base * v).toFixed(2));
}

export function startStarMotion(
  svg: SVGSVGElement,
  shapes: readonly MotionShape[],
  options: MotionOptions = {},
): StarMotion {
  let opts: Required<Omit<MotionOptions, 'onBeat'>> & Pick<MotionOptions, 'onBeat'> = {
    ...MORPH,
    speed: 1,
    tones: 'fixed',
    lift: 10,
    box: 'fit',
    ...options,
  };
  const timing = (): MorphTiming => ({ ...MORPH, ...opts });
  const at = (i: number) =>
    shapes[((i % shapes.length) + shapes.length) % shapes.length] as MotionShape;
  const bpms = shapes.map((s) => s.bpm);
  const startTone = svg.dataset.tone === 'green' ? 'green' : 'pink';
  const otherTone = startTone === 'pink' ? 'green' : 'pink';

  const echo = svg.querySelector<SVGPathElement>('.dna__echo');
  const shadow = svg.querySelector<SVGPathElement>('.dna__shadow');
  const body = svg.querySelector<SVGPathElement>('.dna__body');
  const clip = svg.querySelector<SVGPathElement>('clipPath path');
  const printOuter = svg.querySelector<SVGGElement>('.dna__print');
  const printInner = printOuter?.querySelector<SVGGElement>(':scope > g');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || !echo || !shadow || !body || !clip || !printOuter || !printInner) {
    return { play() {}, pause() {}, paused: true, next() {}, set() {}, destroy() {} };
  }
  if (shapes.length < 2) throw new Error('startStarMotion needs at least two shapes');
  const echo2 = echo.cloneNode() as SVGPathElement;
  echo.after(echo2);
  const echoes = [echo, echo2] as const;

  // One box for the whole list, so nothing rescales as the shapes change.
  const sizeBox = () => {
    const reach =
      opts.box === 'first'
        ? starReach(at(0).dna)
        : Math.max(...shapes.map((s) => starReach(s.dna))) * 1.05;
    const half = Math.round((reach + 24) * 10) / 10; // as SoundDna draws it: no jump at start
    svg.setAttribute('viewBox', `${-half} ${-half} ${half * 2} ${half * 2}`);
  };
  sizeBox();
  svg.dataset.motion = 'driven';

  let position = 1; // beat 2 of the first shape: its print is already in place
  let paused = false;
  let onScreen = true;
  let frame = 0;
  let last = 0;
  let lastBeat = Math.floor(position);
  let printShape = Number.NaN;
  let items: PrintItem[] = [];
  let printSettled = false;
  const lastD = new WeakMap<Element, string>();
  const setD = (el: SVGPathElement, d: string) => {
    if (lastD.get(el) === d) return;
    el.setAttribute('d', d);
    lastD.set(el, d);
  };
  const toneOf = (i: number) =>
    opts.tones === 'alternate' && ((i % 2) + 2) % 2 === 1 ? otherTone : startTone;

  const render = () => {
    const tm = timing();
    const tr = transitionAt(position, tm);
    const a = at(tr.from);
    const b = at(tr.to);

    // Body and its print, lifted (scale) as one.
    const m = morphStar(a.dna, b.dna, tr.raw, tm.liquid);
    const path = starPath(m.dna, m.look);
    const lift = liftAt(position, tm);
    const scale = 1 + 0.04 * lift;
    const scaleT = `scale(${scale.toFixed(4)})`;
    setD(body, path);
    setD(clip, path);
    body.setAttribute('transform', scaleT);
    printOuter.setAttribute('transform', scaleT);

    // Shadow: a little behind the body, further out while lifted, drifting round its offset.
    const ts = transitionAt(position - tm.shadowLag * tm.morphBeats, tm);
    const ms = morphStar(at(ts.from).dna, at(ts.to).dna, ts.raw, tm.liquid);
    setD(shadow, starPath(ms.dna, ms.look));
    const da = driftOf(a.dna, a.label);
    const db = driftOf(b.dna, b.label);
    const w = smootherstep(tr.raw);
    const mix = (x: number, y: number) => x + (y - x) * w;
    const dir = (w < 0.5 ? da : db).direction === 'reverse' ? -1 : 1;
    const theta = dir * 2 * Math.PI * (position / mix(da.loop, db.loop) + mix(da.phase, db.phase));
    const off = REST + opts.lift * lift;
    const dx = off + mix(da.rx, db.rx) * Math.cos(theta);
    const dy = off + mix(da.ry, db.ry) * Math.sin(theta);
    shadow.setAttribute('transform', `translate(${dx.toFixed(2)} ${dy.toFixed(2)}) ${scaleT}`);

    // Echo outlines: the body's outline, thrown out on the beat.
    echoesAt(position, tm).forEach((e, i) => {
      const el = echoes[i] ?? echo;
      el.style.opacity = e.opacity.toFixed(3);
      if (e.opacity <= 0) return;
      setD(el, path);
      el.setAttribute('transform', `scale(${(e.scale * scale).toFixed(4)})`);
      el.style.strokeWidth = String(5 * e.width);
    });

    // Ink: the incoming shape's tone from the start of the morph.
    svg.dataset.tone = toneOf(tr.raw > 0 ? tr.to : tr.from);

    // Print: grows in after landing, clears before the morph, absent while morphing.
    const p = printPhase(position, tm);
    if (p.shape !== printShape) {
      items = drawPrint(printInner, at(p.shape).dna);
      printShape = p.shape;
      printSettled = false;
    }
    const moving = (p.grow > 0 && p.grow < 1) || (p.clear > 0 && p.clear < 1);
    if (moving || !printSettled) {
      for (const item of items) {
        const grow = p.grow >= 1 ? 1 : backOut(staggerK(p.grow, item.t));
        const clear = p.clear <= 0 ? 0 : smootherstep(staggerK(p.clear, 1 - item.t));
        sizeItem(item, grow * (1 - clear));
      }
      printSettled = !moving;
    }

    const whole = Math.floor(position);
    if (whole !== lastBeat) {
      lastBeat = whole;
      opts.onBeat?.({
        from: a,
        to: b,
        beat: Math.floor(tr.beat),
        bpm: bpmAt(position, bpms, tm),
        morphing: tr.raw > 0,
      });
    }
  };

  const tick = (now: number) => {
    const dt = last ? Math.min(now - last, 100) : 0;
    last = now;
    if (!paused) position += (dt / 60000) * bpmAt(position, bpms, timing()) * opts.speed;
    render();
    frame = paused || !onScreen ? 0 : requestAnimationFrame(tick);
  };
  const run = () => {
    if (frame || paused || !onScreen || document.hidden) return;
    last = 0;
    frame = requestAnimationFrame(tick);
  };
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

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
      run();
    },
    pause() {
      paused = true;
      stop();
      render();
    },
    get paused() {
      return paused;
    },
    next() {
      const tm = timing();
      const n = tm.beatsPerShape;
      const lead = n - tm.morphBeats - tm.clearBeats - 0.5;
      const shape = Math.floor(position / n);
      position = shape * n + lead > position ? shape * n + lead : (shape + 1) * n + lead;
      render();
    },
    set(next) {
      opts = { ...opts, ...next };
      printSettled = false;
      sizeBox();
      render();
    },
    destroy() {
      stop();
      io.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      echo2.remove();
    },
  };
}
