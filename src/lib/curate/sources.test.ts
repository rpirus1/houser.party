import { describe, expect, it } from 'vitest';
import {
  MAX_PLAYLISTS,
  addPlaylist,
  parsePlaylistInput,
  readPlaylists,
  removePlaylist,
} from './sources';

describe('parsePlaylistInput', () => {
  it('reads a Deezer link (with a language prefix and a query) or a bare id', () => {
    expect(parsePlaylistInput('https://www.deezer.com/en/playlist/1234567?utm=x')).toEqual({
      ok: true,
      id: 1234567,
    });
    expect(parsePlaylistInput('https://deezer.com/playlist/42424')).toEqual({
      ok: true,
      id: 42424,
    });
    expect(parsePlaylistInput(' 9876543 ')).toEqual({ ok: true, id: 9876543 });
    expect(parsePlaylistInput('dz:555')).toEqual({ ok: true, id: 555 });
  });
  it('refuses Spotify, other links and words', () => {
    for (const bad of [
      'https://open.spotify.com/playlist/abc',
      'spotify:playlist:abc',
      'https://example.com/playlist/12345',
      'my list',
      '12',
      '',
    ]) {
      expect(parsePlaylistInput(bad).ok, bad).toBe(false);
    }
  });
});

describe('_sources.yaml edits', () => {
  it('creates the file, adds and reads back, keeps other subgenres and comments', () => {
    const one = addPlaylist(undefined, 'afro-house', { id: 100, title: 'Afro: the best' });
    expect(readPlaylists(one, 'afro-house')).toEqual([{ id: 100, title: 'Afro: the best' }]);
    expect(one).toContain('# Where "Find candidates" looks');
    const two = addPlaylist(one, 'deep-house', { id: 200, title: 'Deep' });
    const three = addPlaylist(two, 'afro-house', { id: 101, title: 'More' });
    expect(readPlaylists(three, 'afro-house').map((p) => p.id)).toEqual([100, 101]);
    expect(readPlaylists(three, 'deep-house')).toEqual([{ id: 200, title: 'Deep' }]);
    // Only the new line differs.
    const a = two.split('\n');
    const b = three.split('\n');
    expect(b.filter((l) => !a.includes(l))).toHaveLength(1);
  });

  it('adding the same playlist twice changes nothing; removing the last one drops the subgenre', () => {
    const one = addPlaylist(undefined, 'afro-house', { id: 100, title: 'A' });
    expect(addPlaylist(one, 'afro-house', { id: 100, title: 'A' })).toBe(one);
    const two = addPlaylist(one, 'deep-house', { id: 200, title: 'D' });
    const gone = removePlaylist(two, 'afro-house', 100);
    expect(readPlaylists(gone, 'afro-house')).toEqual([]);
    expect(gone).not.toContain('afro-house');
    expect(readPlaylists(gone, 'deep-house')).toHaveLength(1);
    expect(removePlaylist(two, 'afro-house', 5)).toBe(two);
    expect(removePlaylist(undefined, 'x', 1)).toBe('');
  });

  it('limits the list per subgenre and reads a bare id list', () => {
    let t: string | undefined;
    for (let i = 0; i < MAX_PLAYLISTS; i++)
      t = addPlaylist(t, 'x', { id: 1000 + i, title: `T${i}` });
    expect(() => addPlaylist(t, 'x', { id: 5000, title: 'one too many' })).toThrow(/At most/);
    expect(readPlaylists('x:\n  deezer_playlists: [11, 12]\n', 'x')).toEqual([
      { id: 11, title: '' },
      { id: 12, title: '' },
    ]);
    expect(readPlaylists('not: [valid', 'x')).toEqual([]);
  });
});
