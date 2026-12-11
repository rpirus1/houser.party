/**
 * The reveal after an answer: a verdict, one cheeky line, the track, the Star (the answer alone
 * when right; the answer over your pick when wrong, with its key), a "♥ I like this" toggle (a
 * taste signal for the track's subgenre, D14: likes feed taste, accuracy feeds the ear profile,
 * never mixed), links and the next button. Shared by the daily game and practice.
 * Green panel when right, paper when wrong; the verdict is also a word and an icon, never colour
 * alone.
 */
import type { ReactNode, RefObject } from 'react';
import SoundDna, { DnaKey } from '../dna/SoundDna';
import Attribution from './Attribution';
import FlagControl, { type FlagProps } from './FlagDialog';
import { Icon } from './Icon';
import { pairKey, type SubgenreInfo } from './info';

export interface RevealRound {
  readonly answer: string;
  readonly title?: string;
  readonly artist?: string;
}

interface Props {
  round: RevealRound;
  picked: string;
  correct: boolean;
  hintUsed: boolean;
  info: (slug: string) => SubgenreInfo;
  /** `"a|b"` (slugs sorted) → `/compare/…`. */
  compare: Readonly<Record<string, string>>;
  headingRef: RefObject<HTMLHeadingElement | null>;
  liked: boolean;
  onToggleLike: () => void;
  nextLabel: string;
  onNext: () => void;
  /** Which round this is (0-based); picks the line, so two rounds in a row don't say the same. */
  index?: number;
  /** "Wrong subgenre?" next to the track line (G-01); absent: no flag button. */
  flag?: FlagProps;
  /** More buttons beside "next" (practice: change filter). */
  actions?: ReactNode;
  /** Extra content above the buttons (practice: the running score). */
  children?: ReactNode;
}

const RIGHT = ['Nailed it.', 'Your ears know.', 'Spot on.', 'That’s the one.', 'Easy for you.'];
const RIGHT_HINT = ['Got it, with a little help.', 'The hint helped. Still counts.'];
const WRONG = ['Close, but no.', 'Sneaky one.', 'Not this time.', 'Easy to mix up.'];

/** The reveal's one line, by outcome and round. */
export function revealLine(correct: boolean, hintUsed: boolean, index: number): string {
  const lines = correct ? (hintUsed ? RIGHT_HINT : RIGHT) : WRONG;
  return lines[index % lines.length] ?? lines[0] ?? '';
}

function Heart({ filled }: { filled: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinejoin="round"
    >
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </svg>
  );
}

export default function Reveal({
  round,
  picked,
  correct,
  hintUsed,
  info,
  compare,
  headingRef,
  liked,
  onToggleLike,
  nextLabel,
  onNext,
  index = 0,
  flag,
  actions,
  children,
}: Props) {
  const answer = info(round.answer);
  const pick = info(picked);
  const compareHref = correct ? undefined : compare[pairKey(picked, round.answer)];
  const track = [round.title, round.artist].filter(Boolean).join(' · ');

  return (
    <section
      className={`panel reveal ${correct ? 'panel-green' : 'panel-paper'} grid items-start gap-x-10 gap-y-3 max-sm:gap-y-1.5 max-sm:[--panel-pad:0.9rem] md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]`}
      aria-labelledby="reveal-h"
      data-testid="reveal"
      data-correct={correct}
    >
      <div className="md:col-start-2 md:row-start-1">
        <h2
          id="reveal-h"
          ref={headingRef}
          tabIndex={-1}
          className="m-0 outline-none max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:gap-x-3 max-sm:gap-y-1"
        >
          <span className="game-verdict">
            <Icon kind={correct ? 'check' : 'cross'} size={16} />
            <span data-testid="verdict">{correct ? 'Correct' : 'Not quite'}</span>
          </span>
          <span className="text-display-md mt-3 block max-sm:mt-0 max-sm:text-[1.9rem]">
            {revealLine(correct, hintUsed, index)}
          </span>
        </h2>
        <p className="mt-4 text-lg max-sm:mt-2 max-sm:text-base" data-testid="verdict-detail">
          It was <strong>{answer.name}</strong>
          {correct ? (
            '.'
          ) : (
            <>
              .<span className="max-sm:sr-only"> You said {pick.name}.</span>
            </>
          )}
        </p>
        {track || flag ? (
          <p className="mt-1 text-sm" data-testid="reveal-track">
            {track ? (
              <span className="opacity-75">
                <span>{track}</span> · <Attribution link />
              </span>
            ) : null}
            {flag ? (
              <>
                {track ? <span className="opacity-75"> · </span> : null}
                <FlagControl {...flag} labelled={answer.slug} labelledName={answer.name} />
              </>
            ) : null}
          </p>
        ) : null}
      </div>

      <div
        className="md:col-start-1 md:row-span-2 md:row-start-1 md:self-center"
        data-testid="dna-overlay"
      >
        <SoundDna
          dna={answer.dna}
          bpm={answer.bpm ?? 120}
          label={answer.name}
          labels
          {...(correct ? {} : { other: { dna: pick.dna, label: pick.name } })}
          className="mx-auto w-full max-w-sm max-sm:max-w-[11rem]"
        />
        {correct ? null : (
          <DnaKey
            className="mt-3 justify-center max-sm:mt-1"
            a={{ name: `${answer.name} (answer)` }}
            b={{ name: `${pick.name} (you)` }}
          />
        )}
      </div>

      <div className="md:col-start-2 md:row-start-2">
        {children}

        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
          <button
            type="button"
            className="btn btn-primary max-sm:order-2 max-sm:px-3"
            data-testid="next"
            onClick={onNext}
          >
            {nextLabel}
          </button>
          <button
            type="button"
            data-testid="like"
            aria-pressed={liked}
            aria-keyshortcuts="L"
            onClick={onToggleLike}
            className="btn btn-secondary max-sm:order-1 max-sm:px-3"
          >
            <Heart filled={liked} />
            {liked ? 'Liked' : 'I like this'}
          </button>
          {actions}
        </div>

        <ul
          className="reveal__links mt-5 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-sm max-sm:mt-3"
          data-testid="reveal-links"
        >
          <li>
            <a href={`/subgenres/${answer.slug}`} target="_blank" rel="noopener">
              More on {answer.name}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
          {compareHref ? (
            <li>
              <a href={compareHref} target="_blank" rel="noopener">
                Hear {answer.name} vs {pick.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          ) : !correct ? (
            <li>
              <a href={`/subgenres/${pick.slug}`} target="_blank" rel="noopener">
                More on {pick.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </li>
          ) : null}
        </ul>
      </div>
    </section>
  );
}
