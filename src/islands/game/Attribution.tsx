/**
 * Where the preview comes from (D12), for the game screens, which have no mini player: the disc is
 * the player. During a round it is plain text, because the provider link points at the track and
 * would give the answer away; on the reveal it is the "Listen on …" link (iTunes previews need it).
 */
import { useAudio } from '../../lib/audio/react';

export default function Attribution({ link = false }: { link?: boolean }) {
  const { attribution } = useAudio();
  if (!attribution) return null;
  const source = attribution.source === 'itunes' ? 'Apple Music' : 'Deezer';
  return link && attribution.link ? (
    <a href={attribution.link} rel="noopener noreferrer" target="_blank">
      Listen on {source}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    <span>30 s preview via {source}</span>
  );
}
