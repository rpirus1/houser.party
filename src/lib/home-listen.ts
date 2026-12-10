/**
 * Home listening strip (H-01), phones only. Turns the server-rendered subgenre strip on the home
 * page into a strip you can listen through: the most visible card is "focused" (its print moves,
 * the counter follows it), and once the round sound button is on, the focused card's #1 track
 * plays through the global audio controller. Swiping settles on another card: its track takes
 * over with the controller's fade. A clip that ends scrolls on to the next card.
 *
 * Loaded by a small module script in `src/pages/index.astro` only when the strip nears the screen
 * on a phone. Not a React island on purpose: the page otherwise ships no framework, and this needs
 * none. The cards stay plain links; the sound button lives outside them.
 *
 * Network: nothing is asked of `/api/previews` before the first tap. That tap queues every card's
 * track in one prefetch (the resolver sends at most 10 ids per request, so 15 cards are 2) and
 * plays the focused one inside the tap (iOS needs that for the AudioContext).
 */
import {
  counterLabel,
  nextCard,
  parseProgressVariant,
  pickFocused,
  progressShare,
  steppedShare,
} from '../core/home-listen';
import { track } from './analytics';
import { pause, play, prefetch, stop } from './audio/engine';
import * as store from './audio/store';

interface Card {
  li: HTMLElement;
  slug: string;
  key: string | null;
  title: string;
  artist: string;
}

/** Wait this long after the strip stops scrolling before switching tracks. */
const SETTLE_MS = 300;
/** If a smooth scroll fires no scroll events at all, still play the next card after this. */
const ADVANCE_FALLBACK_MS = 900;
const NUDGE_PX = 24;
/** Ticks in the "30 ticks" progress (one per second of a 30 s preview). */
const TICKS = 30;
const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, hidden = false) {
  const e = document.createElement(tag);
  e.className = cls;
  if (hidden) e.setAttribute('aria-hidden', 'true');
  return e;
}

/** iOS Safari 17.4+ ticks the Taptic Engine when a `switch` checkbox toggles; elsewhere, vibrate. */
function haptic() {
  try {
    navigator.vibrate?.(15);
  } catch {
    /* not allowed here */
  }
  // A throwaway hidden switch, clicked through its label inside the tap. It is never focusable or
  // announced and is gone again at once, so the sound button stays the one control.
  const prev = document.activeElement;
  const label = document.createElement('label');
  label.setAttribute('aria-hidden', 'true');
  label.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none';
  const input = document.createElement('input');
  input.type = 'checkbox';
  input.setAttribute('switch', '');
  input.tabIndex = -1;
  label.append(input);
  document.body.append(label);
  label.click();
  label.remove();
  if (prev instanceof HTMLElement && document.activeElement !== prev) {
    prev.focus({ preventScroll: true });
  }
}

export function enhance(strip: HTMLElement): void {
  if (strip.dataset['enhanced'] !== undefined) return;
  const section = strip.closest<HTMLElement>('[data-listen-section]');
  const ui = section?.querySelector<HTMLElement>('[data-listen-ui]');
  const counter = ui?.querySelector<HTMLElement>('[data-listen-count]');
  const dots = ui ? [...ui.querySelectorAll<HTMLElement>('.listen-dots > li')] : [];
  const dock = section?.querySelector<HTMLElement>('[data-listen-dock]');
  const toggle = dock?.querySelector<HTMLButtonElement>('button');
  if (!section || !ui || !counter || !dock || !toggle) return;
  const button: HTMLButtonElement = toggle;
  const count: HTMLElement = counter;

  const cards: Card[] = [...strip.children].map((el) => {
    const li = el as HTMLElement;
    return {
      li,
      slug: li.dataset['slug'] ?? '',
      key: li.dataset['trackKey'] || null,
      title: li.dataset['trackTitle'] ?? '',
      artist: li.dataset['trackArtist'] ?? '',
    };
  });
  const first = cards[0];
  if (!first) return;
  strip.dataset['enhanced'] = '';

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let focused = -1;
  let soundOn = false;
  let tapped = false;
  let sectionVisible = false;
  /** The focused card whose clip has finished: not replayed until the focus moves. */
  let finished: number | null = null;
  let settleTimer: ReturnType<typeof setTimeout> | undefined;

  // PROTOTYPE: pick one before merge. `?p=1|2|3|4` picks how the playing card shows progress
  // (see components.css, "Progress variants"). All four read --p (0…1) / --ps (whole seconds)
  // set on the focused card, so the JS is the same for each; only the extra pieces differ.
  const variant = parseProgressVariant(new URLSearchParams(location.search).get('p'));
  strip.dataset['progress'] = variant;

  // The "now playing" chip, moved into whichever card is focused. Its text is the one thing a
  // screen reader gets; every progress visual is aria-hidden.
  const now = el('div', 'listen-now');
  now.hidden = true;
  now.dataset['testid'] = 'home-now';
  const chip = el('div', 'listen-now__chip');
  const note = el('span', 'listen-now__note', true);
  note.textContent = '♪';
  const nowLabel = el('p', 'listen-now__label');
  chip.append(note, nowLabel);
  now.append(chip);
  /** p1: the same text in inverted colours, clipped to the played part. */
  const fillText = el('span', 'listen-now__fill-text');
  if (variant === '1') {
    const fill = el('span', 'listen-now__fill', true);
    fill.dataset['testid'] = 'progress-fill';
    fill.append(note.cloneNode(true), fillText);
    chip.append(fill);
  }
  if (variant === '3') {
    const eq = el('span', 'listen-now__eq', true);
    eq.append(el('i', ''), el('i', ''), el('i', ''));
    const ticks = el('span', 'listen-now__ticks', true);
    ticks.dataset['testid'] = 'progress-ticks';
    chip.prepend(eq);
    now.append(ticks);
  }
  /** p2: a stroke tracing the card's rounded edge, inserted into the (tilted) card itself. */
  const trace = document.createElementNS(SVG_NS, 'svg');
  if (variant === '2') {
    trace.setAttribute('class', 'listen-trace');
    trace.setAttribute('aria-hidden', 'true');
    trace.dataset['testid'] = 'progress-trace';
    const rect = document.createElementNS(SVG_NS, 'rect');
    rect.setAttribute('pathLength', '1');
    trace.append(rect);
  }
  /** p4: a muted copy of each print under the real one, which rises bottom to top. */
  if (variant === '4') {
    for (const c of cards) {
      const print = c.li.querySelector('.dna__print');
      if (!print) continue;
      const muted = print.cloneNode(true) as Element;
      muted.classList.add('listen-print-muted');
      print.classList.add('listen-print-live');
      print.before(muted);
      // The halftone runs past the star, so scale the wipe to the star's own height: the
      // inset is measured on the print's inner group, in that group's coordinates.
      const inner = print.firstElementChild as SVGGraphicsElement | null;
      const body = c.li.querySelector<SVGGraphicsElement>('.dna__body');
      if (inner && body) {
        const g = inner.getBBox();
        const star = body.getBBox();
        const dy = inner.transform.baseVal.consolidate()?.matrix.f ?? 0;
        if (g.height > 0) {
          const top = (star.y - (g.y + dy)) / g.height;
          const bottom = (star.y + star.height - (g.y + dy)) / g.height;
          c.li.style.setProperty('--wipe-top', String(Math.max(0, top)));
          c.li.style.setProperty('--wipe-bottom', String(Math.min(1, bottom)));
        }
      }
    }
  }
  // END PROTOTYPE

  ui.classList.remove('invisible');
  dock.hidden = false;

  const focusedCard = () => cards[focused] ?? first;
  const st = () => store.state.get();
  const busy = () => st() === 'playing' || st() === 'loading';
  const blocked = () => st() === 'paused' && store.error.get() === 'Tap play to start.';

  function render() {
    button.setAttribute('aria-pressed', String(soundOn));
    button.toggleAttribute('data-hint', !tapped && sectionVisible && !reduced);
    const c = focusedCard();
    if (now.parentElement !== c.li) c.li.append(now);
    const card = c.li.querySelector('.card-print');
    if (variant === '2' && card && trace.parentElement !== card) card.append(trace);
    const cur = store.current.get();
    let text = '';
    let listening = false;
    if (soundOn) {
      if (!c.key || (cur?.id === c.key && st() === 'error')) text = 'No preview';
      else if (cur?.id === c.key && blocked()) text = 'Tap the speaker to play';
      else if (cur?.id === c.key && (busy() || st() === 'paused')) {
        text = `${c.title} – ${c.artist}`;
        listening = true;
      }
    }
    now.hidden = !text;
    nowLabel.textContent = text;
    fillText.textContent = text;
    // [data-listening]: progress shows; [data-playing]: it moves (the p3 equaliser bounces).
    c.li.toggleAttribute('data-listening', listening);
    c.li.toggleAttribute('data-playing', listening && st() === 'playing');
    progress();
  }

  function progress() {
    const c = focusedCard();
    const mine = store.current.get()?.id === c.key;
    const pos = mine ? store.position.get() : 0;
    const d = store.duration.get() || 30;
    c.li.style.setProperty('--p', String(progressShare(pos, d)));
    c.li.style.setProperty('--ps', String(steppedShare(pos, d, TICKS)));
  }

  function setFocus(i: number) {
    if (i === focused) return;
    const old = cards[focused]?.li;
    old?.removeAttribute('data-focused');
    old?.removeAttribute('data-listening');
    old?.removeAttribute('data-playing');
    old?.style.removeProperty('--p');
    old?.style.removeProperty('--ps');
    focused = i;
    finished = null;
    focusedCard().li.dataset['focused'] = '';
    count.textContent = counterLabel(focused, cards.length);
    dots.forEach((d, j) => d.toggleAttribute('data-current', j === focused));
    render();
  }

  /** Make the audio match the focused card. Safe to call any time: it only acts when needed. */
  function sync() {
    if (!soundOn || !sectionVisible || document.hidden) return;
    const c = focusedCard();
    if (!c.key) {
      if (busy()) pause();
      render();
      return;
    }
    if (finished === focused) return;
    const cur = store.current.get();
    if (cur?.id === c.key && busy()) return;
    const resume = cur?.id === c.key && st() === 'paused' && store.position.get() > 0;
    void play({ id: c.key, title: c.title, artist: c.artist });
    if (!resume) track('home_listen', { subgenre: c.slug });
  }

  function scrollToCard(i: number) {
    cards[i]?.li.scrollIntoView({
      inline: 'start',
      block: 'nearest',
      behavior: reduced ? 'auto' : 'smooth',
    });
  }

  // ---------------------------------------------------------------- focus inside the strip
  const ratios = cards.map(() => 0);
  const focusIo = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const i = cards.findIndex((c) => c.li === e.target);
        if (i >= 0) ratios[i] = e.intersectionRatio;
      }
      setFocus(pickFocused(ratios, Math.max(focused, 0)));
    },
    { root: strip, threshold: [0, 0.25, 0.5, 0.75, 1] },
  );
  cards.forEach((c) => focusIo.observe(c.li));
  setFocus(0);

  strip.addEventListener(
    'scroll',
    () => {
      clearTimeout(settleTimer);
      settleTimer = setTimeout(sync, SETTLE_MS);
    },
    { passive: true },
  );

  // ---------------------------------------------------------------- the section on screen
  const sectionIo = new IntersectionObserver((entries) => {
    const visible = entries.some((e) => e.isIntersecting);
    if (visible === sectionVisible) return;
    sectionVisible = visible;
    if (!visible && soundOn && busy()) pause();
    if (visible) sync();
    render();
  });
  sectionIo.observe(section);

  document.addEventListener('visibilitychange', () => {
    if (!soundOn) return;
    if (document.hidden) {
      if (busy()) pause();
    } else sync();
  });

  // One nudge the first time the strip is properly in view: the cards slide left a little and
  // back, so the next one shows it is there.
  if (!reduced) {
    const nudgeIo = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        nudgeIo.disconnect();
        for (const c of cards) {
          c.li.animate(
            [{ translate: '0 0' }, { translate: `-${NUDGE_PX}px 0` }, { translate: '0 0' }],
            { duration: 900, delay: 250, easing: 'ease-in-out' },
          );
        }
      },
      { threshold: 0.6 },
    );
    nudgeIo.observe(strip);
  }

  // ---------------------------------------------------------------- the sound button
  button.addEventListener('click', () => {
    haptic();
    if (soundOn && !blocked()) {
      soundOn = false;
      stop();
      render();
      return;
    }
    const wasOn = soundOn;
    soundOn = true;
    if (!tapped) {
      tapped = true;
      // Every card's track in one queue, the focused one first; the play below sends it at once.
      const keys = [focused, ...cards.keys()]
        .map((i) => cards[i]?.key)
        .filter((k): k is string => !!k);
      prefetch([...new Set(keys)]);
    }
    if (!wasOn) track('home_sound_on');
    finished = null;
    sync(); // inside the tap: iOS unlocks audio only here
    render();
  });

  // ---------------------------------------------------------------- the controller
  store.state.listen(render);
  store.current.listen(render);
  store.error.listen(render);
  store.position.listen(() => {
    if (!now.hidden) progress();
  });
  store.ended.listen((e) => {
    const c = focusedCard();
    if (!soundOn || !e || e.id !== c.key) return;
    finished = focused;
    const next = nextCard(focused, cards.length);
    if (next === null) return render(); // the last card: stop here, sound stays on
    scrollToCard(next);
    clearTimeout(settleTimer);
    settleTimer = setTimeout(sync, ADVANCE_FALLBACK_MS);
  });

  render();
}
