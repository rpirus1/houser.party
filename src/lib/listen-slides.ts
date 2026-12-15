/**
 * "Four things to listen for" (L-01): turns `ListenSlides.astro` into the slideshow. The
 * illustration runs on `startListenMotion` (./listen-motion.ts); this file keeps the words, the
 * step dots, the buttons, swipes and arrow keys in step with it.
 *
 * Auto-play moves on by itself. Hovering with a mouse or moving keyboard focus into it holds the
 * current step (the art keeps acting). Choosing a step yourself either keeps auto-play going or
 * holds (`afterTap`). The pause button stops all motion (WCAG 2.2.2). Slide changes are spoken
 * by screen readers only once someone has changed one themselves. With reduced motion nothing moves
 * by itself: no auto-play, no morph, no acting; the buttons change the step with a short fade.
 */
import type { ListenArt } from '../core/listen-art';
import { startListenMotion, type ListenMotion, type ListenOptions } from './listen-motion';

export interface SlidesLook {
  /** Words: lift with the shape (a sticker), slide up, or fade. */
  text: 'lift' | 'slide' | 'fade';
  /** Words on a paper card, or straight on the panel. */
  textBg: 'card' | 'panel';
  controls: 'dots' | 'bars' | 'count';
  /** The step number as a sticker on the art, or above the title. */
  number: 'sticker' | 'text';
  size: 's' | 'm' | 'l';
  /** Panel colour per step. */
  panel: 'pink' | 'alternate' | 'trio';
}

export interface SlidesSettings
  extends SlidesLook, Omit<ListenOptions, 'onEvent' | 'onFrame' | 'auto'> {
  arts: ListenArt[];
  /** Auto-play at all. */
  auto: boolean;
  /** After someone picks a step: keep auto-playing, or hold there. */
  afterTap: 'continue' | 'hold';
  /** Hold while a mouse is over it or focus is in it. */
  hoverHold: boolean;
}

export const SLIDES_DEFAULTS: SlidesSettings = {
  arts: ['disc', 'ribbon', 'eq', 'mouth'],
  text: 'fade',
  textBg: 'panel',
  controls: 'dots',
  number: 'text',
  size: 'm',
  panel: 'alternate',
  auto: true,
  afterTap: 'continue',
  hoverHold: true,
  beatsPerShape: 16,
  morphBeats: 1,
  liquid: 0.6,
  bpm: 124,
  speed: 1,
  tapSpeed: 2,
  tones: 'alternate',
  echoes: 'beat',
  behaviours: true,
  intensity: 0.6,
};

/** The settings the illustration's driver reads. */
const MOTION_KEYS = [
  'beatsPerShape',
  'morphBeats',
  'clearBeats',
  'bloomBeats',
  'liquid',
  'shadowLag',
  'bpm',
  'speed',
  'tapSpeed',
  'lift',
  'tones',
  'echoes',
  'behaviours',
  'intensity',
  'reduced',
] as const satisfies readonly (keyof ListenOptions & keyof SlidesSettings)[];

const PANELS: Record<SlidesLook['panel'], readonly string[]> = {
  pink: ['pink', 'pink', 'pink', 'pink'],
  alternate: ['pink', 'green', 'pink', 'green'],
  trio: ['pink', 'green', 'paper', 'green'],
};

export interface ListenSlides {
  readonly motion: ListenMotion;
  set(settings: Partial<SlidesSettings>): void;
  destroy(): void;
}

export function enhanceListenSlides(
  section: HTMLElement,
  initial: Partial<SlidesSettings> = {},
  hooks: Pick<ListenOptions, 'onFrame' | 'onEvent'> = {},
): ListenSlides | null {
  const root = section.querySelector<HTMLElement>('.lsl');
  const svg = section.querySelector<SVGSVGElement>('.lsl__svg');
  const list = section.querySelector<HTMLElement>('[data-slides]');
  const sticker = section.querySelector<HTMLElement>('[data-sticker]');
  const count = section.querySelector<HTMLElement>('[data-count]');
  const pauseBtn = section.querySelector<HTMLButtonElement>('[data-pause]');
  if (!root || !svg || !list || !pauseBtn) return null;
  const slides = [...list.querySelectorAll<HTMLElement>('[data-slide]')];
  const dots = [...section.querySelectorAll<HTMLButtonElement>('[data-go]')];

  let s: SlidesSettings = { ...SLIDES_DEFAULTS, ...initial };
  let interacted = false;
  let heldByTap = false;
  let hovering = false;
  let focused = false;
  let lastP = -1;
  const pad = (i: number) => String(i + 1).padStart(2, '0');

  const look = () => {
    root.dataset.text = s.text;
    root.dataset.textBg = s.textBg;
    root.dataset.controls = s.controls;
    root.dataset.number = s.number;
    root.dataset.size = s.size;
    root.style.setProperty('--lsl-bpm', String(s.bpm ?? 124));
    root.toggleAttribute('data-reduced', isReduced());
  };

  const show = (i: number, entering: boolean) => {
    slides.forEach((el, j) => {
      const on = j === i;
      el.toggleAttribute('data-current', on);
      el.removeAttribute('data-leaving');
      el.toggleAttribute('data-entering', on && entering);
      el.setAttribute('aria-hidden', String(!on));
    });
    dots.forEach((d, j) => {
      d.setAttribute('aria-current', String(j === i));
      d.toggleAttribute('data-done', j < i);
      d.style.removeProperty('--p');
    });
    if (count) count.textContent = pad(i);
    if (sticker) {
      sticker.textContent = pad(i);
      if (entering) {
        sticker.removeAttribute('data-pop');
        void sticker.offsetWidth; // restart the pop
        sticker.setAttribute('data-pop', '');
      }
    }
    lastP = -1;
  };
  const panelFor = (i: number) => {
    const bg = PANELS[s.panel][i] ?? 'pink';
    if (bg === 'pink') delete section.dataset.bg;
    else section.dataset.bg = bg;
  };

  // Reduced motion: nothing moves by itself; steps change by hand, with a short fade.
  const isReduced = () => s.reduced ?? matchMedia('(prefers-reduced-motion: reduce)').matches;
  const auto = () =>
    s.auto && !isReduced() && !heldByTap && !(s.hoverHold && (hovering || focused));
  const syncAuto = () => {
    motion.set({ auto: auto() });
    root.toggleAttribute('data-held', !auto());
  };

  const motionOptions = (): ListenOptions => ({
    ...Object.fromEntries(MOTION_KEYS.filter((k) => s[k] !== undefined).map((k) => [k, s[k]])),
    auto: auto(),
  });

  const motion = startListenMotion(svg, s.arts, {
    ...motionOptions(),
    onEvent(type, st) {
      hooks.onEvent?.(type, st);
      if (type === 'leave') {
        slides[st.index]?.setAttribute('data-leaving', '');
      }
      if (type === 'morph') panelFor(st.next);
      if (type === 'land') {
        root.style.removeProperty('--lsl-pace');
        panelFor(st.index);
        show(st.index, true);
      }
    },
    onFrame(st) {
      const dot = dots[st.index];
      if (dot && Math.abs(st.progress - lastP) > 0.004) {
        dot.style.setProperty('--p', st.progress.toFixed(3));
        lastP = st.progress;
      }
      hooks.onFrame?.(st);
    },
  });

  const userGo = (fn: () => void) => {
    if (!interacted) {
      interacted = true;
      list.setAttribute('aria-live', 'polite');
    }
    if (s.afterTap === 'hold') heldByTap = true;
    syncAuto();
    root.style.setProperty('--lsl-pace', String(s.tapSpeed ?? 2));
    fn();
  };

  const onDot = (e: Event) => {
    const i = Number((e.currentTarget as HTMLElement).dataset.go);
    userGo(() => motion.go(i));
  };
  const onPrev = () => userGo(() => motion.prev());
  const onNext = () => userGo(() => motion.next());
  const onPause = () => {
    const pause = pauseBtn.getAttribute('aria-pressed') !== 'true';
    pauseBtn.setAttribute('aria-pressed', String(pause));
    pauseBtn.setAttribute('aria-label', pause ? 'Play the slideshow' : 'Pause the slideshow');
    root.toggleAttribute('data-paused', pause);
    if (pause) motion.pause();
    else motion.play();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') onNext();
    else if (e.key === 'ArrowLeft') onPrev();
    else return;
    e.preventDefault();
  };
  let downX = 0;
  let downY = 0;
  let tracking = false;
  const onDown = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    tracking = true;
    downX = e.clientX;
    downY = e.clientY;
  };
  const onUp = (e: PointerEvent) => {
    if (!tracking) return;
    tracking = false;
    const dx = e.clientX - downX;
    const dy = e.clientY - downY;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      if (dx < 0) onNext();
      else onPrev();
    }
  };
  const onEnter = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovering = true;
    syncAuto();
  };
  const onLeave = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    hovering = false;
    syncAuto();
  };
  const onFocusIn = () => {
    focused = true;
    syncAuto();
  };
  const onFocusOut = (e: FocusEvent) => {
    if (root.contains(e.relatedTarget as Node | null)) return;
    focused = false;
    syncAuto();
  };

  dots.forEach((d) => d.addEventListener('click', onDot));
  section.querySelector('[data-prev]')?.addEventListener('click', onPrev);
  section.querySelector('[data-next]')?.addEventListener('click', onNext);
  pauseBtn.addEventListener('click', onPause);
  root.addEventListener('keydown', onKey);
  root.addEventListener('pointerdown', onDown);
  root.addEventListener('pointerup', onUp);
  root.addEventListener('pointercancel', () => (tracking = false));
  root.addEventListener('pointerenter', onEnter);
  root.addEventListener('pointerleave', onLeave);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('focusout', onFocusOut);

  look();
  show(motion.index, false);
  panelFor(motion.index);
  syncAuto();

  return {
    motion,
    set(next) {
      const artsBefore = s.arts;
      s = { ...s, ...next };
      look();
      if (next.arts) {
        next.arts.forEach((a, i) => {
          if (a !== artsBefore[i]) motion.setArt(i, a);
        });
      }
      if (next.afterTap === 'continue') heldByTap = false;
      panelFor(motion.index);
      motion.set(motionOptions());
      root.toggleAttribute('data-held', !auto());
    },
    destroy() {
      motion.destroy();
      dots.forEach((d) => d.removeEventListener('click', onDot));
      pauseBtn.removeEventListener('click', onPause);
      root.removeEventListener('keydown', onKey);
    },
  };
}
