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
import {
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  parsePair,
  playablePairs,
  type PracticeFilter,
  type PracticePair,
  type PracticeSubgenre,
  type PracticeTrack,
} from '../core/practice';
import { daysSinceFirstPlay, firstPlayBucket, isLiked } from '../core/progress';
import type { Dna } from '../core/types';
import { track } from '../lib/analytics';
import { play, prefetch, stop } from '../lib/audio';
import { localDate } from '../lib/game/date';
import { previewKey } from '../lib/game/loader';
import { useProgress } from '../lib/progress/react';
import { progress } from '../lib/progress/store';
import Reveal from './game/Reveal';
import RoundPanel from './game/RoundPanel';
import { makeDnaLookup, makeInfo, type SubgenreInfo } from './game/info';
import SoundDna from './dna/SoundDna';
import PanelGrain from './PanelGrain';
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
        <>
          <p role="status" className="sr-only">
            Loading practice&hellip;
          </p>
        </>
      )}

      {load.kind === 'none' && (
        <section
          className="panel panel-paper"
          data-testid="practice-empty"
          aria-labelledby="empty-h"
        >
          <PanelGrain />
          <h2 id="empty-h" className="text-display-md m-0">
            Practice is not ready yet
          </h2>
          <p className="mt-3 max-w-prose">
            There are no tracks to practise with yet. In the meantime, learn what each subgenre
            sounds like.
          </p>
          <p className="mt-6 mb-0 flex flex-wrap gap-3">
            <a href="/subgenres/" className="btn btn-primary">
              Browse subgenres
            </a>
            <a href="/daily/" className="btn btn-secondary">
              Play the daily game
            </a>
          </p>
        </section>
      )}

      {load.kind === 'error' && (
        <section className="panel panel-paper" data-testid="practice-error" aria-labelledby="err-h">
          <h2 id="err-h" className="text-display-md m-0">
            Could not load practice
          </h2>
          <p role="alert" className="mt-3">
            {load.message}
          </p>
          <p className="mt-6 mb-0">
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

      {/* One Session from first paint: while the catalogue loads it shows the setup card, inert,
          and keeps the same nodes once it arrives, so nothing moves (CLS) and the card painted
          first stays the largest paint (LCP, D53). */}
      {(load.kind === 'loading' || load.kind === 'ok') && (
        <Session
          tracks={load.kind === 'ok' ? load.tracks : NO_TRACKS}
          loading={load.kind === 'loading'}
          subgenres={subgenres}
          compare={compare}
        />
      )}
    </div>
  );
}

// ------------------------------------------------------------------------------------ session

/** The setup's Star for "all subgenres": every dimension at 5, like the daily intro's. */
const MYSTERY: Dna = { tempo: 5, groove: 5, percussion: 5, melody: 5, vocals: 5, energy: 5 };
const STICKER = {
  width: '2.4rem',
  height: '2.4rem',
  fontSize: '1.2rem',
  top: '-6%',
  right: '-12%',
};

/** The deep link's pair, if it names two known subgenres. */
function pairFromUrl(known: readonly string[]): { a: string; b: string } | null {
  return parsePair(new URLSearchParams(location.search).get('pair'), known);
}

const NO_TRACKS: readonly PracticeTrack[] = [];

function Session({
  tracks,
  loading = false,
  subgenres,
  compare,
}: {
  tracks: readonly PracticeTrack[];
  /** The catalogue is still on its way: the setup card is shown, disabled. */
  loading?: boolean;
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
    if (loading || !wanted) return;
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
  }, [loading, subgenres, tracks, pairs]);

  const options: PracticePair[] = extraPair ? [extraPair, ...pairs] : pairs;
  const filterOf = (value: string): PracticeFilter => {
    const p = options.find((x) => x.id === value);
    return p ? { kind: 'pair', a: p.a, b: p.b } : { kind: 'all' };
  };

  const chosenFilter = filterOf(choice);
  const chosen = chosenFilter.kind === 'pair' ? chosenFilter : null;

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
    if (loading || s.phase !== 'setup') return;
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
  }, [loading, s.phase, s.number]);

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
      picked: s.last.picked,
      days_since_first_play: firstPlayBucket(
        daysSinceFirstPlay(progress().state.get(), localDate()),
      ),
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
        <SetupCard
          star={
            chosen ? (
              <SoundDna
                dna={info(chosen.a).dna}
                bpm={info(chosen.a).bpm ?? 120}
                label={info(chosen.a).name}
                other={{ dna: info(chosen.b).dna, label: info(chosen.b).name }}
              />
            ) : undefined
          }
          choice={choice}
          onChoice={setChoice}
          pairs={options.map((p) => (
            <option key={p.id} value={p.id}>
              {info(p.a).name} vs {info(p.b).name}
            </option>
          ))}
          note={
            linkNote ? (
              <p role="status" className="m-0 text-sm" data-testid="pair-note">
                {linkNote}
              </p>
            ) : null
          }
          empty={s.empty}
          startRef={startRef}
          onStart={loading ? undefined : onStart}
        />
      )}

      {(s.phase === 'round' || s.phase === 'reveal') && round && (
        <>
          <div className="game-count" data-testid="progress">
            <div className="flex min-w-0 items-baseline gap-3">
              <p className="game-count__n" aria-hidden="true">
                {String(s.number).padStart(2, '0')}
              </p>
              <p className="m-0 min-w-0 font-semibold text-text-muted">
                <span className="sr-only">Round {s.number}</span>
                {pairLabel ? (
                  <span>
                    <span className="sr-only"> &middot; </span>
                    {pairLabel}
                  </span>
                ) : (
                  <span aria-hidden="true">All styles</span>
                )}
              </p>
            </div>
            <p className="game-score-pill" data-testid="running-score">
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
              flag={{ trackId: round.trackId, source: 'practice', date: localDate(), subgenres }}
              actions={
                <button
                  type="button"
                  className="btn btn-secondary max-sm:order-4 max-sm:basis-full"
                  data-testid="change-filter"
                  onClick={onChangeFilter}
                >
                  Finish practising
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
    </div>
  );
}

// ---------------------------------------------------------------------------------- setup card

interface SetupCardProps {
  /** The chosen pair's overprint; the mystery Star when absent. */
  star?: ReactNode;
  choice?: string;
  onChoice?: (value: string) => void;
  /** `<option>`s for the often-confused pairs. */
  pairs?: ReactNode[];
  note?: ReactNode;
  empty?: boolean;
  startRef?: RefObject<HTMLButtonElement | null>;
  /** Absent while the catalogue loads: the card is then a disabled stand-in. */
  onStart?: () => void;
}

function SetupCard({
  star,
  choice = 'all',
  onChoice,
  pairs = [],
  note,
  empty = false,
  startRef,
  onStart,
}: SetupCardProps) {
  const loading = !onStart;
  return (
    <section
      className="panel panel-paper"
      aria-labelledby="setup-h"
      aria-busy={loading || undefined}
      data-testid={loading ? 'practice-setup-loading' : 'practice-setup'}
    >
      <PanelGrain />
      <div className="flex items-center gap-5 md:gap-8">
        <div className="relative w-24 shrink-0 md:w-36" data-testid="setup-star">
          {star ?? (
            <>
              <SoundDna dna={MYSTERY} bpm={122} label="Any style" />
              <span className="sticker" aria-hidden="true" style={STICKER}>
                ?
              </span>
            </>
          )}
        </div>
        <div>
          <p className="eyebrow">Practice</p>
          <h2 id="setup-h" className="text-display-md mt-1">
            Choose what to practise
          </h2>
        </div>
      </div>
      <p className="mt-5 max-w-[48ch] text-lg">
        Unlimited rounds. Each answer trains your ear profile; your daily streak stays as it is.
      </p>

      <div className="mt-5 flex flex-col gap-2">
        <label htmlFor="practice-filter" className="eyebrow">
          Subgenres
        </label>
        <select
          id="practice-filter"
          data-testid="practice-filter"
          value={choice}
          disabled={loading}
          onChange={(e) => onChoice?.(e.target.value)}
          className="game-select"
        >
          <option value="all">All subgenres</option>
          {pairs.length > 0 && <optgroup label="Often-confused pairs">{pairs}</optgroup>}
        </select>
        {note}
      </div>

      {empty ? (
        <p role="alert" className="mt-4 mb-0 font-semibold text-danger" data-testid="no-pool">
          There are no tracks for that choice yet. Pick another.
        </p>
      ) : null}

      <p className="mt-6 mb-0 flex flex-wrap items-center gap-3">
        <button
          type="button"
          ref={startRef}
          className="btn btn-primary"
          data-testid="practice-start"
          disabled={loading}
          onClick={onStart}
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5v14l11-7z" />
          </svg>
          Start
        </button>
        <a href="/me/" className="btn btn-secondary">
          My progress
        </a>
      </p>
    </section>
  );
}
