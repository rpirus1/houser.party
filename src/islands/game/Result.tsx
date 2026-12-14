/**
 * The result screen after round 5 (W2-06, D56): the score, what each round was, "Brag a little"
 * (a sticker per round with a text equivalent, the share card, the message, Share and Save image),
 * and a countdown to tomorrow's game.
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
  markersLabel,
  msUntilNextLocalDay,
  roundKind,
  shareMessage,
} from '../../core/share';
import { STICKER_VIEWBOX, stickerShapes } from '../../components/stickers';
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
import { composeStory, storyBasePath } from '../../lib/story-card';
import SoundDna from '../dna/SoundDna';
import InfoLinks, { type InfoLink } from './InfoLinks';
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

/** Sticker inks on the green panel: pink wins, paper losses, ink lines (as the share card). */
const STICKER_INKS = {
  ink: 'var(--color-ink)',
  fill: 'var(--color-pink)',
  paper: 'var(--color-paper)',
};

/** Screen-reader text of a round's sticker. */
const KIND_TEXT = { correct: 'Correct', hint: 'Correct, with a hint', wrong: 'Wrong' } as const;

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
      return 'Image saved.';
    case 'cancelled':
      return '';
    case 'failed':
      return o.method === 'story'
        ? 'Could not prepare the image.'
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

  // The story PNG is made once the screen shows (the score's background with this game's stickers
  // drawn in, D56), so the tap can call navigator.share right away (Safari needs the call inside
  // the user gesture). If drawing fails, the plain background is shared instead.
  const storyName = `houser-daily-${score}.png`;
  const kinds = useMemo(() => results.map(roundKind), [results]);
  const story = useRef<Promise<File | null> | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    let live = true;
    const made = composeStory(score, kinds, storyName).then(
      (file) => file ?? loadStoryFile(storyBasePath(score), storyName),
    );
    story.current = made;
    void made.then((file) => {
      if (!live || !file) return;
      url = URL.createObjectURL(file);
      setPreview(url);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [score, kinds, storyName]);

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
  // Share attaches the card image when the browser can share files (D56).
  const onShare = () =>
    void run(async () => shareResult(message, browserDeps(), await story.current));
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
            const kind = roundKind(r);
            const links: InfoLink[] = r.correct
              ? []
              : [
                  { href: `/subgenres/${answer.slug}/`, label: `More on ${answer.name}` },
                  ...(compareHref
                    ? [{ href: compareHref, label: `Hear ${answer.name} vs ${pick.name}` }]
                    : []),
                  {
                    href: `/practice/?pair=${pairId(r.picked, g.answer)}`,
                    label: 'Practice the two',
                    newTab: false,
                    testId: `practice-pair-${i + 1}`,
                  },
                ];
            return (
              <li key={i} data-testid={`result-${i + 1}`} className="flex items-center gap-3">
                <div className="w-12 shrink-0">
                  <SoundDna
                    dna={answer.dna}
                    bpm={answer.bpm ?? 120}
                    label={answer.name}
                    motion="none"
                    tone={i % 2 ? 'green' : 'pink'}
                    className="w-12"
                  />
                </div>
                {/* Columns: DNA and subgenre on the left; the "i" (when there are links) and the
                    result sticker on the right. */}
                <span className="sr-only">{KIND_TEXT[kind]}. </span>
                <span className="result-chip" title={answer.name}>
                  {answer.name}
                </span>
                <p className="m-0 min-w-0 flex-1 truncate text-sm opacity-75 max-sm:sr-only">
                  {r.correct ? `Round ${i + 1}` : `You said ${pick.name}`}
                </p>
                <span className="ml-auto flex shrink-0 items-center gap-3">
                  <InfoLinks
                    title="Dig deeper"
                    label={`More about ${answer.name}`}
                    testId={`result-info-${i + 1}`}
                    links={links}
                  />
                  <svg
                    viewBox={STICKER_VIEWBOX}
                    aria-hidden="true"
                    data-kind={kind}
                    className="result-sticker"
                    dangerouslySetInnerHTML={{ __html: stickerShapes(kind, STICKER_INKS) }}
                  />
                </span>
              </li>
            );
          })}
        </ol>
      </div>

      {/* 3. Share. */}
      <div className="panel panel-green brag" data-testid="share-panel">
        {/* The exact image Share sends; the box holds its room until it is drawn. */}
        <div className="brag__card" aria-hidden="true" data-testid="story-preview">
          {preview ? <img src={preview} alt="" width={1080} height={1920} /> : null}
        </div>
        <div className="brag__body">
          <h3 className="text-display-md m-0">Brag a little.</h3>
          <p className="mt-3 mb-0">No answers or track names in it, so nobody gets spoiled.</p>
          <div className="brag__rounds" data-testid="round-stickers">
            {results.map((r, i) => (
              <svg
                key={i}
                viewBox={STICKER_VIEWBOX}
                aria-hidden="true"
                data-kind={roundKind(r)}
                dangerouslySetInnerHTML={{ __html: stickerShapes(roundKind(r), STICKER_INKS) }}
              />
            ))}
            <span className="sr-only">{markersLabel(results)}</span>
          </div>
          <p className="brag__message" data-testid="share-preview">
            {message.full}
          </p>
          <p className="mt-5 mb-0 flex flex-wrap gap-3">
            <button type="button" className="btn btn-primary" data-testid="share" onClick={onShare}>
              Share
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              data-testid="share-story"
              onClick={onStory}
            >
              Save image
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
      </div>

      {/* 4. Tomorrow. */}
      <div className="px-2">
        <Countdown date={game.date} />
        <p className="mt-5 mb-0 flex flex-wrap items-center gap-x-5 gap-y-3">
          <a href="/practice/" className="btn btn-secondary">
            Keep practising
          </a>
          <a href="/me/">My progress</a>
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
          A new game is ready. <a href="/daily/">Play it</a>
        </>
      ) : (
        <>
          Same time tomorrow? The next five drop in <strong data-testid="countdown">{text}</strong>.
        </>
      )}
    </p>
  );
}
