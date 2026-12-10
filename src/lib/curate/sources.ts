/**
 * The per-subgenre candidate sources kept in `content/tracks/_sources.yaml` (P-01d, source B):
 *
 *   afro-house:
 *     deezer_playlists:
 *       - { id: 123, title: Some playlist }
 *
 * A `_` file: the track-file lists and the "Belongs to" menu ignore it (D36). Node-free, so the
 * Worker edits it and the find-candidates script reads it. Edits go through the YAML Document, so
 * comments and the other subgenres' entries stay as they are.
 */
import { isMap, isSeq, parse, parseDocument, type Document } from 'yaml';
import { YAML_OPTIONS } from './yaml-edit';

export const SOURCES_FILE = '_sources.yaml';
export const MAX_PLAYLISTS = 10;

export interface PlaylistRef {
  id: number;
  title: string;
}

export type ParsedPlaylist = { ok: true; id: number } | { ok: false; message: string };

/** A deezer.com playlist link or a bare id. Spotify links are refused (Deezer only, D12). */
export function parsePlaylistInput(input: string): ParsedPlaylist {
  const q = input.trim();
  if (/spotify\.com|^spotify:/i.test(q)) {
    return {
      ok: false,
      message: 'Spotify links cannot be used here. Paste a Deezer playlist link.',
    };
  }
  const link = /deezer\.com\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?playlist\/(\d+)/i.exec(q);
  if (link?.[1]) return { ok: true, id: Number(link[1]) };
  const bare = /^(?:dz:)?(\d{3,})$/i.exec(q);
  if (bare?.[1]) return { ok: true, id: Number(bare[1]) };
  return {
    ok: false,
    message:
      'Not a Deezer playlist link. Open the playlist on deezer.com and copy the address (it contains /playlist/…).',
  };
}

/** The playlists saved for one subgenre; a missing file or entry is an empty list. */
export function readPlaylists(text: string | undefined, slug: string): PlaylistRef[] {
  if (!text) return [];
  let doc: Record<string, { deezer_playlists?: unknown } | undefined>;
  try {
    doc = (parse(text) ?? {}) as typeof doc;
  } catch {
    return [];
  }
  if (typeof doc !== 'object') return [];
  const list = doc[slug]?.deezer_playlists;
  if (!Array.isArray(list)) return [];
  return list.flatMap((p): PlaylistRef[] => {
    if (typeof p === 'number') return [{ id: p, title: '' }];
    const o = p as { id?: unknown; title?: unknown } | null;
    return o && typeof o.id === 'number'
      ? [{ id: o.id, title: typeof o.title === 'string' ? o.title : '' }]
      : [];
  });
}

const HEADER = `# Where "Find candidates" looks besides the anchor artists (P-01d). Edited from the admin panel.
# <subgenre>: { deezer_playlists: [{ id, title }] }. A \`_\` file: ignored by the track lists.
`;

function doc(text: string | undefined): Document {
  return parseDocument(text && text.trim() !== '' ? text : HEADER + '{}\n');
}

function render(d: Document): string {
  return d.toString(YAML_OPTIONS);
}

/** `text` with the playlist added (or its title updated). Throws when the limit is reached. */
export function addPlaylist(text: string | undefined, slug: string, p: PlaylistRef): string {
  const current = readPlaylists(text, slug);
  if (current.some((x) => x.id === p.id)) return text ?? '';
  if (current.length >= MAX_PLAYLISTS) {
    throw new Error(`At most ${MAX_PLAYLISTS} playlists per subgenre.`);
  }
  const d = doc(text);
  const node = d.createNode({ id: p.id, title: p.title });
  if (isMap(node)) node.flow = true;
  const seq = d.getIn([slug, 'deezer_playlists'], true);
  if (isSeq(seq)) seq.add(node);
  else d.setIn([slug, 'deezer_playlists'], d.createNode([node]));
  return render(d);
}

/** `text` without the playlist; an empty subgenre entry is dropped. */
export function removePlaylist(text: string | undefined, slug: string, id: number): string {
  if (!text || !readPlaylists(text, slug).some((x) => x.id === id)) return text ?? '';
  const d = doc(text);
  const seq = d.getIn([slug, 'deezer_playlists'], true);
  if (!isSeq(seq)) return text;
  const at = seq.items.findIndex((it) => {
    if (isMap(it)) return it.get('id') === id;
    return (it as { value?: unknown }).value === id;
  });
  if (at >= 0) seq.delete(at);
  if (seq.items.length === 0) d.deleteIn([slug]);
  return render(d);
}
