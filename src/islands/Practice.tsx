/**
 * Practice mode at `/practice` (W2-07): unlimited "Name this subgenre" rounds, outside the daily
 * game. Same round and reveal screens as the daily (`src/islands/game/*`), a running score, and a
 * filter: all subgenres, or one pair (`?pair=<a>-vs-<b>`, the often-confused pairs first).
 *
 * Every answer counts for the ear profile (D14), never for the daily streak. Rounds come from the
 * build-time catalogue of game-eligible tracks (D17) through the pure `src/core/practice.ts`; the
 * seed comes from the visit's start time. Audio goes through the shared controller (D27).
 *
 * Keys are the daily's: `1`–`4` pick, `H` hint, `L` like, `Enter` start / next, Space play/pause.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  parsePair,
  playablePairs,
  type PracticeFilter,
  type PracticePair,
  type PracticeSubgenre,
  type PracticeTrack,
} from '../core/practice';
import { isLiked } from '../core/progress';
import { track } from '../lib/analytics';
import { play, prefetch, stop } from '../lib/audio';
import { previewKey } from '../lib/game/loader';
import { useProgress } from '../lib/progress/react';
import { progress } from '../lib/progress/store';
import MiniPlayer from './MiniPlayer';
import Reveal from './game/Reveal';
import RoundPanel from './game/RoundPanel';
import { makeDnaLookup, makeInfo, type SubgenreInfo } from './game/info';
import { btn, btnGhost, panel } from './game/styles';
import { useGameKeys } from './game/useGameKeys';
import { loadCatalog, type CatalogResult } from './practice/catalog';
import {
  initialPractice,
  reducePractice,
  type PracticeAction,
  type PracticeContext,
  type PracticeSession,
} from './practice/session';

export type PracticeSubgenreInfo = SubgenreInfo & PracticeSubgenre;

interface Props {
  subgenres: readonly PracticeSubgenreInfo[];
  /** `"a|b"` (slugs sorted) → `/compare/…` for every pair in the comparisons collection. */
  compare: Readonly<Record<string, string>>;
}

type LoadState = { kind: 'loading' } | CatalogResult;

export default function Practice({ subgenres, compare }: Props) {
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    progress().load();
    setLoad({ kind: 'loading' });
    void loadCatalog().then((r) => {
      if (!cancelled) setLoad(r);
    });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return (
    <div data-testid="practice" data-state={load.kind}>
      {load.kind === 'loading' && (
        <p role="status" className="text-text-muted">
          Loading practice&hellip;
        </p>
      )}

      {load.kind === 'none' && (
        <section className={panel} data-testid="practice-empty" aria-labelledby="empty-h">
          <h2 id="empty-h" className="m-0 text-2xl font-semibold">
            Practice is not ready yet
          </h2>
          <p className="mt-3 max-w-prose text-text-muted">
            There are no tracks to practise with yet. In the meantime, learn what each subgenre
            sounds like.
          </p>
          <p className="mt-5 flex flex-wrap gap-3">
            <a href="/subgenres" className={btn}>
              Browse subgenres
            </a>
            <a href="/daily" className={btnGhost}>
              Play the daily game
            </a>
          </p>
        </section>
      )}

      {load.kind === 'error' && (
        <section className={panel} data-testid="practice-error" aria-labelledby="err-h">
          <h2 id="err-h" className="m-0 text-2xl font-semibold">
            Could not load practice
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

      {load.kind === 'ok' && (
        <Session tracks={load.tracks} subgenres={subgenres} compare={compare} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------ session

/** The deep link's pair, if it names two known subgenres. */
function pairFromUrl(known: readonly string[]): { a: string; b: string } | null {
  return parsePair(new URLSearchParams(location.search).get('pair'), known);
}

function Session({
  tracks,
  subgenres,
  compare,
}: {
  tracks: readonly PracticeTrack[];
  subgenres: readonly PracticeSubgenreInfo[];
  compare: Readonly<Record<string, string>>;
}) {
  const ctx: PracticeContext = useMemo(() => ({ tracks, subgenres }), [tracks, subgenres]);
  const [s, dispatch] = useReducer(
    (st: PracticeSession, a: PracticeAction) => reducePractice(st, a, ctx),
    initialPractice,
  );
  const { state: saved, status } = useProgress();
  const info = makeInfo(subgenres);
  const dnaOf = makeDnaLookup(subgenres);

  // Filter choices: the often-confused pairs that have tracks on both sides, plus the deep link.
  const pairs = useMemo(() => playablePairs(subgenres, tracks), [subgenres, tracks]);
  const [choice, setChoice] = useState('all');
  const [linkNote, setLinkNote] = useState('');
  const linked = useRef<PracticePair | null>(null);
  const [extraPair, setExtraPair] = useState<PracticePair | null>(null);
  useEffect(() => {
    const wanted = new URLSearchParams(location.search).get('pair');
    if (!wanted) return;
    const hit = pairFromUrl(subgenres.map((x) => x.slug));
    const have = new Set(tracks.map((t) => t.answer));
    if (!hit || !have.has(hit.a) || !have.has(hit.b)) {
      setLinkNote('That pair is not available to practise, so all subgenres are shown.');
      return;
    }
    const id = [hit.a, hit.b].sort().join('-vs-');
    linked.current = { a: hit.a, b: hit.b, id };
    if (!pairs.some((p) => p.id === id)) setExtraPair(linked.current);
    setChoice(id);
  }, [subgenres, tracks, pairs]);

  const options: PracticePair[] = extraPair ? [extraPair, ...pairs] : pairs;
  const filterOf = (value: string): PracticeFilter => {
    const p = options.find((x) => x.id === value);
    return p ? { kind: 'pair', a: p.a, b: p.b } : { kind: 'all' };
  };

  const keyOf = (r: { providers: PracticeTrack['providers'] } | null) => (r ? previewKey(r) : null);

  const act = (action: PracticeAction) => {
    // Run the (pure) reducer once more to know the round to play inside this user gesture.
    const after = reducePractice(s, action, ctx);
    dispatch(action);
    return after;
  };
  const startPlaying = (after: PracticeSession) => {
    const key = keyOf(after.current);
    const upcoming = keyOf(after.next);
    prefetch([...new Set([key, upcoming].filter((k): k is string => k !== null))]);
    if (key) void play({ id: key, title: `Practice round ${after.number}` });
    else stop();
  };

  const onStart = () => {
    if (s.phase !== 'setup') return;
    const after = act({ type: 'start', filter: filterOf(choice), now: Date.now() });
    if (after.phase === 'round') startPlaying(after);
  };
  const onPick = (slug: string) => dispatch({ type: 'pick', slug });
  const onHint = () => dispatch({ type: 'hint' });
  const onNext = () => {
    if (s.phase !== 'reveal') return;
    startPlaying(act({ type: 'next' }));
  };
  const onChangeFilter = () => {
    if (s.phase !== 'reveal') return;
    stop();
    dispatch({ type: 'setup' });
  };

  const round = s.current;
  const liked = round ? isLiked(saved, round.trackId) : false;
  const onToggleLike = () => {
    if (round) progress().toggleLike({ trackId: round.trackId, subgenre: round.answer }, dnaOf);
  };

  useGameKeys({
    phase: s.phase === 'setup' ? 'intro' : s.phase,
    options: round?.options ?? [],
    hasHint: Boolean(round?.hint),
    onStart,
    onPick,
    onHint,
    onNext,
    onLike: onToggleLike,
  });

  // Focus: Start on setup; the heading when a round or a reveal appears.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (s.phase === 'setup') startRef.current?.focus();
    else headingRef.current?.focus();
  }, [s.phase, s.number]);

  // Record each answer once: the ear profile (not the streak) and one coarse event. Derived from
  // state, so a double click cannot count twice.
  const counted = useRef(0);
  useEffect(() => {
    if (s.answered <= counted.current || !s.last) return;
    counted.current = s.answered;
    progress().recordPractice({ answer: s.last.answer, correct: s.last.correct });
    track('practice_round', {
      correct: s.last.correct,
      hint_used: s.last.hintUsed,
      subgenre: s.last.answer,
    });
  }, [s.answered, s.last]);

  // Keep the next round's preview ready while the player reads the reveal.
  const upcomingKey = keyOf(s.next);
  useEffect(() => {
    if (s.phase !== 'setup' && upcomingKey) prefetch([upcomingKey]);
  }, [s.phase, upcomingKey]);

  // Stop the audio when leaving the page's practice (e.g. unmount).
  useEffect(() => () => stop(), []);

  let announcement = '';
  if (s.phase === 'reveal' && s.last && round) {
    announcement = s.last.correct
      ? `Correct. It was ${info(round.answer).name}.`
      : `Not quite. It was ${info(round.answer).name}. You picked ${info(s.last.picked).name}.`;
  } else if (s.phase === 'round' && s.hintShown && round?.hint) {
    announcement = `Hint: ${round.hint}`;
  }

  const pairLabel =
    s.filter.kind === 'pair' ? `${info(s.filter.a).name} vs ${info(s.filter.b).name}` : null;

  return (
    <div className="flex flex-col gap-6" data-phase={s.phase}>
      <p role="status" aria-live="polite" className="sr-only" data-testid="announcer">
        {announcement}
      </p>

      {!status.persistent && (
        <p className="m-0 text-text-muted" role="note" data-testid="not-saved">
          Your progress won&rsquo;t be saved: this browser blocks storage on the device. You can
          still practise.
        </p>
      )}

      {s.phase === 'setup' && (
        <section className={panel} aria-labelledby="setup-h" data-testid="practice-setup">
          <h2 id="setup-h" className="m-0 text-2xl font-semibold">
            Choose what to practise
          </h2>
          <p className="mt-3 max-w-prose text-text-muted">
            Unlimited rounds. Each answer builds your ear profile, but it does not touch the daily
            game or its streak. Keys: 1&ndash;4 to answer, H for a hint, L to like a track, Enter
            for the next round, Space to play or pause.
          </p>

          <div className="mt-5 flex flex-col gap-2">
            <label htmlFor="practice-filter" className="font-semibold">
              Subgenres
            </label>
            <select
              id="practice-filter"
              data-testid="practice-filter"
              value={choice}
              onChange={(e) => setChoice(e.target.value)}
              className="min-h-11 max-w-full rounded-lg border border-border bg-surface-overlay px-3 py-2 text-lg"
            >
              <option value="all">All subgenres</option>
              {options.length > 0 && (
                <optgroup label="Often-confused pairs">
                  {options.map((p) => (
                    <option key={p.id} value={p.id}>
                      {info(p.a).name} vs {info(p.b).name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {linkNote ? (
              <p role="status" className="m-0 text-text-muted" data-testid="pair-note">
                {linkNote}
              </p>
            ) : null}
          </div>

          {s.empty ? (
            <p role="alert" className="mt-4 mb-0 font-semibold text-danger" data-testid="no-pool">
              There are no tracks for that choice yet. Pick another.
            </p>
          ) : null}

          <p className="mt-5 flex flex-wrap items-center gap-3">
            <button
              type="button"
              ref={startRef}
              className={btn}
              data-testid="practice-start"
              onClick={onStart}
            >
              Start
            </button>
            <a href="/me" className={btnGhost}>
              My progress
            </a>
          </p>
        </section>
      )}

      {(s.phase === 'round' || s.phase === 'reveal') && round && (
        <>
          <div
            className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1"
            data-testid="progress"
          >
            <p className="m-0 font-semibold text-text-muted">
              Round {s.number}
              {pairLabel ? <span> &middot; {pairLabel}</span> : null}
            </p>
            <p className="m-0 font-semibold" data-testid="running-score">
              Score: {s.correct} / {s.answered}
            </p>
          </div>

          {s.phase === 'round' && (
            <RoundPanel
              round={round}
              previewKey={keyOf(round)}
              playerTitle={`Practice round ${s.number}`}
              hintShown={s.hintShown}
              info={info}
              onPick={onPick}
              onHint={onHint}
              headingRef={headingRef}
            />
          )}

          {s.phase === 'reveal' && s.last && (
            <Reveal
              round={round}
              picked={s.last.picked}
              correct={s.last.correct}
              hintUsed={s.last.hintUsed}
              info={info}
              compare={compare}
              headingRef={headingRef}
              liked={liked}
              onToggleLike={onToggleLike}
              nextLabel="Next round"
              onNext={onNext}
              actions={
                <button
                  type="button"
                  className={btnGhost}
                  data-testid="change-filter"
                  onClick={onChangeFilter}
                >
                  Change subgenres
                </button>
              }
            >
              <p className="mt-5 mb-0 font-semibold" data-testid="reveal-score">
                Score so far: {s.correct} of {s.answered}
              </p>
            </Reveal>
          )}
        </>
      )}

      <MiniPlayer />
      {/* Room so the fixed player never covers the last controls. */}
      <div aria-hidden="true" className="h-20" />
    </div>
  );
}
