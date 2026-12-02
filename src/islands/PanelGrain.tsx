/**
 * The panel grain (`--grain` in components.css) drawn as inline SVG: the same fractal noise and
 * colour matrix, filling the panel. Use it as the first child of a `.panel` that is the largest
 * thing on the first screen and lives in an island: a CSS background image would make the panel
 * an image for LCP, timed after the island's JavaScript (D53). Decorative, hidden from AT.
 */
import { useId } from 'react';

export default function PanelGrain() {
  const id = `grain-${useId().replace(/[^\w-]/g, '')}`;
  return (
    <svg className="panel-grain" aria-hidden="true" focusable="false">
      <filter id={id}>
        <feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves={2} stitchTiles="stitch" />
        <feColorMatrix values="0 0 0 0 0.08 0 0 0 0 0.07 0 0 0 0 0.06 0.9 0 0 0 -0.42" />
      </filter>
      <rect width="100%" height="100%" filter={`url(#${id})`} />
    </svg>
  );
}
