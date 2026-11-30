/**
 * The daily "Name this subgenre" game (W2-05; D5, D8, D28). Loads today's static game by the
 * device's local date, then plays 5 rounds: listen → optional hint → pick 1 of 4 → reveal.
 *
 * Audio goes through the shared controller (`src/lib/audio`, D27): this island never creates an
 * `<audio>` element. All preview URLs are resolved in one `/api/previews` request on start.
 *
 * Keys: `1`–`4` pick, `H` hint, `Enter` start / next, Space play/pause (the controller's own key
 * handler; a focused button keeps Space for itself, so focus sits on a heading, not a button,
 * during a round).
 */
import { useEffect, useReducer, useRef, useState } from 'react';
import type { DailyGame as Game } from '../core/game';
import type { Dna } from '../core/types';
import { track } from '../lib/analytics';
import { prefetch, play, stop } from '../lib/audio';
import { localDate, isValidDate } from '../lib/game/date';
import { loadDailyGame, previewKey, type LoadResult } from '../lib/game/loader';
import { hintsUsed, initialSession, reduce, score, type Session } from '../lib/game/session';
import MiniPlayer from './MiniPlayer';
import PlayButton from './PlayButton';
import DnaOverlay from './game/DnaOverlay';
import { Icon } from './game/Icon';

export interface SubgenreInfo {
  slug: string;
  name: string;
  dna: Dna;
}

interface Props {
  subgenres: readonly SubgenreInfo[];
  /** `"a|b"` (slugs sorted) → `/compare/…` for every pair in the comparisons collection. */
  compare: Readonly<Record<string, string>>;
}

export const pairKey = (a: string, b: string): string => [a, b].sort().join('|');

const btn =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-accent px-5 font-semibold text-on-accent transition-colors hover:bg-accent-hover';
const btnGhost =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-text-muted px-5 font-semibold transition-colors hover:bg-surface-overlay';
const panel = 'rounded-lg bg-surface-raised p-5 sm:p-6';

type LoadState = { kind: 'loading' } | LoadResult;

/** Dev only: `/daily?date=YYYY-MM-DD` plays another day (the "nearest date" link uses it). */
function dateToPlay(): string {
  if (import.meta.env.DEV) {
    const wanted = new URLSearchParams(location.search).get('date');
    if (wanted && isValidDate(wanted)) return wanted;
  }
  return localDate();
}

export default function DailyGame({ subgenres, compare }: Props) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoad({ kind: 'loading' });
    void loadDailyGame({ today: dateToPlay(), dev: import.meta.env.DEV }).then((r) => {
      if (!cancelled) setLoad(r);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <div data-testid="daily-game" data-state={load.kind}>
      {load.kind === 'loading' && (
        <p role="status" className="text-text-muted">
          Loading today&rsquo;s game&hellip;
        </p>
      )}

      {load.kind === 'none' && (
        <section className={panel} data-testid="daily-empty" aria-labelledby="empty-h">
          <h2 id="empty-h" className="m-0 text-2xl font-semibold">
            No game today yet
          </h2>
          <p className="mt-3 max-w-prose text-text-muted">
            Today&rsquo;s five tracks are not ready. Check back soon, and in the meantime learn what
            each subgenre sounds like.
          </p>
          <p className="mt-5 flex flex-wrap gap-3">
            <a href="/subgenres" className={btn}>
              Browse subgenres
            </a>
            {load.nearest ? (
              <a
                href={`?date=${load.nearest}`}
                className={btnGhost}
                data-testid="dev-nearest"
                data-date={load.nearest}
              >
                Dev only: play {load.nearest}
              </a>
            ) : null}
          </p>
        </section>
      )}

      {load.kind === 'error' && (
        <section className={panel} data-testid="daily-error" aria-labelledby="err-h">
          <h2 id="err-h" className="m-0 text-2xl font-semibold">
            Could not load today&rsquo;s game
          </h2>
          <p role="alert" className="mt-3 text-text-muted">
            {load.message}
          </p>
          <p className="mt-5">
            <button type="button" className={btn} onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
          </p>
        </section>
      )}

      {load.kind === 'game' && (
        <Playing key={load.game.date} game={load.game} subgenres={subgenres} compare={compare} />
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------- playing

function Playing({
  game,
  subgenres,
  compare,
}: {
  game: Game;
  subgenres: readonly SubgenreInfo[];
  compare: Readonly<Record<string, string>>;
}) {
  const [s, dispatch] = useReducer(
    (st: Session, a: Parameters<typeof reduce>[1]) => reduce(st, a, game),
    initialSession,
  );
  const total = game.rounds.length;
  const round = game.rounds[s.index];
  const keys = game.rounds.map((r) => previewKey(r));
  const info = (slug: string): SubgenreInfo =>
    subgenres.find((x) => x.slug === slug) ?? {
      slug,
      name: slug,
      dna: { tempo: 5, groove: 5, percussion: 5, melody: 5, vocals: 5, energy: 5 },
    };

  const startRound = (i: number) => {
    const key = keys[i];
    if (key) void play({ id: key, title: `Round ${i + 1} of ${total}` });
    else stop();
  };

  const onStart = () => {
    if (s.phase !== 'intro') return;
    // One batch for the whole game; `play` below joins it.
    prefetch([...new Set(keys.filter((k): k is string => k !== null))]);
    dispatch({ type: 'start' });
    startRound(0);
  };
  const onPick = (slug: string) => dispatch({ type: 'pick', slug });
  const onHint = () => dispatch({ type: 'hint' });
  const onNext = () => {
    if (s.phase !== 'reveal') return;
    if (s.index >= total - 1) stop();
    else startRound(s.index + 1);
    dispatch({ type: 'next' });
  };

  // Keyboard. Keep the latest handlers in a ref so the listener is bound once.
  const latest = useRef({ s, round, onStart, onPick, onHint, onNext });
  latest.current = { s, round, onStart, onPick, onHint, onNext };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable)
        return;
      const { s: st, round: r, ...fn } = latest.current;
      if (e.key === 'Enter') {
        // A focused button or link acts on Enter itself.
        if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return;
        if (st.phase === 'intro') fn.onStart();
        else if (st.phase === 'reveal') fn.onNext();
        else return;
        e.preventDefault();
      } else if (st.phase === 'round' && r) {
        const n = Number(e.key);
        const slug = Number.isInteger(n) && n >= 1 ? r.options[n - 1] : undefined;
        if (slug) fn.onPick(slug);
        else if ((e.key === 'h' || e.key === 'H') && r.hint) fn.onHint();
        else return;
        e.preventDefault();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Focus: Start button on the intro; the new heading when a round, a reveal or the score appears.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (s.phase === 'intro') startRef.current?.focus();
    else headingRef.current?.focus();
  }, [s.phase, s.index]);

  // Analytics (W2-10, D33). Derived from state in effects, so a double click or a re-render cannot
  // send an event twice, and fire-and-forget: `track` never throws or waits, so a failing endpoint
  // cannot affect the game. Ids and storage are never involved.
  const sent = useRef({ start: false, rounds: 0, complete: false });
  useEffect(() => {
    const done = sent.current;
    if (s.phase !== 'intro' && !done.start) {
      done.start = true;
      track('game_start');
    }
    for (; done.rounds < s.results.length; done.rounds++) {
      const result = s.results[done.rounds];
      const played = game.rounds[done.rounds];
      if (!result || !played) continue;
      track('game_round', {
        round: done.rounds + 1,
        difficulty: played.difficulty,
        correct: result.correct,
        hint_used: result.hintUsed,
        subgenre: played.answer,
      });
    }
    if (s.phase === 'done' && !done.complete) {
      done.complete = true;
      track('game_complete', { score: score(s.results), hints: hintsUsed(s.results) });
    }
  }, [s.phase, s.results, game.rounds]);

  // Live announcement, derived from state so it can never get out of step with the screen.
  const last = s.results[s.results.length - 1];
  let announcement = '';
  if (s.phase === 'reveal' && last && round) {
    announcement = last.correct
      ? `Correct. It was ${info(round.answer).name}.`
      : `Not quite. It was ${info(round.answer).name}. You picked ${info(last.picked).name}.`;
  } else if (s.phase === 'round' && s.hintShown && round?.hint) {
    announcement = `Hint: ${round.hint}`;
  }

  return (
    <div className="flex flex-col gap-6" data-phase={s.phase}>
      <p role="status" aria-live="polite" className="sr-only" data-testid="announcer">
        {announcement}
      </p>

      {s.phase === 'intro' && (
        <section className={panel} aria-labelledby="intro-h" data-testid="daily-intro">
          <h2 id="intro-h" className="m-0 text-2xl font-semibold">
            Today&rsquo;s game
          </h2>
          <p className="mt-3 max-w-prose text-text-muted">
            {total} short previews. Listen, then pick the subgenre from four options. Keys:
            1&ndash;4 to answer, H for a hint, Enter for the next round, Space to play or pause.
          </p>
          <p className="mt-5">
            <button type="button" ref={startRef} className={btn} onClick={onStart}>
              Start
            </button>
          </p>
        </section>
      )}

      {(s.phase === 'round' || s.phase === 'reveal') && round && (
        <>
          <div className="flex items-center justify-between gap-4" data-testid="progress">
            <p className="m-0 font-semibold text-text-muted">
              Round {s.index + 1} of {total}
            </p>
            <div aria-hidden="true" className="flex gap-1.5">
              {game.rounds.map((_, i) => (
                <span
                  key={i}
                  className={`h-2 w-8 rounded-full ${
                    i < s.index || (i === s.index && s.phase === 'reveal')
                      ? 'bg-accent'
                      : i === s.index
                        ? 'bg-text-muted'
                        : 'bg-surface-overlay'
                  }`}
                />
              ))}
            </div>
          </div>

          {s.phase === 'round' && (
            <section className={panel} aria-labelledby="round-h" data-testid="round">
              <h2
                id="round-h"
                ref={headingRef}
                tabIndex={-1}
                className="m-0 text-2xl font-semibold outline-none"
              >
                Which subgenre is this?
              </h2>

              <div className="mt-4 flex flex-wrap items-center gap-3">
                {keys[s.index] ? (
                  <PlayButton
                    trackId={keys[s.index] as string}
                    title={`Round ${s.index + 1} of ${total}`}
                    label="Play / pause"
                    prefetchWhenVisible={false}
                  />
                ) : (
                  <p className="m-0 text-text-muted" data-testid="no-preview">
                    No preview is available for this round. You can still guess.
                  </p>
                )}
                {round.hint ? (
                  <button
                    type="button"
                    className={btnGhost}
                    aria-keyshortcuts="H"
                    disabled={s.hintShown}
                    onClick={onHint}
                  >
                    {s.hintShown ? 'Hint shown' : 'Hint'}
                    <kbd aria-hidden="true" className="text-sm text-text-muted">
                      H
                    </kbd>
                  </button>
                ) : null}
              </div>

              {s.hintShown && round.hint ? (
                <p className="mt-4 max-w-prose" data-testid="hint">
                  <strong>Hint:</strong> {round.hint}
                </p>
              ) : null}

              <div
                role="group"
                aria-label="Choose the subgenre"
                className="mt-5 grid gap-3 sm:grid-cols-2"
              >
                {round.options.map((slug, i) => (
                  <button
                    key={slug}
                    type="button"
                    data-testid={`option-${slug}`}
                    aria-keyshortcuts={String(i + 1)}
                    onClick={() => onPick(slug)}
                    className="flex min-h-14 items-center gap-3 rounded-lg border border-border bg-surface-overlay px-4 py-3 text-left text-lg font-semibold transition-colors hover:border-accent"
                  >
                    <kbd
                      aria-hidden="true"
                      className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-text-muted text-sm"
                    >
                      {i + 1}
                    </kbd>
                    <span>{info(slug).name}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {s.phase === 'reveal' && last && (
            <Reveal
              round={round}
              picked={last.picked}
              correct={last.correct}
              hintUsed={last.hintUsed}
              isLast={s.index >= total - 1}
              info={info}
              compare={compare}
              headingRef={headingRef}
              onNext={onNext}
            />
          )}
        </>
      )}

      {s.phase === 'done' && (
        <section className={panel} aria-labelledby="score-h" data-testid="score">
          <h2
            id="score-h"
            ref={headingRef}
            tabIndex={-1}
            className="m-0 text-3xl font-bold outline-none"
          >
            You scored <span data-testid="score-value">{score(s.results)}</span> / {total}
          </h2>
          <p className="mt-2 text-text-muted" data-testid="score-hints">
            Hints used in {hintsUsed(s.results)} of {total} rounds.
          </p>
          <ol className="mt-5 flex list-none flex-col gap-2 p-0">
            {s.results.map((r, i) => {
              const g = game.rounds[i];
              if (!g) return null;
              return (
                <li
                  key={i}
                  data-testid={`result-${i + 1}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-surface-overlay px-4 py-3"
                >
                  <span className="font-semibold">Round {i + 1}</span>
                  <span
                    className={`inline-flex items-center gap-1.5 font-semibold ${
                      r.correct ? 'text-success' : 'text-danger'
                    }`}
                  >
                    <Icon kind={r.correct ? 'check' : 'cross'} />
                    {r.correct ? 'Correct' : 'Wrong'}
                  </span>
                  <span>
                    {r.correct
                      ? info(g.answer).name
                      : `${info(g.answer).name} (you picked ${info(r.picked).name})`}
                  </span>
                  <span className="text-text-muted">{r.hintUsed ? 'Hint used' : 'No hint'}</span>
                </li>
              );
            })}
          </ol>
          <p className="mt-6 flex flex-wrap gap-3">
            <a href="/subgenres" className={btn}>
              Learn the subgenres
            </a>
            <a href="/" className={btnGhost}>
              Home
            </a>
          </p>
        </section>
      )}

      <MiniPlayer />
      {/* Room so the fixed player never covers the last controls. */}
      <div aria-hidden="true" className="h-20" />
    </div>
  );
}

// ------------------------------------------------------------------------------ reveal

function Reveal({
  round,
  picked,
  correct,
  hintUsed,
  isLast,
  info,
  compare,
  headingRef,
  onNext,
}: {
  round: Game['rounds'][number];
  picked: string;
  correct: boolean;
  hintUsed: boolean;
  isLast: boolean;
  info: (slug: string) => SubgenreInfo;
  compare: Readonly<Record<string, string>>;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  onNext: () => void;
}) {
  const answer = info(round.answer);
  const pick = info(picked);
  const compareHref = correct ? undefined : compare[pairKey(picked, round.answer)];
  const track = [round.title, round.artist].filter(Boolean).join(' – ');

  return (
    <section
      className={panel}
      aria-labelledby="reveal-h"
      data-testid="reveal"
      data-correct={correct}
    >
      <h2
        id="reveal-h"
        ref={headingRef}
        tabIndex={-1}
        className={`m-0 flex items-center gap-2 text-2xl font-semibold outline-none ${
          correct ? 'text-success' : 'text-danger'
        }`}
      >
        <Icon kind={correct ? 'check' : 'cross'} size={28} />
        <span data-testid="verdict">{correct ? 'Correct' : 'Not quite'}</span>
      </h2>
      <p className="mt-2 text-lg" data-testid="verdict-detail">
        It was <strong>{answer.name}</strong>
        {correct ? '.' : `. You picked ${pick.name}.`}
        {hintUsed ? <span className="text-text-muted"> (hint used)</span> : null}
      </p>
      {track ? <p className="mt-1 text-text-muted">Track: {track}</p> : null}

      <div className="mt-5">
        <DnaOverlay
          answer={{ label: answer.name, dna: answer.dna }}
          {...(correct ? {} : { pick: { label: pick.name, dna: pick.dna } })}
        />
      </div>

      <ul className="mt-5 flex list-none flex-col gap-2 p-0" data-testid="reveal-links">
        <li>
          <a href={`/subgenres/${answer.slug}`} target="_blank" rel="noopener">
            Learn about {answer.name}
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        </li>
        {!correct && (
          <li>
            <a href={`/subgenres/${pick.slug}`} target="_blank" rel="noopener">
              Learn about {pick.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        )}
        {compareHref ? (
          <li>
            <a href={compareHref} target="_blank" rel="noopener">
              Compare {pick.name} and {answer.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        ) : null}
      </ul>

      <p className="mt-6">
        <button type="button" className={btn} data-testid="next" onClick={onNext}>
          {isLast ? 'See score' : 'Next round'}
          <kbd aria-hidden="true" className="text-sm opacity-80">
            Enter
          </kbd>
        </button>
      </p>
    </section>
  );
}
