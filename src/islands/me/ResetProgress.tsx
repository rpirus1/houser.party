/** "Reset my progress" with an inline confirm (no `window.confirm`: it is blocked in some embeds). */
import { useEffect, useRef, useState } from 'react';
import { btn, btnGhost } from '../game/styles';

interface Props {
  onReset: () => void;
}

export default function ResetProgress({ onReset }: Props) {
  const [asking, setAsking] = useState(false);
  const yesRef = useRef<HTMLButtonElement>(null);
  // Move focus into the confirm, so a keyboard user lands on the choice.
  useEffect(() => {
    if (asking) yesRef.current?.focus();
  }, [asking]);

  if (!asking) {
    return (
      <button
        type="button"
        className={btnGhost}
        data-testid="reset"
        onClick={() => setAsking(true)}
      >
        Reset my progress
      </button>
    );
  }

  return (
    <div role="alertdialog" aria-labelledby="reset-q" data-testid="reset-confirm">
      <p id="reset-q" className="mt-0 max-w-prose font-semibold">
        Delete your streak, ear profile, taste and likes from this device? This cannot be undone.
      </p>
      <p className="mb-0 flex flex-wrap gap-3">
        <button
          type="button"
          ref={yesRef}
          className={btn}
          data-testid="reset-yes"
          onClick={onReset}
        >
          Yes, delete it
        </button>
        <button
          type="button"
          className={btnGhost}
          data-testid="reset-no"
          onClick={() => setAsking(false)}
        >
          Keep my progress
        </button>
      </p>
    </div>
  );
}
