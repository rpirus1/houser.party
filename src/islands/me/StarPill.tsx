/**
 * A style as a pill link with its tiny still Star in front, as on `/learn` (D49). The Star is
 * hidden from screen readers, so the link says the name (and `extra`, e.g. "2 tracks").
 */
import SoundDna from '../dna/SoundDna';
import type { SubgenreInfo } from '../game/info';

interface Props {
  sub: SubgenreInfo;
  tone?: 'pink' | 'green';
  /** Text after the name, e.g. a count or a share. */
  extra?: string;
}

export default function StarPill({ sub, tone = 'pink', extra }: Props) {
  return (
    <a href={`/subgenres/${sub.slug}/`} className="btn btn-secondary btn-sm learn-styles__link">
      <span className="learn-styles__icon" aria-hidden="true">
        <SoundDna dna={sub.dna} bpm={sub.bpm ?? 120} label={sub.name} motion="none" tone={tone} />
      </span>
      {sub.name}
      {extra ? <span className="font-normal opacity-75">{extra}</span> : null}
    </a>
  );
}
