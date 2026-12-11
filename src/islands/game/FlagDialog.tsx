/**
 * "Wrong subgenre?" on the reveal (G-01, D65): a small quiet button beside the track line, and a
 * native `<dialog>` where the player picks what they would call the track. One tap on a chip
 * sends the flag and closes it; the close button, Esc and a tap on the backdrop send nothing.
 * The button then reads "Flagged, thanks" (only after the server answered 204), or "Couldn't
 * send, try again". The device remembers flagged track ids, so a track is flagged once from here.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { NOT_SURE, type FlagSource } from '../../core/flag';
import { track } from '../../lib/analytics';
import { loadFlagged, postFlag, rememberFlagged, FLAGGED_KEY } from '../../lib/game/flagged';
import { localStorageAdapter } from '../../lib/progress/storage';
import type { SubgenreInfo } from './info';

export interface FlagProps {
  trackId: string;
  source: FlagSource;
  /** `YYYY-MM-DD`: the game's date, or today for practice. */
  date: string;
  /** Every published subgenre (the labelled one is left out of the choices). */
  subgenres: readonly SubgenreInfo[];
}

type Status = 'idle' | 'sending' | 'done' | 'failed';

const storage = () => localStorageAdapter(undefined, FLAGGED_KEY);

function FlagIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="14"
      height="14"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 21V4M5 4h11l-2 4 2 4H5" />
    </svg>
  );
}

export default function FlagControl({
  labelled,
  labelledName,
  trackId,
  source,
  date,
  subgenres,
}: FlagProps & { labelled: string; labelledName: string }) {
  const [status, setStatus] = useState<Status>(() =>
    loadFlagged(storage()).includes(trackId) ? 'done' : 'idle',
  );
  const [open, setOpen] = useState(false);

  const send = async (suggested: string) => {
    setOpen(false);
    setStatus('sending');
    const ok = await postFlag({ track: trackId, labelled, suggested, source, date });
    if (ok) {
      rememberFlagged(storage(), trackId);
      track('track_flag', { labelled, suggested, source });
    }
    setStatus(ok ? 'done' : 'failed');
  };

  const label =
    status === 'done'
      ? 'Flagged, thanks'
      : status === 'sending'
        ? 'Sending…'
        : status === 'failed'
          ? 'Couldn’t send, try again'
          : 'Wrong subgenre?';
  const inert = status === 'done' || status === 'sending';

  return (
    <>
      <button
        type="button"
        className="flag-btn"
        data-testid="flag"
        data-status={status}
        aria-disabled={inert || undefined}
        aria-haspopup="dialog"
        onClick={() => {
          if (!inert) setOpen(true);
        }}
      >
        <FlagIcon />
        {label}
      </button>
      <span role="status" className="sr-only">
        {status === 'done' ? 'Flagged, thanks.' : status === 'failed' ? label : ''}
      </span>
      {open && (
        <FlagDialog
          labelled={labelled}
          labelledName={labelledName}
          subgenres={subgenres}
          onPick={(slug) => void send(slug)}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function FlagDialog({
  labelled,
  labelledName,
  subgenres,
  onPick,
  onClose,
}: {
  labelled: string;
  labelledName: string;
  subgenres: readonly SubgenreInfo[];
  onPick: (slug: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const subId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    // The dialog would focus its first focusable element (the close button): start on the chips.
    first.current?.focus();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  const choices = subgenres.filter((s) => s.slug !== labelled);

  return (
    // A tap on the backdrop is a mouse nicety only: the keyboard has Esc and the close button.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className="flag-dialog"
      aria-labelledby={titleId}
      aria-describedby={subId}
      data-testid="flag-dialog"
      onClose={onClose}
      onClick={(e) => {
        // A tap on the backdrop lands on the dialog element itself, not on its content.
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="flag-dialog__body">
        <button
          type="button"
          className="flag-dialog__close"
          aria-label="Close without flagging"
          onClick={() => ref.current?.close()}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
          >
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
        <h2 id={titleId} className="text-display-sm m-0">
          What would you call it?
        </h2>
        <p id={subId} className="mt-2 mb-0">
          It&rsquo;s labelled {labelledName}. Your pick helps fix the label.
        </p>
        <ul className="flag-dialog__chips" data-testid="flag-choices">
          {choices.map((s, i) => (
            <li key={s.slug}>
              <button
                type="button"
                ref={i === 0 ? first : undefined}
                className="flag-chip"
                data-slug={s.slug}
                onClick={() => onPick(s.slug)}
              >
                {s.name}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              className="flag-chip flag-chip--other"
              data-slug={NOT_SURE}
              onClick={() => onPick(NOT_SURE)}
            >
              Not sure, just not {labelledName}
            </button>
          </li>
        </ul>
      </div>
    </dialog>
  );
}
