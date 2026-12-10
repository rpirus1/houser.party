/**
 * The per-subgenre candidate sources kept in `content/tracks/_sources.yaml` (P-01d, source B):
 *
 *   afro-house:
 *     deezer_playlists:
 *       - { id: 123, title: Some playlist }
 *     deezer_albums:
 *       - { id: 660780761, title: The Best of Jackin House }
 *
 * A `_` file: the track-file lists and the "Belongs to" menu ignore it (D36). Node-free, so the
 * Worker edits it and the find-candidates script reads it. Edits go through the YAML Document, so
 * comments and the other subgenres' entries stay as they are.
 */
import {
  YAMLMap,
  isCollection,
  isMap,
  isSeq,
  parse,
  parseDocument,
  visit,
  type Document,
} from 'yaml';
import { type SourceKind } from './deezer-links';
import { YAML_OPTIONS } from './yaml-edit';

export const SOURCES_FILE = '_sources.yaml';
/** Playlists and albums together. */
export const MAX_SOURCES = 10;

export interface SourceRef {
  kind: SourceKind;
  id: number;
  title: string;
}

const KEY: Record<SourceKind, string> = { playlist: 'deezer_playlists', album: 'deezer_albums' };
const KINDS: readonly SourceKind[] = ['playlist', 'album'];

function entriesOf(raw: unknown, kind: SourceKind): SourceRef[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((p): SourceRef[] => {
    if (typeof p === 'number') return [{ kind, id: p, title: '' }];
    const o = p as { id?: unknown; title?: unknown } | null;
    return o && typeof o.id === 'number'
      ? [{ kind, id: o.id, title: typeof o.title === 'string' ? o.title : '' }]
      : [];
  });
}

/** The sources saved for one subgenre (playlists, then albums); a missing file or entry is empty. */
export function readSources(text: string | undefined, slug: string): SourceRef[] {
  if (!text) return [];
  let doc: Record<string, Record<string, unknown> | undefined>;
  try {
    doc = (parse(text) ?? {}) as typeof doc;
  } catch {
    return [];
  }
  if (typeof doc !== 'object') return [];
  const entry = doc[slug];
  if (!entry || typeof entry !== 'object') return [];
  return KINDS.flatMap((k) => entriesOf(entry[KEY[k]], k));
}

const HEADER = `# Where "Find candidates" looks besides the anchor artists (P-01d). Edited from the admin panel.
# <subgenre>: { deezer_playlists: [{ id, title }], deezer_albums: [{ id, title }] }. A \`_\` file: ignored by the track lists.
`;

function doc(text: string | undefined): Document {
  const d = parseDocument(text && text.trim() !== '' ? text : HEADER);
  // A new file is a block map (the header comment, then keys), never `{}`.
  if (d.contents === null) d.contents = new YAMLMap() as unknown as typeof d.contents;
  return d;
}

/**
 * Block style only. The file is checked by `prettier --check` in CI like any other, and Prettier
 * writes block YAML: a flow map or sequence (how the first version wrote it, and what an older file
 * on the curation branch may still contain) would fail the check. Every edit rewrites to block.
 */
function render(d: Document): string {
  visit(d, {
    Collection(_key, node) {
      if (isCollection(node)) node.flow = false;
    },
  });
  return d.toString(YAML_OPTIONS);
}

/** `text` with the source added. Throws when the limit is reached; the same source twice is a no-op. */
export function addSource(text: string | undefined, slug: string, p: SourceRef): string {
  const current = readSources(text, slug);
  if (current.some((x) => x.kind === p.kind && x.id === p.id)) return text ?? '';
  if (current.length >= MAX_SOURCES) {
    throw new Error(`At most ${MAX_SOURCES} playlists and albums per subgenre.`);
  }
  const d = doc(text);
  const node = d.createNode({ id: p.id, title: p.title });
  const seq = d.getIn([slug, KEY[p.kind]], true);
  if (isSeq(seq)) seq.add(node);
  else {
    let entry = d.get(slug, true);
    if (!isMap(entry)) {
      entry = new YAMLMap();
      d.set(slug, entry);
    }
    (entry as YAMLMap).set(KEY[p.kind], d.createNode([node]));
  }
  return render(d);
}

/** `text` without the source; empty lists and an empty subgenre entry are dropped. */
export function removeSource(
  text: string | undefined,
  slug: string,
  kind: SourceKind,
  id: number,
): string {
  if (!text || !readSources(text, slug).some((x) => x.kind === kind && x.id === id))
    return text ?? '';
  const d = doc(text);
  const seq = d.getIn([slug, KEY[kind]], true);
  if (!isSeq(seq)) return text;
  const at = seq.items.findIndex((it) => {
    if (isMap(it)) return it.get('id') === id;
    return (it as { value?: unknown }).value === id;
  });
  if (at >= 0) seq.delete(at);
  if (seq.items.length === 0) d.deleteIn([slug, KEY[kind]]);
  const rest = d.getIn([slug], true);
  if (isMap(rest) && rest.items.length === 0) d.deleteIn([slug]);
  return render(d);
}
