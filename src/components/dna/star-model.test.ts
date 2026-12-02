import { describe, expect, it } from 'vitest';
import { radiusOf, starPath } from '../../core/dna-shape';
import type { Dna } from '../../core/types';
import { formatValue, starDescription, starModel, starStyle } from './star-model';

const deep: Dna = { tempo: 4, groove: 4, percussion: 3, melody: 6, vocals: 4, energy: 3 };
const tech: Dna = { tempo: 6, groove: 5, percussion: 3, melody: 2, vocals: 2, energy: 7 };

describe('starModel', () => {
  it('a bare star: its path and print, no grid, no labels, cropped to its reach', () => {
    const m = starModel({ dna: deep, bpm: 121, label: 'Deep House' });
    expect(m.path).toBe(starPath(deep));
    expect(m.otherPath).toBeNull();
    expect(m.print.length).toBeGreaterThan(0);
    expect(m.grid).toBeNull();
    expect(m.labels).toEqual([]);
    const half = -Number(m.viewBox.split(' ')[0]);
    expect(half).toBeLessThan(radiusOf(10) + 18);
  });

  it('labels bring the grid, six labels and one lead', () => {
    const m = starModel({ dna: deep, bpm: 121, label: 'Deep House', labels: true });
    const [, , w, h] = m.viewBox.split(' ').map(Number);
    expect(h).toBeLessThan(w ?? 0);
    expect(m.grid?.rings).toHaveLength(4);
    expect(m.grid?.spokes).toHaveLength(6);
    expect(m.labels.map((l) => l.dim)).toEqual([
      'tempo',
      'groove',
      'percussion',
      'melody',
      'vocals',
      'energy',
    ]);
    expect(m.labels.filter((l) => l.lead)).toHaveLength(1);
    expect(m.labels.find((l) => l.dim === 'melody')?.value).toBe('6');
  });

  it('grid without labels is allowed', () => {
    const m = starModel({ dna: deep, bpm: 121, label: 'Deep House', grid: true });
    expect(m.grid).not.toBeNull();
    expect(m.labels).toEqual([]);
  });

  it('compare: both paths, no print, no lead, "a · b" values', () => {
    const m = starModel({
      dna: deep,
      bpm: 121,
      label: 'Deep House',
      labels: true,
      other: { dna: tech, label: 'Tech House' },
    });
    expect(m.otherPath).toBe(starPath(tech));
    expect(m.print).toEqual([]);
    expect(m.labels.some((l) => l.lead)).toBe(false);
    expect(m.labels.find((l) => l.dim === 'energy')?.value).toBe('3 · 7');
    expect(m.labels.find((l) => l.dim === 'energy')?.pair).toEqual(['3', '7']);
  });

  it('motion variables are seeded per style and serialise to a style string', () => {
    const a = starModel({ dna: deep, bpm: 121, label: 'Deep House' });
    const b = starModel({ dna: tech, bpm: 126, label: 'Tech House' });
    expect(a.vars['--bpm']).toBe('121');
    expect(a.vars).not.toEqual(b.vars);
    expect(starStyle(a)).toMatch(/^--bpm:121;--drift-loop:[\d.]+;--drift-dir:(normal|reverse);/);
  });

  it('describes every value in one sentence', () => {
    expect(starDescription({ dna: deep, label: 'Deep House' })).toBe(
      'Deep House sound DNA, out of 10: Tempo 4, Groove 4, Percussion 3, Melody 6, Vocals 4, Energy 3.',
    );
    expect(
      starDescription({
        dna: deep,
        label: 'Deep House',
        other: { dna: tech, label: 'Tech House' },
      }),
    ).toMatch(/^Sound DNA out of 10\. Deep House: .*\. Tech House: .*\.$/);
  });

  it('averaged values (taste DNA) show one decimal, whole ones stay whole', () => {
    expect(formatValue(4)).toBe('4');
    expect(formatValue(5.333)).toBe('5.3');
    expect(formatValue(6.96)).toBe('7');
    const taste: Dna = { ...deep, melody: 6.25 };
    const m = starModel({ dna: taste, bpm: 120, label: 'Your taste', labels: true });
    expect(m.labels.find((l) => l.dim === 'melody')?.value).toBe('6.3');
    expect(m.description).toContain('Melody 6.3');
  });
});
