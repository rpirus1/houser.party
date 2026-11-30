import { describe, expect, it } from 'vitest';
import type { Track, TrackFile } from './content-schema';
import { eligibleTracks, type GameSubgenre } from './game';
import {
  PUBLISHED_REFERENCE_TRACKS,
  previewKeyFor,
  referenceTracksItemList,
  topReferenceTracks,
} from './reference-tracks';

const track = (id: string, over: Partial<Track> = {}): Track => ({
  id,
  title: `Title ${id}`,
  artist_display: `Artist ${id}`,
  providers: { deezer_id: 1000 + id.length * 7 + id.charCodeAt(id.length - 1) },
  labels: [{ subgenre: 'deep-house', confidence: 0.9, source: 'curator' }],
  status: 'approved',
  ...over,
});
const file = (...tracks: Track[]): TrackFile => ({ tracks });
const many = (n: number, prefix = 't'): Track[] =>
  Array.from({ length: n }, (_, i) =>
    track(`${prefix}${i + 1}`, { providers: { deezer_id: i + 1 } }),
  );

describe('previewKeyFor', () => {
  it('prefers Deezer, falls back to iTunes, joins both as a pair', () => {
    expect(previewKeyFor({ deezer_id: 5 })).toBe('dz:5');
    expect(previewKeyFor({ itunes_id: 9 })).toBe('it:9');
    expect(previewKeyFor({ deezer_id: 5, itunes_id: 9 })).toBe('dz:5|it:9');
    expect(previewKeyFor({ isrc: 'GBAYE0601498' })).toBeNull();
    expect(previewKeyFor({})).toBeNull();
  });
});

describe('topReferenceTracks', () => {
  it('publishes ten by default', () => {
    expect(PUBLISHED_REFERENCE_TRACKS).toBe(10);
    expect(topReferenceTracks(file(...many(25)))).toHaveLength(10);
  });

  it('keeps file order and ranks from 1', () => {
    const out = topReferenceTracks(file(track('c'), track('a'), track('b')));
    expect(out.map((t) => t.id)).toEqual(['c', 'a', 'b']);
    expect(out.map((t) => t.rank)).toEqual([1, 2, 3]);
  });

  it('counts approved entries only: other statuses do not take a rank', () => {
    const out = topReferenceTracks(
      file(
        track('cand', { status: 'candidate' }),
        track('first'),
        track('rej', { status: 'rejected' }),
        track('second'),
      ),
    );
    expect(out.map((t) => [t.rank, t.id])).toEqual([
      [1, 'first'],
      [2, 'second'],
    ]);
  });

  it('skips approved tracks with no provider id, without leaving a gap in the ranks', () => {
    const out = topReferenceTracks(
      file(track('a'), track('no-id', { providers: { isrc: 'GBAYE0601498' } }), track('b')),
    );
    expect(out.map((t) => [t.rank, t.id])).toEqual([
      [1, 'a'],
      [2, 'b'],
    ]);
  });

  it('returns every track when there are fewer than ten', () => {
    expect(topReferenceTracks(file(...many(3)))).toHaveLength(3);
  });

  it('returns nothing for an empty or missing file, or when none is approved', () => {
    expect(topReferenceTracks(file())).toEqual([]);
    expect(topReferenceTracks(undefined)).toEqual([]);
    expect(topReferenceTracks(file(track('x', { status: 'candidate' })))).toEqual([]);
  });

  it('keeps the first of a duplicated id', () => {
    const out = topReferenceTracks(
      file(track('dup', { title: 'First' }), track('other'), track('dup', { title: 'Second' })),
    );
    expect(out.map((t) => t.title)).toEqual(['First', 'Title other']);
  });

  it('honours n, including 0 and values above the number available', () => {
    expect(topReferenceTracks(file(...many(25)), 3).map((t) => t.rank)).toEqual([1, 2, 3]);
    expect(topReferenceTracks(file(...many(5)), 0)).toEqual([]);
    expect(topReferenceTracks(file(...many(5)), 50)).toHaveLength(5);
    expect(topReferenceTracks(file(...many(5)), -2)).toEqual([]);
  });

  it('maps fields for display, leaving bpm out when unknown', () => {
    const [a, b] = topReferenceTracks(
      file(
        track('a', {
          title: 'Alpha',
          artist_display: 'Ann',
          bpm: 122.4,
          providers: { deezer_id: 7 },
        }),
        track('b', { providers: { itunes_id: 8 } }),
      ),
    );
    expect(a).toEqual({
      rank: 1,
      id: 'a',
      title: 'Alpha',
      artist: 'Ann',
      bpm: 122.4,
      previewKey: 'dz:7',
    });
    expect(b && 'bpm' in b).toBe(false);
    expect(b?.previewKey).toBe('it:8');
  });
});

describe('the page limit does not narrow the game pool (D17)', () => {
  it('the top 10 is a view: every approved, labelled track stays game-eligible', () => {
    const f = file(...many(25));
    const subgenres: GameSubgenre[] = [
      {
        slug: 'deep-house',
        dna: { warmth: 0.5, groove: 0.5, energy: 0.5, vocals: 0.5, bass: 0.5, space: 0.5 },
        cues: ['x'],
        related: [],
        often_confused: [],
      } as unknown as GameSubgenre,
    ];
    const pool = eligibleTracks(
      f.tracks.map((t) => ({
        id: t.id,
        providers: t.providers,
        labels: [{ subgenre: 'deep-house', confidence: 0.9, source: 'curator' as const }],
      })),
      subgenres,
    );
    expect(topReferenceTracks(f)).toHaveLength(10);
    expect(pool).toHaveLength(25);
  });
});

describe('referenceTracksItemList', () => {
  it('lists MusicRecordings in rank order', () => {
    const list = referenceTracksItemList(
      'Deep house',
      topReferenceTracks(file(track('a', { title: 'Alpha', artist_display: 'Ann' }), track('b'))),
    );
    expect(list).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: 'Deep house reference tracks',
      numberOfItems: 2,
    });
    const items = (list as { itemListElement: unknown[] }).itemListElement;
    expect(items[0]).toEqual({
      '@type': 'ListItem',
      position: 1,
      item: {
        '@type': 'MusicRecording',
        name: 'Alpha',
        byArtist: { '@type': 'MusicGroup', name: 'Ann' },
      },
    });
    expect(items).toHaveLength(2);
  });

  it('is null for an empty list', () => {
    expect(referenceTracksItemList('Deep house', [])).toBeNull();
  });
});
