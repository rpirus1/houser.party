/**
 * The result screen after round 5 (W2-06): score, the emoji row (with a text equivalent), what
 * each round was, Share and Save story actions, and a countdown to tomorrow's game.
 *
 * Share text and day number come from the pure `src/core/share.ts`; the browser side (Web Share,
 * clipboard, download, `share_tap`) is `src/lib/share.ts`. The streak and the "progress is not
 * saved" note come from the guest's progress (W2-07); the share text itself holds neither.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DailyGame as Game } from '../../core/game';
import {
  dayNumber,
  formatCountdown,
  markerRow,
  markersLabel,
  msUntilNextLocalDay,
  shareMessage,
} from '../../core/share';
import { pairId } from '../../core/practice';
import type { Streak } from '../../core/progress';
import { localDate } from '../../lib/game/date';
import { hintsUsed, score as scoreOf, type RoundResult } from '../../lib/game/session';
import {
  browserDeps,
  loadStoryFile,
  shareResult,
  shareStory,
  type ShareOutcome,
} from '../../lib/share';
import SoundDna from '../dna/SoundDna';
import { Icon } from './Icon';
import { pairKey, type SubgenreInfo } from './info';

interface Props {
  game: Game;
  results: readonly RoundResult[];
  info: (slug: string) => SubgenreInfo;
  /** `"a|b"` (slugs sorted) → `/compare/…`, as in the reveal. */
  compare: Readonly<Record<string, string>>;
  siteUrl: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  /** Streak including this game. */
  streak: Streak;
  /** Progress is being saved on this device; `false` shows a note. */
  persistent: boolean;
}

/** One Wrapped-style line per score (D44: cheeky, short, numbers). */
export function scoreLine(score: number, total: number): string {
  if (score >= total) return 'A clean sweep. Were you the DJ?';
  if (score === total - 1) return 'Your ears have been out dancing.';
  if (score >= Math.ceil(total / 2)) return 'Solid night out.';
  if (score > 0) return 'Warm-up set. The peak is coming.';
  return 'Bold choices. Tomorrow is yours.';
}

/** Status line for each outcome. Empty for a dismissed share sheet (nothing happened). */
function statusText(o: ShareOutcome): string {
  switch (o.status) {
    case 'shared':
      return 'Shared.';
    case 'copied':
      return 'Copied to clipboard.';
    case 'saved':
      return 'Story image saved.';
    case 'cancelled':
      return '';
    case 'failed':
      return o.method === 'story'
        ? 'Could not prepare the story image.'
        : 'Could not copy. Select the text above and copy it yourself.';
  }
}

export default function Result({
  game,
  results,
  info,
  compare,
  siteUrl,
  headingRef,
  streak,
  persistent,
}: Props) {
  const total = game.rounds.length;
  const score = scoreOf(results);
  const message = useMemo(
    () => shareMessage({ day: dayNumber(game.date), rounds: results, siteUrl }),
    [game.date, results, siteUrl],
  );

  // The story PNG is fetched once the screen shows, so the tap can call navigator.share right away
  // (Safari needs the call inside the user gesture).
  const storyName = `houser-daily-${score}.png`;
  const story = useRef<Promise<File | null> | null>(null);
  useEffect(() => {
    story.current = loadStoryFile(`/og/daily-score-${score}-story.png`, storyName);
  }, [score, storyName]);

  const [status, setStatus] = useState('');
  const busy = useRef(false);
  const run = async (action: () => Promise<ShareOutcome>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const outcome = await action();
      setStatus(statusText(outcome));
    } finally {
      busy.current = false;
    }
  };
  const onShare = () => void run(() => shareResult(message, browserDeps()));
  const onStory = () =>
    void run(async () => {
      const file = await story.current;
      return file
        ? shareStory(file, score, browserDeps())
        : ({ status: 'failed', method: 'story' } as const);
    });

  const line = scoreLine(score, total);
  // A style from today's game fills the corner of the score card (the day picks which).
  const cornerSlug = game.rounds[dayNumber(game.date) % Math.max(1, total)]?.answer;
  const corner = cornerSlug ? info(cornerSlug) : null;

  return (
    <section className="flex flex-col gap-6" aria-labelledby="score-h" data-testid="score">
      {/* 1. The number. */}
      <div className="panel panel-pink relative overflow-hidden">
        {corner ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-[12%] -right-[14%] w-[58%] max-w-[22rem]"
          >
            <SoundDna dna={corner.dna} bpm={corner.bpm ?? 120} label={corner.name} tone="green" />
          </div>
        ) : null}
        <p className="eyebrow relative">Houser Daily #{dayNumber(game.date)}</p>
        <h2 id="score-h" ref={headingRef} tabIndex={-1} className="relative mt-3 outline-none">
          <span className="sr-only">
            You scored {score} out of {total}.{' '}
          </span>
          <span className="game-score" aria-hidden="true">
            <span data-testid="score-value">{score}</span>
            <span className="game-score__of">/{total}</span>
          </span>
          <span className="text-display-md mt-4 block">{line}</span>
        </h2>
        <div className="relative mt-6 grid max-w-md grid-cols-2 gap-4">
          <div>
            <p className="eyebrow" aria-hidden="true">
              Streak
            </p>
            <p className="text-display-sm m-0" data-testid="streak">
              {streak.current > 0 ? (
                <>
                  <span className="sr-only">Streak: </span>
                  {streak.current} {streak.current === 1 ? 'day' : 'days'}
                  <span className="sr-only"> in a row</span>
                </>
              ) : (
                'No streak yet'
              )}
              {streak.best > streak.current ? (
                <span className="block text-sm font-normal opacity-75">(best {streak.best})</span>
              ) : null}
            </p>
          </div>
          <div>
            <p className="eyebrow" aria-hidden="true">
              Hints
            </p>
            <p className="text-display-sm m-0" data-testid="score-hints">
              <span className="sr-only">Hints used in </span>
              {hintsUsed(results)} of {total}
              <span className="sr-only"> rounds</span>
            </p>
          </div>
        </div>
        {!persistent ? (
          <p className="relative mt-4 mb-0 text-sm" role="note" data-testid="not-saved">
            Your progress won&rsquo;t be saved: this browser blocks storage on the device, so the
            streak starts again next visit.
          </p>
        ) : null}
      </div>

      {/* 2. Track by track. */}
      <div className="panel panel-paper">
        <h3 className="text-display-sm m-0">Track by track</h3>
        <ol className="mt-4 flex list-none flex-col gap-3 p-0">
          {results.map((r, i) => {
            const g = game.rounds[i];
            if (!g) return null;
            const answer = info(g.answer);
            const pick = info(r.picked);
            const compareHref = r.correct ? undefined : compare[pairKey(r.picked, g.answer)];
            return (
              <li
                key={i}
                data-testid={`result-${i + 1}`}
                className="grid grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-4 gap-y-1"
              >
                <div className={r.correct ? undefined : 'row-span-2'}>
                  <SoundDna
                    dna={answer.dna}
                    bpm={answer.bpm ?? 120}
                    label={answer.name}
                    motion="none"
                    tone={i % 2 ? 'green' : 'pink'}
                    className="w-12"
                  />
                </div>
                <p className="m-0 flex flex-wrap items-center gap-x-2 font-semibold">
                  <span className="game-verdict">
                    <Icon kind={r.correct ? 'check' : 'cross'} size={14} />
                    {r.correct ? 'Correct' : 'Wrong'}
                  </span>
                  <span>{answer.name}</span>
                  {r.correct ? null : (
                    <span className="font-normal opacity-75">you said {pick.name}</span>
                  )}
                </p>
                {r.correct ? null : (
                  <p className="m-0 flex flex-wrap gap-x-4 text-sm">
                    <a href={`/subgenres/${answer.slug}`} target="_blank" rel="noopener">
                      More on {answer.name}
                      <span className="sr-only"> (opens in a new tab)</span>
                    </a>
                    {compareHref ? (
                      <a href={compareHref} target="_blank" rel="noopener">
                        Hear {answer.name} vs {pick.name}
                        <span className="sr-only"> (opens in a new tab)</span>
                      </a>
                    ) : null}
                    <a
                      href={`/practice?pair=${pairId(r.picked, g.answer)}`}
                      data-testid={`practice-pair-${i + 1}`}
                    >
                      Practice the two
                    </a>
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      {/* 3. Share. */}
      <div className="panel panel-green" data-testid="share-panel">
        <h3 className="text-display-md m-0">Brag a little.</h3>
        <p className="mt-3 mb-0">No answers or track names in it, so nobody gets spoiled.</p>
        <p className="mt-4 mb-0 text-4xl leading-none" data-testid="emoji-row">
          <span aria-hidden="true">{markerRow(results)}</span>
          <span className="sr-only">{markersLabel(results)}</span>
        </p>
        <pre
          className="mt-4 overflow-x-auto rounded-lg bg-[color-mix(in_srgb,currentColor_8%,transparent)] p-4 font-sans text-sm whitespace-pre-wrap"
          data-testid="share-preview"
        >
          {message.full}
        </pre>
        <p className="mt-5 mb-0 flex flex-wrap gap-3">
          <button type="button" className="btn btn-primary" data-testid="share" onClick={onShare}>
            Share result
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            data-testid="share-story"
            onClick={onStory}
          >
            Save story image
          </button>
        </p>
        <p
          role="status"
          aria-live="polite"
          className="mt-3 mb-0 min-h-6 font-semibold"
          data-testid="share-status"
        >
          {status}
        </p>
      </div>

      {/* 4. Tomorrow. */}
      <div className="px-2">
        <Countdown date={game.date} />
        <p className="mt-5 mb-0 flex flex-wrap items-center gap-x-5 gap-y-3">
          <a href="/practice" className="btn btn-secondary">
            Keep practising
          </a>
          <a href="/me">My progress</a>
        </p>
      </div>
    </section>
  );
}

// -------------------------------------------------------------------------------- countdown

/**
 * "Come back tomorrow" with the time left until the device's next midnight. The timer runs only
 * while the line is on screen and the tab is visible: off-screen it is cleared, so the page
 * holds no wake-ups. One tick a minute, because the text is in minutes.
 */
function Countdown({ date }: { date: string }) {
  const ref = useRef<HTMLParagraphElement>(null);
  const [text, setText] = useState('');
  const [newDay, setNewDay] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let onScreen = false;

    const tick = () => {
      const now = new Date();
      // In dev `?date=` plays another day; only a real day change counts as "new game ready".
      setNewDay(!import.meta.env.DEV && localDate(now) !== date);
      setText(formatCountdown(msUntilNextLocalDay(now)));
    };
    const sync = () => {
      const run = onScreen && document.visibilityState === 'visible';
      if (run && timer === undefined) {
        tick();
        timer = setInterval(tick, 60_000);
      } else if (!run && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    };

    tick();
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry?.isIntersecting ?? false;
      sync();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange', sync);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', sync);
      if (timer !== undefined) clearInterval(timer);
    };
  }, [date]);

  return (
    <p ref={ref} className="m-0 text-lg" data-testid="countdown-line">
      {newDay ? (
        <>
          A new game is ready. <a href="/daily">Play it</a>
        </>
      ) : (
        <>
          Same time tomorrow? The next five drop in <strong data-testid="countdown">{text}</strong>.
        </>
      )}
    </p>
  );
}
