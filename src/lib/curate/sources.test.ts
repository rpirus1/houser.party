import { describe, expect, it } from 'vitest';
import { MAX_SOURCES, addSource, readSources, removeSource } from './sources';

const pl = (id: number, title = `P${id}`) => ({ kind: 'playlist' as const, id, title });
const al = (id: number, title = `A${id}`) => ({ kind: 'album' as const, id, title });

describe('_sources.yaml edits', () => {
  it('creates the file, adds playlists and albums, reads back, keeps other subgenres and comments', () => {
    const one = addSource(undefined, 'afro-house', pl(100, 'Afro: the best'));
    expect(readSources(one, 'afro-house')).toEqual([pl(100, 'Afro: the best')]);
    expect(one).toContain('# Where "Find candidates" looks');
    const two = addSource(one, 'deep-house', al(200, 'Deep'));
    const three = addSource(two, 'afro-house', al(660780761, 'The Best of Jackin House'));
    expect(readSources(three, 'afro-house')).toEqual([
      pl(100, 'Afro: the best'),
      al(660780761, 'The Best of Jackin House'),
    ]);
    expect(readSources(three, 'deep-house')).toEqual([al(200, 'Deep')]);
    expect(three).toContain('deezer_albums:');
    // Everything that was there stays, line for line; only the new album is added.
    const before = two.split('\n');
    const after = three.split('\n');
    expect(before.every((l) => after.includes(l))).toBe(true);
    expect(after.filter((l) => !before.includes(l))).toHaveLength(2);
  });

  it('a playlist and an album may share a number; the same source twice is a no-op', () => {
    const one = addSource(undefined, 'x', pl(500));
    const two = addSource(one, 'x', al(500));
    expect(readSources(two, 'x')).toHaveLength(2);
    expect(addSource(two, 'x', pl(500, 'renamed'))).toBe(two);
  });

  it('removing takes the right kind, and an emptied subgenre disappears', () => {
    const t = addSource(addSource(addSource(undefined, 'x', pl(5)), 'x', al(5)), 'y', pl(9));
    const noPl = removeSource(t, 'x', 'playlist', 5);
    expect(readSources(noPl, 'x')).toEqual([al(5)]);
    expect(noPl).not.toContain('deezer_playlists:\n    - { id: 5');
    const gone = removeSource(noPl, 'x', 'album', 5);
    expect(readSources(gone, 'x')).toEqual([]);
    expect(gone).not.toMatch(/^x:/m);
    expect(readSources(gone, 'y')).toEqual([pl(9)]);
    expect(removeSource(t, 'x', 'album', 999)).toBe(t);
    expect(removeSource(undefined, 'x', 'playlist', 1)).toBe('');
  });

  it('limits playlists and albums together, and reads old and bare shapes', () => {
    let t: string | undefined;
    for (let i = 0; i < MAX_SOURCES; i++)
      t = addSource(t, 'x', i % 2 ? al(1000 + i) : pl(1000 + i));
    expect(() => addSource(t, 'x', pl(5000))).toThrow(/At most/);
    expect(readSources('x:\n  deezer_playlists: [11, 12]\n  deezer_albums: [13]\n', 'x')).toEqual([
      pl(11, ''),
      pl(12, ''),
      al(13, ''),
    ]);
    // the shape saved before albums existed
    expect(readSources('x:\n  deezer_playlists:\n    - { id: 7, title: Old }\n', 'x')).toEqual([
      pl(7, 'Old'),
    ]);
    expect(readSources('not: [valid', 'x')).toEqual([]);
  });
});
