/**
 * The reveal after an answer: verdict, track, DNA overlay, links, a "♥ I like this" toggle (a taste
 * signal for the track's subgenre, D14: likes feed taste, accuracy feeds the ear profile, never
 * mixed) and the next button. Shared by the daily game and practice.
 */
import type { ReactNode, RefObject } from 'react';
import DnaOverlay from './DnaOverlay';
import { Icon } from './Icon';
import { pairKey, type SubgenreInfo } from './info';
import { btn, btnGhost, panel } from './styles';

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
  /** More buttons beside "next" (practice: change filter). */
  actions?: ReactNode;
  /** Extra content above the buttons (practice: the running score). */
  children?: ReactNode;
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
  actions,
  children,
}: Props) {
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

      <p className="mt-4 mb-0">
        <button
          type="button"
          data-testid="like"
          aria-pressed={liked}
          aria-keyshortcuts="L"
          onClick={onToggleLike}
          className={`${liked ? btn : btnGhost}`}
        >
          <span aria-hidden="true">{liked ? '♥' : '♡'}</span>
          {liked ? 'Liked' : 'I like this'}
          <kbd aria-hidden="true" className="text-sm opacity-80">
            L
          </kbd>
        </button>
      </p>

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

      {children}

      <p className="mt-6 flex flex-wrap gap-3">
        <button type="button" className={btn} data-testid="next" onClick={onNext}>
          {nextLabel}
          <kbd aria-hidden="true" className="text-sm opacity-80">
            Enter
          </kbd>
        </button>
        {actions}
      </p>
    </section>
  );
}
