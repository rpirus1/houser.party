/* eslint-disable @typescript-eslint/no-non-null-assertion -- throwaway moodboard code (P-02 step 0) */
/**
 * Moodboard-only (P-02 step 0): turns the six DNA values into a smooth closed
 * "blob" path. Same data as the radar, drawn as a soft organic shape:
 * each value pushes one control point outwards, a closed Catmull-Rom spline
 * joins them. Throwaway: step 2 rebuilds this properly in src/components/dna.
 */
export type Dna = {
  tempo: number;
  groove: number;
  percussion: number;
  melody: number;
  vocals: number;
  energy: number;
};

export const AXES = ['tempo', 'groove', 'percussion', 'melody', 'vocals', 'energy'] as const;

type Pt = [number, number];

function points(dna: Dna, size: number, jitter = 0, seed = 0): Pt[] {
  const c = size / 2;
  const max = size * 0.46;
  const min = size * 0.22;
  // Stretch each value away from the style's own mean, so similar-looking
  // styles still get clearly different silhouettes. The order of values is kept.
  const mean = AXES.reduce((s, a) => s + dna[a], 0) / AXES.length;
  const stretched = AXES.map((a) => Math.max(0.6, mean + (dna[a] - mean) * 1.5));
  // Every blob fills its frame: the shape is the identity, the exact values sit in the labels.
  const scale = 10 / Math.max(...stretched);
  return AXES.map((_, i) => {
    // Each lobe breathes in place (fixed phase per axis), so nothing travels around the shape.
    const wobble = jitter * seed * Math.sin(1 + i * 2.3);
    const v = Math.min(10, Math.max(0.6, stretched[i]! * scale + wobble));
    const r = min + (max - min) * (v / 10);
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / AXES.length;
    return [c + r * Math.cos(a), c + r * Math.sin(a)];
  });
}

const f = (n: number) => n.toFixed(1);

/** Closed Catmull-Rom spline through the points, as cubic Béziers. */
export function blobPath(dna: Dna, size = 400, jitter = 0, seed = 0, tension = 1.1): string {
  const p = points(dna, size, jitter, seed);
  const n = p.length;
  let d = `M${f(p[0]![0])},${f(p[0]![1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n]!;
    const p1 = p[i]!;
    const p2 = p[(i + 1) % n]!;
    const p3 = p[(i + 2) % n]!;
    const k = tension / 6;
    const c1: Pt = [p1[0] + (p2[0] - p0[0]) * k, p1[1] + (p2[1] - p0[1]) * k];
    const c2: Pt = [p2[0] - (p3[0] - p1[0]) * k, p2[1] - (p3[1] - p1[1]) * k];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return d + 'Z';
}

/** Three frames for a slow SMIL morph: the shape "breathes" without losing its data. */
export function blobFrames(dna: Dna, size = 400): string {
  const a = blobPath(dna, size);
  return [a, blobPath(dna, size, 0.7, 1), a, blobPath(dna, size, 0.7, -1), a].join(';');
}

/**
 * Print-style fill pattern, read from the DNA so every style gets its own:
 *  - the motif comes from the strongest dimension (what leads the style):
 *    percussion = dots, melody = stripes, groove = waves, vocals = rings,
 *    energy = rays, tempo = dashes
 *  - the fade starts at the runner-up dimension's side and dies out across the shape
 *    (halftone: elements shrink, no colour gradient)
 *  - density follows tempo: faster styles get a tighter pattern
 */
export const MOTIF: Record<(typeof AXES)[number], string> = {
  percussion: 'dots',
  melody: 'stripes',
  groove: 'waves',
  vocals: 'rings',
  energy: 'rays',
  tempo: 'dashes',
};

export function patternFor(dna: Dna) {
  const ranked = [...AXES].sort((a, b) => dna[b] - dna[a] || AXES.indexOf(a) - AXES.indexOf(b));
  return { lead: ranked[0]!, runner: ranked[1]!, motif: MOTIF[ranked[0]!] };
}

export function patternMarkup(dna: Dna, size = 400): string {
  const { lead, runner } = patternFor(dna);
  const c = size / 2;
  const ang = -Math.PI / 2 + (AXES.indexOf(runner) * 2 * Math.PI) / AXES.length;
  const O: Pt = [c + Math.cos(ang) * size * 0.5, c + Math.sin(ang) * size * 0.5];
  const u: Pt = [-Math.cos(ang), -Math.sin(ang)]; // fade direction, into the shape
  const v: Pt = [-u[1], u[0]]; // across the fade
  const s = size / (9 + dna.tempo * 0.8); // spacing: denser when faster
  const fade = (t: number) => Math.pow(Math.max(0, 1 - t), 1.15);
  const tAt = (x: number, y: number) => ((x - O[0]) * u[0] + (y - O[1]) * u[1]) / (size * 0.95);
  const out: string[] = [];

  if (MOTIF[lead] === 'dots' || MOTIF[lead] === 'dashes') {
    for (let row = -1; row * s * 0.87 < size + s; row++) {
      for (let col = -1; col * s < size + s; col++) {
        const x = col * s + (row % 2 ? s / 2 : 0);
        const y = row * s * 0.87;
        const k = fade(tAt(x, y));
        if (k < 0.08) continue;
        if (MOTIF[lead] === 'dots') {
          out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(s * 0.46 * k)}"/>`);
        } else {
          const L = s * 0.42 * k;
          out.push(
            `<line x1="${f(x - v[0] * L)}" y1="${f(y - v[1] * L)}" x2="${f(x + v[0] * L)}" y2="${f(y + v[1] * L)}" stroke-width="${f(s * 0.26)}"/>`,
          );
        }
      }
    }
  } else if (MOTIF[lead] === 'stripes' || MOTIF[lead] === 'waves') {
    for (let d = s * 0.4; d < size * 1.1; d += s) {
      const k = fade(d / (size * 0.95));
      if (k < 0.08) continue;
      const P: Pt = [O[0] + u[0] * d, O[1] + u[1] * d];
      const w = f(s * (MOTIF[lead] === 'waves' ? 0.42 : 0.55) * k);
      if (MOTIF[lead] === 'stripes') {
        out.push(
          `<line x1="${f(P[0] - v[0] * size)}" y1="${f(P[1] - v[1] * size)}" x2="${f(P[0] + v[0] * size)}" y2="${f(P[1] + v[1] * size)}" stroke-width="${w}"/>`,
        );
      } else {
        const pts: string[] = [];
        for (let q = -size; q <= size; q += size / 48) {
          const a = s * 0.32 * Math.sin(q / (s * 0.55));
          pts.push(`${f(P[0] + v[0] * q + u[0] * a)},${f(P[1] + v[1] * q + u[1] * a)}`);
        }
        out.push(`<polyline points="${pts.join(' ')}" stroke-width="${w}"/>`);
      }
    }
  } else if (MOTIF[lead] === 'rings') {
    for (let r = s * 0.6; r < size * 1.2; r += s) {
      const k = fade(r / (size * 0.95));
      if (k < 0.08) continue;
      out.push(
        `<circle cx="${f(O[0])}" cy="${f(O[1])}" r="${f(r)}" fill="none" stroke-width="${f(s * 0.5 * k)}"/>`,
      );
    }
  } else {
    // rays: tapered wedges fanning out from the runner-up side
    const base = Math.atan2(u[1], u[0]);
    const n = 17;
    for (let i = 0; i < n; i++) {
      const a = base - 1.35 + (2.7 * i) / (n - 1);
      const d: Pt = [Math.cos(a), Math.sin(a)];
      const p: Pt = [-d[1], d[0]];
      const w = s * 0.32;
      const L = size * 1.05;
      out.push(
        `<polygon points="${f(O[0] + p[0] * w)},${f(O[1] + p[1] * w)} ${f(O[0] - p[0] * w)},${f(O[1] - p[1] * w)} ${f(O[0] + d[0] * L)},${f(O[1] + d[1] * L)}"/>`,
      );
    }
  }
  return out.join('');
}

/** Label anchor positions around the blob, for the "still data" annotation. */
export function axisLabels(size = 400) {
  const c = size / 2;
  const r = size * 0.53;
  return AXES.map((axis, i) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / AXES.length;
    const cos = Math.cos(a);
    const anchor = cos > 0.1 ? 'start' : cos < -0.1 ? 'end' : 'middle';
    const y = c + r * Math.sin(a) + (Math.sin(a) < -0.9 ? -30 : Math.sin(a) > 0.9 ? 10 : -12);
    return { axis, x: c + r * cos, y, anchor };
  });
}
