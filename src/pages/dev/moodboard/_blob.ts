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
    const wobble = jitter * Math.sin(seed * 1.7 + i * 2.3);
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
  return [a, blobPath(dna, size, 0.55, 1), blobPath(dna, size, 0.55, 2.6), a].join(';');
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
