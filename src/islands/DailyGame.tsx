/**
 * The daily "Name this subgenre" game (W2-05; D5, D8, D28). Loads today's static game by the
 * device's local date, then plays 5 rounds: listen → optional hint → pick 1 of 4 → reveal.
 *
 * Audio goes through the shared controller (`src/lib/audio`, D27): this island never creates an
 * `<audio>` element. All preview URLs are resolved in one `/api/previews` request on start.
 *
 * Keys: `1`–`4` pick, `H` hint, `L` like, `Enter` start / next, Space play/pause (the controller's
 * own key handler; a focused button keeps Space for itself, so focus sits on a heading, not a
 * button, during a round).
 *
 * Focus and resume (G-01, D65): while a game is on, `<html data-game="on">` hides the footer and
 * the page header and the page does not scroll; leaving mid-game saves the state
 * (`src/lib/game/saved-session.ts`), and coming back within an hour shows a "Paused" card whose
 * button resumes it.
 *
 * Progress (W2-07): a finished game is recorded on the device (`src/lib/progress`); a day that is
 * already recorded opens straight on its result screen, so the daily cannot be replayed; the
 * result shows the streak; "I like this" at each reveal is a taste signal (D14).
 */
import { useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import type { DailyGame as Game } from '../core/game';
import {
  daysSinceFirstPlay,
  firstPlayBucket,
  isLiked,
  recordDay,
  streak,
  streakBucket,
} from '../core/progress';
import { track } from '../lib/analytics';
import { prefetch, play, stop } from '../lib/audio';
import { localDate, isValidDate } from '../lib/game/date';
import {
  SESSION_KEY,
  clearSavedSession,
  loadSavedSession,
  saveSession,
} from '../lib/game/saved-session';
import { loadDailyGame, previewKey, type LoadResult } from '../lib/game/loader';
import { hintsUsed, initialSession, reduce, score, type Session } from '../lib/game/session';
import { dayNumber } from '../core/share';
import type { Dna } from '../core/types';
import { useProgress } from '../lib/progress/react';
import { localStorageAdapter } from '../lib/progress/storage';
import { progress } from '../lib/progress/store';
import { SITE_URL } from '../lib/site-config';
import Result from './game/Result';
import Reveal from './game/Reveal';
import RoundPanel from './game/RoundPanel';
import { makeDnaLookup, makeInfo, type SubgenreInfo } from './game/info';
import { restoreSession, toRecords } from './game/restore';
import RoundDots from './game/RoundDots';
import PanelGrain from './PanelGrain';
import SoundDna from './dna/SoundDna';
import { useGameKeys } from './game/useGameKeys';

export type { SubgenreInfo } from './game/info';

interface Props {
  subgenres: readonly SubgenreInfo[];
  /** `"a|b"` (slugs sorted) → `/compare/…` for every pair in the comparisons collection. */
  compare: Readonly<Record<string, string>>;
  /** Origin for the link in the share text; defaults to the site constant. */
  siteUrl?: string;
}

/** The intro's mystery Star: every dimension at 5, so it gives nothing away. */
const MYSTERY: Dna = { tempo: 5, groove: 5, percussion: 5, melody: 5, vocals: 5, energy: 5 };
/** A small "?" sticker for the small intro Star. */
const STICKER = {
  width: '2.4rem',
  height: '2.4rem',
  fontSize: '1.2rem',
  top: '-6%',
  right: '-12%',
};

type LoadState = { kind: 'loading' } | LoadResult;

/** Dev only: `/daily?date=YYYY-MM-DD` plays another day (the "nearest date" link uses it). */
function dateToPlay(): string {
  if (import.meta.env.DEV) {
    const wanted = new URLSearchParams(location.search).get('date');
    if (wanted && isValidDate(wanted)) return wanted;
  }
  return localDate();
}

export default function DailyGame({ subgenres, compare, siteUrl = SITE_URL }: Props) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    // Read the device's progress first: `Playing` decides from it whether today is already done.
    progress().load();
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
      {/* While today's game loads, the intro card is already there (built into the page), so the
          largest element paints with the page instead of after the fetch (LCP budget). */}
      {load.kind === 'loading' && (
        <>
          <p role="status" className="sr-only">
            Loading today&rsquo;s game&hellip;
          </p>
          <IntroCard total={5} />
        </>
      )}

      {load.kind === 'none' && (
        <section className="panel panel-paper" data-testid="daily-empty" aria-labelledby="empty-h">
          <h2 id="empty-h" className="text-display-sm m-0">
            No game today yet
          </h2>
          <p className="mt-3 max-w-prose text-text-muted">
            Today&rsquo;s five tracks are not ready. Check back soon, and in the meantime learn what
            each subgenre sounds like.
          </p>
          <p className="mt-5 flex flex-wrap gap-3">
            <a href="/subgenres/" className="btn btn-primary">
              Browse subgenres
            </a>
            {load.nearest ? (
              <a
                href={`?date=${load.nearest}`}
                className="btn btn-secondary"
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
        <section className="panel panel-paper" data-testid="daily-error" aria-labelledby="err-h">
          <h2 id="err-h" className="text-display-sm m-0">
            Could not load today&rsquo;s game
          </h2>
          <p role="alert" className="mt-3 text-text-muted">
            {load.message}
          </p>
          <p className="mt-5">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Try again
            </button>
          </p>
        </section>
      )}

      {load.kind === 'game' && (
        <Playing
          key={load.game.date}
          game={load.game}
          subgenres={subgenres}
          compare={compare}
          siteUrl={siteUrl}
        />
      )}
    </div>
  );
}

// ----------------------------------------------------------------------------- playing

function Playing({
  game,
  subgenres,
  compare,
  siteUrl,
}: {
  game: Game;
  subgenres: readonly SubgenreInfo[];
  compare: Readonly<Record<string, string>>;
  siteUrl: string;
}) {
  // A day that is already recorded opens on its result screen (no replay of the daily).
  const restored = useRef(restoreSession(game, progress().state.get().days[game.date]));
  const [s, dispatch] = useReducer(
    (st: Session, a: Parameters<typeof reduce>[1]) => reduce(st, a, game),
    restored.current ?? initialSession,
  );
  // A game left half-way within the last hour (not for a day that is already recorded).
  const store = useRef(localStorageAdapter(undefined, SESSION_KEY));
  const pausedAtLoad = useRef(
    restored.current ? null : loadSavedSession(store.current, game, Date.now()),
  );
  const [paused, setPaused] = useState<Session | null>(pausedAtLoad.current);
  const { state: saved, status } = useProgress();
  const total = game.rounds.length;
  const round = game.rounds[s.index];
  const keys = game.rounds.map((r) => previewKey(r));
  const info = makeInfo(subgenres);
  const dnaOf = makeDnaLookup(subgenres);

  const startRound = (i: number) => {
    const key = keys[i];
    if (key) void play({ id: key, title: `Round ${i + 1} of ${total}` });
    else stop();
  };

  // One batch for the whole game; `play` joins it.
  const prefetchAll = () => prefetch([...new Set(keys.filter((k): k is string => k !== null))]);
  const onResume = () => {
    if (s.phase !== 'intro' || !paused) return;
    prefetchAll();
    dispatch({ type: 'restore', session: paused });
    setPaused(null);
    // Round or reveal, the track plays again from 0 (the reveal's "Listen on" link needs it).
    startRound(paused.index);
  };
  const onStart = () => {
    if (s.phase !== 'intro') return;
    if (paused) return onResume();
    prefetchAll();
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

  const liked = round ? isLiked(saved, round.trackId) : false;
  const onToggleLike = () => {
    if (round) progress().toggleLike({ trackId: round.trackId, subgenre: round.answer }, dnaOf);
  };

  useGameKeys({
    phase: s.phase,
    options: round?.options ?? [],
    hasHint: Boolean(round?.hint),
    onStart,
    onPick,
    onHint,
    onNext,
    onLike: onToggleLike,
  });

  // Focus: Start button on the intro; the new heading when a round, a reveal or the score appears.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (s.phase === 'intro') startRef.current?.focus();
    else headingRef.current?.focus();
  }, [s.phase, s.index]);

  // Analytics (W2-10, D35). Derived from state in effects, so a double click or a re-render cannot
  // send an event twice, and fire-and-forget: `track` never throws or waits, so a failing endpoint
  // cannot affect the game. Ids and storage are never involved.
  // A paused game was started (and its rounds counted) before: nothing is sent twice.
  const sent = useRef(
    restored.current
      ? { start: true, rounds: s.results.length, complete: true }
      : pausedAtLoad.current
        ? { start: true, rounds: pausedAtLoad.current.results.length, complete: false }
        : { start: false, rounds: 0, complete: false },
  );
  useEffect(() => {
    const done = sent.current;
    if (s.phase !== 'intro' && !done.start) {
      done.start = true;
      // Only a coarse bucket (0, 1, 2-6, 7-29, 30+), derived on this device from the progress
      // store: no date, no id (D35).
      const days = daysSinceFirstPlay(progress().state.get(), localDate());
      track('game_start', { days_since_first_play: firstPlayBucket(days) });
    }
    // Same coarse bucket on each answer and on the result, so accuracy can be read by how long
    // a device has been playing (MET-01). Computed once per effect run, from the device only.
    const cohort = firstPlayBucket(daysSinceFirstPlay(progress().state.get(), localDate()));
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
        picked: result.picked,
        days_since_first_play: cohort,
      });
    }
    if (s.phase === 'done' && !done.complete) {
      done.complete = true;
      // The streak the result screen shows: this game's day counted, even before it is stored.
      const withGame = recordDay(progress().state.get(), game.date, toRecords(game, s.results));
      const run = streak(withGame, game.date).current;
      track('game_complete', {
        score: score(s.results),
        hints: hintsUsed(s.results),
        days_since_first_play: cohort,
        streak: streakBucket(run),
      });
    }
  }, [s.phase, s.results, game]);

  // Record the finished game once. A restored day is already stored.
  const recorded = useRef(restored.current !== null);
  useEffect(() => {
    if (s.phase !== 'done' || recorded.current) return;
    recorded.current = true;
    progress().recordDay(game.date, toRecords(game, s.results));
  }, [s.phase, s.results, game]);

  // Pause on every action (the hour counts from the last one); the score screen clears it.
  useEffect(() => {
    if (s.phase === 'round' || s.phase === 'reveal') {
      saveSession(store.current, game, s, Date.now());
    } else if (s.phase === 'done') {
      clearSavedSession(store.current);
    }
  }, [s, game]);

  // Focus mode: no footer, no page header and no scrolling while a game is on (see components.css).
  const inGame = s.phase === 'round' || s.phase === 'reveal';
  useEffect(() => {
    if (!inGame) return;
    const root = document.documentElement;
    root.dataset['game'] = 'on';
    return () => {
      delete root.dataset['game'];
    };
  }, [inGame]);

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
    <div className="flex flex-col gap-6 max-sm:gap-3" data-phase={s.phase}>
      <p role="status" aria-live="polite" className="sr-only" data-testid="announcer">
        {announcement}
      </p>

      {s.phase === 'intro' && !paused && (
        <IntroCard day={dayNumber(game.date)} total={total} startRef={startRef} onStart={onStart} />
      )}

      {s.phase === 'intro' && paused && (
        <ResumeCard
          day={dayNumber(game.date)}
          at={paused.index + 1}
          total={total}
          startRef={startRef}
          onResume={onResume}
        />
      )}

      {(s.phase === 'round' || s.phase === 'reveal') && round && (
        <>
          <div className="game-count game-count--dots" data-testid="progress">
            <p className="sr-only">
              Round {s.index + 1} of {total}
            </p>
            <RoundDots total={total} index={s.index} results={s.results} />
          </div>

          {s.phase === 'round' && (
            <RoundPanel
              round={round}
              previewKey={keys[s.index] ?? null}
              playerTitle={`Round ${s.index + 1} of ${total}`}
              hintShown={s.hintShown}
              info={info}
              onPick={onPick}
              onHint={onHint}
              headingRef={headingRef}
            />
          )}

          {s.phase === 'reveal' && last && (
            <Reveal
              round={round}
              picked={last.picked}
              correct={last.correct}
              hintUsed={last.hintUsed}
              info={info}
              compare={compare}
              headingRef={headingRef}
              liked={liked}
              onToggleLike={onToggleLike}
              nextLabel={s.index >= total - 1 ? 'See your score' : 'Next track'}
              onNext={onNext}
              index={s.index}
              flag={{ trackId: round.trackId, source: 'daily', date: game.date, subgenres }}
            />
          )}
        </>
      )}

      {s.phase === 'done' && (
        <Result
          game={game}
          results={s.results}
          info={info}
          compare={compare}
          siteUrl={siteUrl}
          headingRef={headingRef}
          streak={streak(recordDay(saved, game.date, toRecords(game, s.results)), game.date)}
          persistent={status.persistent}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------- intro card

/**
 * The start card. Without `day` it is the loading stand-in: same size and look, no number yet and
 * a disabled button, so the page's largest element is on screen before today's game arrives.
 */
function IntroCard({
  day,
  total,
  startRef,
  onStart,
}: {
  day?: number;
  total: number;
  startRef?: RefObject<HTMLButtonElement | null>;
  onStart?: () => void;
}) {
  const ready = day !== undefined;
  return (
    <section
      className="panel panel-paper"
      aria-labelledby={ready ? 'intro-h' : undefined}
      aria-busy={ready ? undefined : true}
      data-testid={ready ? 'daily-intro' : 'daily-intro-loading'}
    >
      <PanelGrain />
      <div className="flex items-center gap-5 md:gap-8">
        <div className="relative w-24 shrink-0 md:w-40">
          <SoundDna dna={MYSTERY} bpm={122} label="Today’s first track" />
          <span className="sticker" aria-hidden="true" style={STICKER}>
            ?
          </span>
        </div>
        <div>
          <p className="eyebrow">Today</p>
          <h2 id={ready ? 'intro-h' : undefined} className="text-display-md mt-1">
            Houser Daily{ready ? ` #${day}` : ''}
          </h2>
        </div>
      </div>
      <p className="mt-5 max-w-[44ch] text-lg">{total} tracks, 30 seconds each, 4 choices.</p>
      <p className="mt-6 mb-0">
        <button
          type="button"
          ref={startRef}
          className="btn btn-primary"
          onClick={onStart}
          disabled={!ready}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
          Play today&rsquo;s five
        </button>
      </p>
    </section>
  );
}

// -------------------------------------------------------------------------------- resume card

/** A game left half-way, within the hour. The button is the tap that lets audio start (iOS). */
function ResumeCard({
  day,
  at,
  total,
  startRef,
  onResume,
}: {
  day: number;
  at: number;
  total: number;
  startRef: RefObject<HTMLButtonElement | null>;
  onResume: () => void;
}) {
  return (
    <section className="panel panel-paper" aria-labelledby="resume-h" data-testid="daily-resume">
      <PanelGrain />
      <div className="flex items-center gap-5 md:gap-8">
        <div className="relative w-24 shrink-0 md:w-40">
          <SoundDna dna={MYSTERY} bpm={122} label="Your game, paused" />
          <span className="sticker" aria-hidden="true" style={STICKER}>
            ?
          </span>
        </div>
        <div>
          <p className="eyebrow">Paused &middot; Houser Daily #{day}</p>
          <h2 id="resume-h" className="text-display-md mt-1">
            Track {at} of {total}
          </h2>
        </div>
      </div>
      <p className="mt-5 max-w-[44ch] text-lg">Pick up where you left off.</p>
      <p className="mt-6 mb-0">
        <button type="button" ref={startRef} className="btn btn-primary" onClick={onResume}>
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
          Resume
        </button>
      </p>
    </section>
  );
}
