/**
 * The "i" sticker (G-01 round 2): the tertiary links of a reveal or a result row ("More on …",
 * "Hear A vs B", "Practice the two") sit behind one small button that opens an overlay styled like
 * the flag dialog. Links open in a new tab, as they always did; an internal link opens in place.
 */
import { useEffect, useId, useRef, useState } from 'react';

export interface InfoLink {
  href: string;
  label: string;
  /** Opens in a new tab (default). `false` for a page of this app the player should stay in. */
  newTab?: boolean;
  testId?: string;
}

export default function InfoLinks({
  title,
  links,
  label = 'More about this track',
  testId = 'info',
}: {
  title: string;
  links: readonly InfoLink[];
  label?: string;
  testId?: string;
}) {
  const [open, setOpen] = useState(false);
  if (links.length === 0) return null;
  return (
    <>
      <button
        type="button"
        className="info-btn"
        data-testid={testId}
        aria-label={label}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span aria-hidden="true">i</span>
      </button>
      {open && <InfoDialog title={title} links={links} onClose={() => setOpen(false)} />}
    </>
  );
}

function InfoDialog({
  title,
  links,
  onClose,
}: {
  title: string;
  links: readonly InfoLink[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const first = useRef<HTMLAnchorElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (!d.open) d.showModal();
    first.current?.focus();
    return () => {
      if (d.open) d.close();
    };
  }, []);

  return (
    // A tap on the backdrop is a mouse nicety only: the keyboard has Esc and the close button.
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions
    <dialog
      ref={ref}
      className="flag-dialog"
      aria-labelledby={titleId}
      data-testid="info-dialog"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className="flag-dialog__body">
        <button
          type="button"
          className="flag-dialog__close"
          aria-label="Close"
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
          {title}
        </h2>
        <ul className="info-links" data-testid="info-links">
          {links.map((l, i) => {
            const newTab = l.newTab !== false;
            return (
              <li key={l.href}>
                <a
                  ref={i === 0 ? first : undefined}
                  href={l.href}
                  data-testid={l.testId}
                  {...(newTab ? { target: '_blank', rel: 'noopener' } : {})}
                >
                  {l.label}
                  {newTab ? <span className="sr-only"> (opens in a new tab)</span> : null}
                </a>
              </li>
            );
          })}
        </ul>
      </div>
    </dialog>
  );
}
