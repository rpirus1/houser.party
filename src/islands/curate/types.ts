import type { Track } from '../../core/content-schema';
import type { CurateStatus, CurateSummary } from '../../core/curate';

export interface SubgenreInfo {
  slug: string;
  name: string;
}

/** What `GET /api/dev/curate/<slug>` returns (see `src/lib/curate/store.ts`). */
export interface Snapshot extends SubgenreInfo {
  summary: CurateSummary;
  /** Layout order: approved in rank order, then candidates, then rejected. */
  tracks: Track[];
  subgenres: SubgenreInfo[];
  /** Sent back with every write; a changed file makes the server refuse (stale). */
  version: string;
}

/** The answer to a write: the new snapshot plus what the action did to the acted-on track. */
export interface ActResult extends Snapshot {
  rank?: number;
  fromRank?: number;
  moved?: { slug: string; name: string; status: CurateStatus; rank?: number };
}

export interface ApiError {
  error?: string;
  code?: string;
}
