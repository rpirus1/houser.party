import { describe, expect, it } from 'vitest';
import type { Track } from '../../src/core/content-schema';
import {
  KnownTracks,
  buildTrack,
  collectSubgenre,
  interleave,
  isUsableRelease,
  makeTrackId,
  mergeTracks,
  normalizeName,
  pickArtist,
  titleKey,
  type DeezerApi,
  type DeezerTopTrack,
  type DeezerTrackDetail,
} from './candidates';

const track = (over: Partial<Track> & { id: string }): Track => ({
  title: 'Title',
  artist_display: 'Artist',
  providers: {},
  labels: [],
  status: 'candidate',
  ...over,
});

describe('normalisation', () => {
  it('normalizeName ignores case, accents and punctuation', () => {
    expect(normalizeName('Lindstrøm')).toBe('lindstrom');
    expect(normalizeName('Ben Böhmer')).toBe('ben bohmer');
    expect(normalizeName('Eli & Fur')).toBe('eli and fur');
    expect(normalizeName('Klein + M.B.O.')).toBe(normalizeName('Klein & M.B.O.'));
  });

  it('titleKey collapses versions, edits and feat. credits to one song', () => {
    const k = titleKey('Drive');
    expect(titleKey('Drive (feat. Delilah Montagu) (Edit)')).toBe(k);
    expect(titleKey('Drive - Radio Edit')).toBe(k);
    expect(titleKey('Drive feat. Someone')).toBe(k);
    expect(titleKey('Superman')).not.toBe(k);
    expect(titleKey('(Untitled)')).toBe('untitled'); // never collapses to an empty key
  });

  it('isUsableRelease drops mixes, remix packs, snippets and very long cuts', () => {
    expect(isUsableRelease('Superman', 300)).toBe(true);
    expect(isUsableRelease('Drive (Remixes)', 300)).toBe(false);
    expect(isUsableRelease('Worlds Apart (Mixed)', 300)).toBe(false);
    expect(isUsableRelease('Live Set (DJ Mix)', 300)).toBe(false);
    expect(isUsableRelease('Intro', 45)).toBe(false);
    expect(isUsableRelease('Marathon', 4000)).toBe(false);
    expect(isUsableRelease('No duration known', undefined)).toBe(true);
  });
});

describe('pickArtist', () => {
  it('takes the exact name with the most fans and never a lookalike', () => {
    const results = [
      { id: 1, name: 'Al Fredo', nb_fan: 999 },
      { id: 2, name: 'Alfredo', nb_fan: 10 },
      { id: 3, name: 'alfredo', nb_fan: 50 },
    ];
    expect(pickArtist(results, 'Alfredo')?.id).toBe(3);
    expect(pickArtist(results, 'DJ EZ')).toBeUndefined();
  });
});

describe('makeTrackId', () => {
  it('slugs artist + title and falls back to the Deezer id on a clash', () => {
    expect(makeTrackId('Black Coffee', 'Superman', 7, new Set())).toBe('black-coffee-superman');
    expect(makeTrackId('Black Coffee', 'Superman', 7, new Set(['black-coffee-superman']))).toBe(
      'black-coffee-superman-7',
    );
    expect(makeTrackId('A', 'x'.repeat(200), 1, new Set()).length).toBeLessThanOrEqual(60);
  });
});

describe('mergeTracks', () => {
  const a = track({ id: 'a', title: 'A', providers: { deezer_id: 1 } });
  const b = track({ id: 'b', title: 'B', providers: { deezer_id: 2 } });
  const c = track({ id: 'c', title: 'C', providers: { deezer_id: 3 } });

  it('keeps approved and rejected entries exactly as they are, in order, and adds candidates', () => {
    const approved = track({
      id: 'x',
      title: 'X',
      providers: { deezer_id: 10 },
      status: 'approved',
      notes: 'my note',
      labels: [{ subgenre: 'afro-house', confidence: 1, source: 'ruslan' }],
    });
    const rejected = track({
      id: 'y',
      title: 'Y',
      providers: { deezer_id: 11 },
      status: 'rejected',
    });
    const { tracks, added } = mergeTracks([approved, rejected], [a, b], 10);
    expect(tracks.slice(0, 2)).toEqual([approved, rejected]);
    expect(added.map((t) => t.id)).toEqual(['a', 'b']);
    expect(tracks.map((t) => t.status)).toEqual(['approved', 'rejected', 'candidate', 'candidate']);
  });

  it('adds new entries as candidates with no curator label, whatever the incoming says', () => {
    const sneaky = track({
      id: 'z',
      title: 'Z',
      status: 'approved',
      labels: [{ subgenre: 'afro-house', confidence: 1, source: 'script' }],
    });
    const { added } = mergeTracks([], [sneaky], 5);
    expect(added[0]?.status).toBe('candidate');
    expect(added[0]?.labels).toEqual([]);
  });

  it('is idempotent: merging the same input twice adds nothing the second time', () => {
    const first = mergeTracks([], [a, b, c], 10);
    const second = mergeTracks(first.tracks, [a, b, c], 10);
    expect(second.added).toEqual([]);
    expect(second.tracks).toEqual(first.tracks);
  });

  it('does not re-add a rejected track', () => {
    const rejected = track({
      id: 'a',
      title: 'A',
      providers: { deezer_id: 1 },
      status: 'rejected',
    });
    const { added } = mergeTracks([rejected], [a], 10);
    expect(added).toEqual([]);
  });

  it('treats the same Deezer id, ISRC, id or song as a duplicate', () => {
    const existing = [
      track({
        id: 'e',
        title: 'Song',
        artist_display: 'Art',
        providers: { deezer_id: 5, isrc: 'GBAAA0000001' },
      }),
    ];
    const dupes = [
      track({ id: 'n1', title: 'Other', providers: { deezer_id: 5 } }),
      track({ id: 'n2', title: 'Other', providers: { isrc: 'GBAAA0000001' } }),
      track({ id: 'e', title: 'Other' }),
      track({ id: 'n4', title: 'Song (Radio Edit)', artist_display: 'Art' }),
    ];
    expect(mergeTracks(existing, dupes, 10).added).toEqual([]);
  });

  it('stops at the limit, which counts approved + candidates but not rejected', () => {
    const rejected = track({
      id: 'r',
      title: 'R',
      providers: { deezer_id: 9 },
      status: 'rejected',
    });
    const { added } = mergeTracks([rejected, a], [b, c], 2);
    expect(added.map((t) => t.id)).toEqual(['b']);
    expect(mergeTracks([rejected, a, b], [c], 2).added).toEqual([]);
  });

  it('shares what it adds with the cross-file index, so a second subgenre skips it', () => {
    const known = new KnownTracks();
    mergeTracks([], [a], 5, known);
    expect(mergeTracks([], [a, b], 5, known).added.map((t) => t.id)).toEqual(['b']);
  });
});

describe('interleave', () => {
  it('round-robins and respects the per-list cap', () => {
    expect(interleave([['1', '2', '3'], ['a'], ['x', 'y']], 2)).toEqual(['1', 'a', 'x', '2', 'y']);
    expect(interleave([['1', '2', '3'], ['a']])).toEqual(['1', 'a', '2', '3']);
    expect(interleave([], 5)).toEqual([]);
  });
});

const detail = (over: Partial<DeezerTrackDetail> & { id: number }): DeezerTrackDetail => ({
  title: `Song ${over.id}`,
  isrc: 'GBAYE0601498',
  duration: 300,
  preview: 'https://cdn/preview.mp3',
  readable: true,
  bpm: 121.4,
  artist: { name: 'Black Coffee' },
  contributors: [{ name: 'Black Coffee' }, { name: 'Guest' }],
  ...over,
});

describe('buildTrack', () => {
  const ctx = { anchorArtist: 'Black Coffee', bpmMin: 118, bpmMax: 122, taken: new Set<string>() };

  it('maps a Deezer track to the track schema and stores no audio URL', () => {
    const t = buildTrack(detail({ id: 7 }), ctx);
    expect(t).toMatchObject({
      id: 'black-coffee-guest-song-7',
      artist_display: 'Black Coffee, Guest',
      providers: { deezer_id: 7, isrc: 'GBAYE0601498' },
      bpm: 121.4,
      preview_duration: 30,
      status: 'candidate',
      labels: [],
    });
    expect(JSON.stringify(t)).not.toContain('preview.mp3');
  });

  it('skips tracks without a preview', () => {
    expect(buildTrack(detail({ id: 1, preview: '' }), ctx)).toBeUndefined();
    expect(buildTrack(detail({ id: 1, readable: false }), ctx)).toBeUndefined();
  });

  it('leaves out an unknown BPM (Deezer says 0) and a malformed ISRC', () => {
    const t = buildTrack(detail({ id: 2, bpm: 0, isrc: 'bad' }), ctx);
    expect(t?.bpm).toBeUndefined();
    expect(t?.providers.isrc).toBeUndefined();
  });

  it('flags a BPM far outside the subgenre range in the notes', () => {
    expect(buildTrack(detail({ id: 3, bpm: 182.9 }), ctx)?.notes).toContain('outside');
    expect(buildTrack(detail({ id: 4, bpm: 123 }), ctx)?.notes).not.toContain('outside');
  });
});

// ---------------------------------------------------------------- pipeline

function fakeApi(
  tops: Record<number, DeezerTopTrack[]>,
  artists: Record<string, { id: number; name: string; nb_fan?: number }[]>,
) {
  const calls = { search: 0, top: 0, track: 0 };
  const api: DeezerApi = {
    searchArtists: (name) => {
      calls.search++;
      return Promise.resolve(artists[name] ?? []);
    },
    artistTop: (id) => {
      calls.top++;
      return Promise.resolve(tops[id] ?? []);
    },
    track: (id) => {
      calls.track++;
      return Promise.resolve(
        detail({
          id,
          title: `Song ${id}`,
          isrc: `GBAYE${String(id).padStart(7, '0')}`,
          contributors: [{ name: 'Someone' }],
        }),
      );
    },
  };
  return { api, calls };
}

const top = (id: number, over: Partial<DeezerTopTrack> = {}): DeezerTopTrack => ({
  id,
  title: `Song ${id}`,
  duration: 300,
  preview: 'p',
  readable: true,
  ...over,
});

describe('collectSubgenre', () => {
  const sg = { anchors: { artists: ['A', 'B', 'Nobody'], labels: [] }, bpm_min: 118, bpm_max: 122 };
  const artists = { A: [{ id: 1, name: 'A' }], B: [{ id: 2, name: 'B' }] };
  const tops = {
    1: [top(11), top(12), top(13, { preview: '' }), top(14, { title: 'Song 11 (Edit)' })],
    2: [top(21), top(22)],
  };

  it('interleaves artists, skips previewless and duplicate-version tracks, reports unresolved artists', async () => {
    const { api } = fakeApi(tops, artists);
    const r = await collectSubgenre(sg, [], new KnownTracks(), api, { limit: 10, min: 3 });
    expect(r.added.map((t) => t.providers.deezer_id)).toEqual([11, 21, 12, 22]);
    expect(r.unresolved).toEqual(['Nobody']);
    expect(r.artists.map((a) => [a.name, a.poolSize, a.added])).toEqual([
      ['A', 2, 2],
      ['B', 2, 2],
    ]);
    expect(r.shortfall).toBe(0);
  });

  it('reports a shortfall against the minimum', async () => {
    const { api } = fakeApi(tops, artists);
    const r = await collectSubgenre(sg, [], new KnownTracks(), api, { limit: 10, min: 20 });
    expect(r.shortfall).toBe(16);
  });

  it('only fetches track details until the limit is reached', async () => {
    const { api, calls } = fakeApi(tops, artists);
    const r = await collectSubgenre(sg, [], new KnownTracks(), api, { limit: 2 });
    expect(r.added).toHaveLength(2);
    expect(calls.track).toBe(2);
  });

  it('is idempotent and makes no network calls once the file is full', async () => {
    const { api, calls } = fakeApi(tops, artists);
    const known = new KnownTracks();
    const first = await collectSubgenre(sg, [], known, api, { limit: 3 });
    const before = { ...calls };
    const second = await collectSubgenre(sg, first.tracks, known, api, { limit: 3 });
    expect(second.added).toEqual([]);
    expect(calls).toEqual(before);
  });

  it('tops up when a track is rejected, without re-adding the rejected one', async () => {
    const { api } = fakeApi(tops, artists);
    const known = new KnownTracks();
    const first = await collectSubgenre(sg, [], known, api, { limit: 2 });
    const rejected = first.tracks.map((t, i) =>
      i === 0 ? { ...t, status: 'rejected' as const } : t,
    );
    const second = await collectSubgenre(sg, rejected, known, api, { limit: 2 });
    expect(second.added).toHaveLength(1);
    expect(second.tracks.filter((t) => t.status === 'rejected')).toHaveLength(1);
    expect(new Set(second.tracks.map((t) => t.providers.deezer_id)).size).toBe(3);
  });

  it('does not list a song that another subgenre file already holds', async () => {
    const { api } = fakeApi(tops, artists);
    const known = new KnownTracks();
    known.add(track({ id: 'other', providers: { deezer_id: 11 } }));
    const r = await collectSubgenre(sg, [], known, api, { limit: 10, min: 1 });
    expect(r.added.map((t) => t.providers.deezer_id)).not.toContain(11);
  });

  it('uses an artist-id override instead of the name lookup', async () => {
    const { api, calls } = fakeApi(tops, {});
    const r = await collectSubgenre(
      { ...sg, anchors: { artists: ['A'], labels: [] } },
      [],
      new KnownTracks(),
      api,
      { limit: 10, min: 1, overrides: { A: 1 } },
    );
    expect(calls.search).toBe(0);
    expect(r.added.length).toBeGreaterThan(0);
  });

  it('goes past the per-artist cap when the file would otherwise fall short', async () => {
    const many = { 1: Array.from({ length: 30 }, (_, i) => top(100 + i)) };
    const { api } = fakeApi(many, { A: [{ id: 1, name: 'A' }] });
    const r = await collectSubgenre(
      { ...sg, anchors: { artists: ['A'], labels: [] } },
      [],
      new KnownTracks(),
      api,
      { limit: 25, min: 20 },
    );
    expect(r.added).toHaveLength(25);
  });
});
