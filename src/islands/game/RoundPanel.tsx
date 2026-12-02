/**
 * One round of listening and guessing: the play disc, an optional hint, four answers. Used by the
 * daily game and by practice, so both look and key the same. Focus is moved to the heading by the
 * caller (a focused button would keep Space for itself and stop the audio shortcut, D30).
 * Keys (`1`–`4`, `H`) still work; they are not printed on screen (D42).
 */
import type { RefObject } from 'react';
import PlayButton from '../PlayButton';
import Attribution from './Attribution';
import type { SubgenreInfo } from './info';

export interface RoundData {
  readonly options: readonly string[];
  readonly hint: string | null;
}

interface Props {
  round: RoundData;
  /** `/api/previews` key, or `null` when the track has no provider id. */
  previewKey: string | null;
  /** Title for the player and lock screen, e.g. "Round 2 of 5". It must not give the answer away. */
  playerTitle: string;
  hintShown: boolean;
  info: (slug: string) => SubgenreInfo;
  onPick: (slug: string) => void;
  onHint: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

export default function RoundPanel({
  round,
  previewKey,
  playerTitle,
  hintShown,
  info,
  onPick,
  onHint,
  headingRef,
}: Props) {
  return (
    <section className="panel panel-pink" aria-labelledby="round-h" data-testid="round">
      <h2
        id="round-h"
        ref={headingRef}
        tabIndex={-1}
        className="text-display-md m-0 text-center outline-none"
      >
        Which house is this?
      </h2>

      <div className="mt-6 flex flex-col items-center gap-4">
        {previewKey ? (
          <>
            <PlayButton
              trackId={previewKey}
              title={playerTitle}
              prefetchWhenVisible={false}
              bare
              className="game-disc"
            />
            <p className="m-0 -mt-1 text-xs opacity-75">
              <Attribution />
            </p>
          </>
        ) : (
          <p className="m-0 text-center" data-testid="no-preview">
            No preview for this one. Trust your gut.
          </p>
        )}
        {round.hint ? (
          hintShown ? (
            <p className="game-hint m-0 text-center" data-testid="hint">
              <strong>Hint:</strong> {round.hint}
            </p>
          ) : (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              aria-keyshortcuts="H"
              onClick={onHint}
            >
              Hint
            </button>
          )
        ) : null}
      </div>

      <div role="group" aria-label="Choose the subgenre" className="mt-6 grid grid-cols-2 gap-3">
        {round.options.map((slug, i) => (
          <button
            key={slug}
            type="button"
            data-testid={`option-${slug}`}
            aria-keyshortcuts={String(i + 1)}
            onClick={() => onPick(slug)}
            className="game-option"
          >
            <span aria-hidden="true" className="game-option__n">
              {i + 1}
            </span>
            <span>{info(slug).name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
