/**
 * A small spinner with its words next to it ("Saving…"). The words stay when the animation is off
 * (`prefers-reduced-motion`, see `curate.css`), so the state never depends on motion.
 */
export default function Spinner({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold" data-testid="curate-saving">
      <span aria-hidden="true" className="curate-spinner" />
      <span>{label}</span>
    </span>
  );
}
