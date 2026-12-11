/**
 * The five round markers next to "0X / 05" (G-01, D65): the brag card's stickers, small. A played
 * round shows its kind (correct, correct with a hint, wrong) with the very shapes the result
 * screen and the share card draw; during a reveal the current round already shows its kind. The
 * round being played is an outlined circle with a soft pulse (still under reduced motion); rounds
 * not played yet are a faint outline. Decorative: the text equivalent is the sr-only line.
 */
import { STICKER_VIEWBOX, stickerShapes } from '../../components/stickers';
import { markersLabel, roundKind, type RoundKind } from '../../core/share';
import type { RoundResult } from '../../lib/game/session';

/** Same inks as the result screen's stickers (`Result.tsx`). */
const INKS = {
  ink: 'var(--color-ink)',
  fill: 'var(--color-pink)',
  paper: 'var(--color-paper)',
};

export type DotState = RoundKind | 'now' | 'todo';

/** One state per round: its kind once answered, else `now` for the current round, else `todo`. */
export function dotStates(
  total: number,
  index: number,
  results: readonly RoundResult[],
): DotState[] {
  return Array.from({ length: total }, (_, i): DotState => {
    const r = results[i];
    if (r) return roundKind(r);
    return i === index ? 'now' : 'todo';
  });
}

export default function RoundDots({
  total,
  index,
  results,
}: {
  total: number;
  index: number;
  results: readonly RoundResult[];
}) {
  const states = dotStates(total, index, results);
  return (
    <>
      <div aria-hidden="true" className="game-dots" data-testid="round-dots">
        {states.map((state, i) => (
          <svg key={i} viewBox={STICKER_VIEWBOX} className="game-dot" data-state={state}>
            {state === 'now' || state === 'todo' ? (
              <circle cx="44" cy="44" r="40" fill="none" stroke="currentColor" strokeWidth="7" />
            ) : (
              <g dangerouslySetInnerHTML={{ __html: stickerShapes(state, INKS) }} />
            )}
          </svg>
        ))}
      </div>
      {results.length > 0 && <p className="sr-only">{markersLabel(results)}</p>}
    </>
  );
}
