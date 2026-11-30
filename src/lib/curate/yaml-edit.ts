/**
 * Minimal-diff edits of `content/tracks/<slug>.yaml` (W1-12, D29). Uses the `yaml` Document API so
 * comments, key order, quoting and the order of tracks survive: an edit changes only the lines of
 * the field it touches. Everything here works on strings, so it is testable without a disk.
 */
import { isMap, isSeq, parseDocument, type Document, type YAMLMap, type YAMLSeq } from 'yaml';
import { trackFileSchema, type Track } from '../../core/content-schema';
import { normalizeOrder, type CuratePlan, type CurateStatus } from '../../core/curate';

/** Same options as `renderTrackFile` in `scripts/find-candidates.ts`, so untouched text is stable. */
export const YAML_OPTIONS = { lineWidth: 0, singleQuote: true } as const;

export class YamlEditError extends Error {}

export function openTrackDoc(text: string): Document {
  const doc = parseDocument(text);
  if (doc.errors.length > 0) throw new YamlEditError(`invalid YAML: ${doc.errors[0]?.message}`);
  return doc;
}

/** The `tracks:` list. A file with none (or an empty one) gets an empty block list. */
function trackSeq(doc: Document): YAMLSeq {
  const existing = doc.get('tracks', true);
  if (isSeq(existing)) return existing;
  const seq = doc.createNode([]) as YAMLSeq;
  doc.set('tracks', seq);
  return seq;
}

function findItem(doc: Document, id: string): YAMLMap | undefined {
  for (const item of trackSeq(doc).items) {
    if (isMap(item) && item.get('id') === id) return item;
  }
  return undefined;
}

export function readTracks(doc: Document): Track[] {
  return trackFileSchema.parse(doc.toJS()).tracks;
}

/** The raw (unvalidated) YAML values of one track, key order kept. */
export function rawTrack(doc: Document, id: string): Record<string, unknown> | undefined {
  return findItem(doc, id)?.toJSON() as Record<string, unknown> | undefined;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Applies a plan to one track in place. Returns false when the track is not in the file. */
export function applyPlan(doc: Document, id: string, plan: CuratePlan): boolean {
  const item = findItem(doc, id);
  if (!item) return false;

  if (item.get('status') !== plan.status) item.set('status', plan.status);

  const currentLabels = (item.toJSON() as { labels?: unknown }).labels ?? [];
  if (!same(currentLabels, plan.labels)) item.set('labels', doc.createNode(plan.labels));

  if (plan.notes === undefined) {
    if (item.has('notes')) item.delete('notes');
  } else if (item.get('notes') !== plan.notes) {
    item.set('notes', plan.notes);
  }
  return true;
}

/** Adds a track at the end of the list. `values` keeps its key order. */
export function appendTrack(doc: Document, values: Record<string, unknown>): void {
  // JSON round trip drops `undefined` values, which the YAML writer would otherwise print.
  trackSeq(doc).add(doc.createNode(JSON.parse(JSON.stringify(values))));
}

export function removeTrack(doc: Document, id: string): boolean {
  const seq = trackSeq(doc);
  const i = seq.items.findIndex((it) => isMap(it) && it.get('id') === id);
  if (i < 0) return false;
  seq.delete(i);
  return true;
}

const STATUSES: readonly string[] = ['approved', 'candidate', 'rejected'];

/** The tracks as items, in file order, with the id and status the layout rule needs. */
function trackItems(doc: Document) {
  return trackSeq(doc).items.map((item) => {
    const raw = isMap(item) ? item.get('status') : undefined;
    const status = (
      typeof raw === 'string' && STATUSES.includes(raw) ? raw : 'candidate'
    ) as CurateStatus;
    return { item, id: isMap(item) ? String(item.get('id')) : '', status };
  });
}

/** Puts the track items in the order of `ids` (every id of the file, once). True if any moved. */
export function setTrackOrder(doc: Document, ids: readonly string[]): boolean {
  const seq = trackSeq(doc);
  const byId = new Map(trackItems(doc).map((t) => [t.id, t.item]));
  if (ids.length !== seq.items.length || ids.some((id) => !byId.has(id))) {
    throw new YamlEditError('setTrackOrder needs every track id exactly once');
  }
  const next = ids.map((id) => byId.get(id) as (typeof seq.items)[number]);
  if (next.every((it, i) => it === seq.items[i])) return false;
  // Comments and blank lines belong to the item, so they travel with it.
  seq.items = next;
  return true;
}

/** Applies the file layout rule (`normalizeOrder`): approved, then candidates, then rejected. */
export function normalizeDoc(doc: Document): boolean {
  return setTrackOrder(
    doc,
    normalizeOrder(trackItems(doc)).map((t) => t.id),
  );
}

/** Ids in file order, without validating the whole file (the migration script uses it). */
export function trackIds(doc: Document): string[] {
  return trackItems(doc).map((t) => t.id);
}

/** Serialises, keeping the file's own line endings (a Windows checkout may use CRLF). */
export function renderDoc(doc: Document, original: string): string {
  const out = doc.toString(YAML_OPTIONS);
  return original.includes('\r\n') ? out.replace(/\r?\n/g, '\r\n') : out;
}

/**
 * `text` with the file layout rule applied (approved in rank order, then candidates, then
 * rejected), through the YAML Document so comments, quoting and line endings survive. Returns
 * `text` itself when it is already in order.
 */
export function normalizeText(text: string): string {
  const doc = openTrackDoc(text);
  return normalizeDoc(doc) ? renderDoc(doc, text) : text;
}
