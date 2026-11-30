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
import { Icon } from './Icon';
import { pairKey } from './info';
import { btn, btnGhost, panel } from './styles';

interface Info {
  slug: string;
  name: string;
}

interface Props {
  game: Game;
  results: readonly RoundResult[];
  info: (slug: string) => Info;
  /** `"a|b"` (slugs sorted) → `/compare/…`, as in the reveal. */
  compare: Readonly<Record<string, string>>;
  siteUrl: string;
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  /** Streak including this game. */
  streak: Streak;
  /** Progress is being saved on this device; `false` shows a note. */
  persistent: boolean;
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

  return (
    <section className={panel} aria-labelledby="score-h" data-testid="score">
      <h2
        id="score-h"
        ref={headingRef}
        tabIndex={-1}
        className="m-0 text-3xl font-bold outline-none"
      >
        You scored <span data-testid="score-value">{score}</span> / {total}
      </h2>
      <p className="mt-3 mb-0 text-3xl leading-none" data-testid="emoji-row">
        <span aria-hidden="true">{markerRow(results)}</span>
        <span className="sr-only">{markersLabel(results)}</span>
      </p>
      <p className="mt-2 text-text-muted" data-testid="score-hints">
        Hints used in {hintsUsed(results)} of {total} rounds.
      </p>
      <p className="mt-2 mb-0 font-semibold" data-testid="streak">
        {streak.current > 0
          ? `Streak: ${streak.current} ${streak.current === 1 ? 'day' : 'days'} in a row`
          : 'No streak yet'}
        {streak.best > streak.current ? (
          <span className="font-normal text-text-muted"> (best {streak.best})</span>
        ) : null}
      </p>
      {!persistent ? (
        <p className="mt-2 mb-0 text-text-muted" role="note" data-testid="not-saved">
          Your progress won&rsquo;t be saved: this browser blocks storage on the device, so the
          streak starts again next visit.
        </p>
      ) : null}

      <ol className="mt-5 flex list-none flex-col gap-2 p-0">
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
              <span>{r.correct ? answer.name : `${answer.name} (you picked ${pick.name})`}</span>
              <span className="text-text-muted">{r.hintUsed ? 'Hint used' : 'No hint'}</span>
              <span className="flex w-full flex-wrap gap-x-4 gap-y-1 text-sm">
                <a href={`/subgenres/${answer.slug}`} target="_blank" rel="noopener">
                  Learn about {answer.name}
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
                {compareHref ? (
                  <a href={compareHref} target="_blank" rel="noopener">
                    Compare {pick.name} and {answer.name}
                    <span className="sr-only"> (opens in a new tab)</span>
                  </a>
                ) : null}
                {r.correct ? null : (
                  <a
                    href={`/practice?pair=${pairId(r.picked, g.answer)}`}
                    data-testid={`practice-pair-${i + 1}`}
                  >
                    Practice {pick.name} vs {answer.name}
                  </a>
                )}
              </span>
            </li>
          );
        })}
      </ol>

      <div className="mt-8 border-t border-border pt-6" data-testid="share-panel">
        <h3 className="m-0 text-xl font-semibold">Share your result</h3>
        <p className="mt-2 text-sm text-text-muted">
          No answers or track names are in it, so nobody gets spoiled.
        </p>
        <pre
          className="mt-3 overflow-x-auto rounded-md bg-surface-overlay p-4 font-sans text-base whitespace-pre-wrap"
          data-testid="share-preview"
        >
          {message.full}
        </pre>
        <p className="mt-4 flex flex-wrap gap-3">
          <button type="button" className={btn} data-testid="share" onClick={onShare}>
            Share result
          </button>
          <button type="button" className={btnGhost} data-testid="share-story" onClick={onStory}>
            Save story image
          </button>
        </p>
        <p
          role="status"
          aria-live="polite"
          className="mt-3 mb-0 min-h-6 font-semibold text-success"
          data-testid="share-status"
        >
          {status}
        </p>
      </div>

      <Countdown date={game.date} />

      <p className="mt-6 flex flex-wrap gap-3">
        <a href="/practice" className={btn}>
          Practice more
        </a>
        <a href="/me" className={btnGhost}>
          My progress
        </a>
        <a href="/subgenres" className={btnGhost}>
          Learn the subgenres
        </a>
      </p>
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
    <p ref={ref} className="mt-6 mb-0" data-testid="countdown-line">
      {newDay ? (
        <>
          A new game is ready. <a href="/daily">Play it</a>
        </>
      ) : (
        <>
          Come back tomorrow for a new game. Next one in{' '}
          <strong data-testid="countdown">{text}</strong>.
        </>
      )}
    </p>
  );
}
