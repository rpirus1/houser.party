/**
 * Validates the `action` of a curation write (W1-12, P-01b). Shared by the dev API and the
 * Worker's admin API; kept apart from `handler.ts` so the Worker bundle does not carry the
 * dev-only route names that file holds.
 */
import type { CurateAction } from '../../core/curate';
import { CurateError, SLUG_RE } from './snapshot';

const NOTE_MAX = 500;
const RANK_MAX = 100_000;

/** Validates untrusted JSON into a `CurateAction`; throws `CurateError(400)` otherwise. */
export function parseAction(value: unknown): CurateAction {
  const bad = (m: string) => new CurateError(400, m);
  if (typeof value !== 'object' || value === null) throw bad('action must be an object');
  const a = value as Record<string, unknown>;
  switch (a['type']) {
    case 'approve': {
      const c = a['confidence'];
      if (c !== undefined && (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 1)) {
        throw bad('confidence must be a number from 0 to 1');
      }
      return c === undefined ? { type: 'approve' } : { type: 'approve', confidence: c };
    }
    case 'reject':
      return { type: 'reject' };
    case 'reset':
      return { type: 'reset' };
    case 'note': {
      const n = a['notes'];
      if (typeof n !== 'string' || n.length > NOTE_MAX) {
        throw bad(`notes must be text of at most ${NOTE_MAX} characters`);
      }
      // One line: the YAML stays diff-friendly.
      return { type: 'note', notes: n.replace(/\s+/g, ' ') };
    }
    case 'reorder': {
      const r = a['toRank'];
      if (typeof r !== 'number' || !Number.isInteger(r) || r < 1 || r > RANK_MAX) {
        throw bad('toRank must be a whole number from 1');
      }
      return { type: 'reorder', toRank: r };
    }
    case 'up':
      return { type: 'up' };
    case 'down':
      return { type: 'down' };
    case 'top':
      return { type: 'top' };
    case 'move': {
      const to = a['to'];
      if (typeof to !== 'string' || !SLUG_RE.test(to)) throw bad('"to" must be a subgenre slug');
      return { type: 'move', to };
    }
    default:
      throw bad('unknown action type');
  }
}
