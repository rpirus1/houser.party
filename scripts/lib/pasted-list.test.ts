import { describe, expect, it } from 'vitest';
import type { DeezerTopTrack } from './candidates';
import { MAX_LIST_LINES, matchLine, parseList, pickMatch, queriesFor } from './pasted-list';

describe('parseList', () => {
  it('splits on en dash, spaced hyphen and em dash, and ignores numbering and blank lines', () => {
    const r = parseList(
      [
        '1. Black Coffee – Superman',
        '',
        '2) Kerri Chandler - Rain',
        '  03 - Moodymann — Shades Of Jae  ',
        '#4. Jay-Z - Encore',
        '5: Da Capo – Tenderly',
      ].join('\n'),
    );
    expect(r.lines.map((l) => [l.artist, l.title])).toEqual([
      ['Black Coffee', 'Superman'],
      ['Kerri Chandler', 'Rain'],
      ['Moodymann', 'Shades Of Jae'],
      ['Jay-Z', 'Encore'],
      ['Da Capo', 'Tenderly'],
    ]);
    expect(r.malformed).toEqual([]);
  });

  it('splits at the first separator only, so a title keeps its own dashes', () => {
    const r = parseList('Artist – Title - Radio Edit');
    expect(r.lines[0]).toMatchObject({ artist: 'Artist', title: 'Title - Radio Edit' });
  });

  it('reports lines it cannot split, handles CRLF, and caps at 100 lines', () => {
    const many = Array.from({ length: 130 }, (_, i) => `A${i} – T${i}`).join('\r\n');
    const r = parseList(`nonsense line\r\n${many}`);
    expect(r.malformed).toEqual(['nonsense line']);
    expect(r.lines.length + r.malformed.length).toBe(MAX_LIST_LINES);
    expect(r.ignored).toBe(131 - MAX_LIST_LINES);
    expect(parseList(' – Only Title').malformed).toHaveLength(1);
  });
});

const row = (id: number, title: string, artist: string, extra: Partial<DeezerTopTrack> = {}) =>
  ({
    id,
    title,
    artist: { name: artist },
    duration: 300,
    preview: 'p',
    readable: true,
    ...extra,
  }) as DeezerTopTrack;

describe('pickMatch (confidence)', () => {
  const line = { artist: 'Black Coffee', title: 'Superman' };

  it('accepts the same artist and title, ignoring case, accents and punctuation', () => {
    const m = pickMatch([row(1, 'SUPERMAN', 'black coffee')], line);
    expect(m).toMatchObject({ confidence: 'exact', row: { id: 1 } });
  });

  it('accepts a different version of the same song when the typed title has none, as "version"', () => {
    const m = pickMatch([row(2, 'Superman (Club Mix)', 'Black Coffee')], line);
    expect(m).toMatchObject({ confidence: 'version', row: { id: 2 } });
    // and the other way round
    expect(
      pickMatch([row(3, 'Superman', 'Black Coffee')], {
        artist: 'Black Coffee',
        title: 'Superman (Edit)',
      }),
    ).toMatchObject({ confidence: 'version' });
  });

  it('prefers an exact title over a version, whatever the order', () => {
    const m = pickMatch(
      [row(2, 'Superman (Remix)', 'Black Coffee'), row(1, 'Superman', 'Black Coffee')],
      line,
    );
    expect(m?.row.id).toBe(1);
  });

  it('refuses a different artist, a different song, a lookalike artist and unplayable rows', () => {
    expect(pickMatch([row(1, 'Superman', 'Bossa Nova Musician')], line)).toBeUndefined();
    expect(pickMatch([row(1, 'Superman Returns', 'Black Coffee')], line)).toBeUndefined();
    expect(pickMatch([row(1, 'Superman', 'Black Coffee', { preview: '' })], line)).toBeUndefined();
    expect(pickMatch([row(1, 'Superman', 'Black Coffee', { duration: 40 })], line)).toBeUndefined();
    expect(pickMatch([row(1, 'Superman', 'Black Coffee DJ Mix Megamix')], line)).toBeUndefined();
  });

  it('accepts a credit that lists the typed artist among several', () => {
    const m = pickMatch([row(1, 'Rain', 'Kerri Chandler & Dennis Quin')], {
      artist: 'Kerri Chandler',
      title: 'Rain',
    });
    expect(m?.row.id).toBe(1);
    expect(
      pickMatch([row(1, 'Rain', 'Kerri Chandlers')], { artist: 'Kerri Chandler', title: 'Rain' }),
    ).toBeUndefined();
  });
});

describe('matchLine', () => {
  it('asks with the field query first and falls back to the plain one', async () => {
    const asked: string[] = [];
    const api = {
      async searchTracks(q: string) {
        asked.push(q);
        return q.startsWith('artist:') ? [] : [row(9, 'Superman', 'Black Coffee')];
      },
    };
    const r = await matchLine(api, { raw: 'x', artist: 'Black Coffee', title: 'Superman' });
    expect(r).toMatchObject({ kind: 'match', row: { id: 9 } });
    expect(asked).toEqual(['artist:"Black Coffee" track:"Superman"', 'Black Coffee Superman']);
  });

  it('stops after the first confident match and reports nothing found as unmatched', async () => {
    let calls = 0;
    const hit = {
      async searchTracks() {
        calls++;
        return [row(1, 'Superman', 'Black Coffee')];
      },
    };
    await matchLine(hit, { raw: 'x', artist: 'Black Coffee', title: 'Superman' });
    expect(calls).toBe(1);
    const none = {
      async searchTracks() {
        return [row(1, 'Other', 'Someone')];
      },
    };
    expect(
      (await matchLine(none, { raw: 'x', artist: 'Black Coffee', title: 'Superman' })).kind,
    ).toBe('unmatched');
  });

  it('removes quotes from the words it sends', () => {
    expect(queriesFor({ artist: 'A "B"', title: 'T' })[0]).toBe('artist:"A B" track:"T"');
  });
});
