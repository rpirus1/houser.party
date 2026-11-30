/**
 * One round of listening and guessing: play button, optional hint, four options. Used by the daily
 * game and by practice, so both look and key the same. Focus is moved to the heading by the caller
 * (a focused button would keep Space for itself and stop the audio shortcut, D30).
 */
import type { RefObject } from 'react';
import PlayButton from '../PlayButton';
import type { SubgenreInfo } from './info';
import { btnGhost, panel } from './styles';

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
        {previewKey ? (
          <PlayButton
            trackId={previewKey}
            title={playerTitle}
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
            disabled={hintShown}
            onClick={onHint}
          >
            {hintShown ? 'Hint shown' : 'Hint'}
            <kbd aria-hidden="true" className="text-sm text-text-muted">
              H
            </kbd>
          </button>
        ) : null}
      </div>

      {hintShown && round.hint ? (
        <p className="mt-4 max-w-prose" data-testid="hint">
          <strong>Hint:</strong> {round.hint}
        </p>
      ) : null}

      <div role="group" aria-label="Choose the subgenre" className="mt-5 grid gap-3 sm:grid-cols-2">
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
  );
}
