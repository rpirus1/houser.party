/**
 * The `curation` branch's lifecycle (P-01b). All curation edits go to one branch; Publish merges
 * it into `main`. Three questions, each answered with as few GitHub calls as possible:
 *
 *   - which branch do reads come from?      → `readBranch`   (1 call)
 *   - how many changes are unpublished?     → `unpublished`  (1 call)
 *   - which commit do writes build on?      → `ensureBranch` (2–4 calls)
 *
 * "Unpublished" = commits on `curation` that are not in `main` (`ahead_by` of the compare).
 * A branch with nothing unpublished is as good as absent: reads use `main`, and the first write
 * resets it to `main`'s head (that is what makes it usable again after a publish, since a merge
 * commit leaves `curation` one commit behind `main`).
 */
import { CurateError } from '../curate/snapshot';
import { ghFailed, logRefusal, type Gh } from './github-api';

export const MAIN = 'main';

interface Compare {
  ahead_by: number;
  behind_by: number;
  html_url?: string;
  files?: { filename: string; status: string }[];
}

/** `main...<branch>`, or `null` when the branch does not exist. */
export async function compare(gh: Gh, branch: string): Promise<Compare | null> {
  const res = await gh.call('GET', `/compare/${MAIN}...${encodeURIComponent(branch)}?per_page=100`);
  if (res.status === 404) return null;
  if (!res.ok) throw ghFailed('comparing the curation branch with main', res);
  return (await res.json()) as Compare;
}

/** Commits on the branch that are not in `main`; 0 when the branch is missing. */
export async function unpublished(gh: Gh, branch: string): Promise<number> {
  return (await compare(gh, branch))?.ahead_by ?? 0;
}

/** Where reads come from: the branch while it has unpublished work, otherwise `main`. */
export async function readBranch(gh: Gh, branch: string): Promise<string> {
  return (await unpublished(gh, branch)) > 0 ? branch : MAIN;
}

export async function headOf(gh: Gh, name: string): Promise<string | null> {
  const res = await gh.call('GET', `/git/ref/heads/${encodeURIComponent(name)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw ghFailed(`reading the ${name} branch`, res);
  return ((await res.json()) as { object: { sha: string } }).object.sha;
}

/**
 * The commit a write builds on. Creates the branch from `main` when missing; resets it to
 * `main`'s head when it has nothing that is not already in `main` (for example after a publish).
 */
export async function ensureBranch(gh: Gh, branch: string): Promise<string> {
  const main = await headOf(gh, MAIN);
  if (!main) throw new CurateError(502, 'GitHub has no main branch in this repository.');
  const head = await headOf(gh, branch);
  if (head === null) {
    const res = await gh.call('POST', '/git/refs', {
      body: { ref: `refs/heads/${branch}`, sha: main },
    });
    if (res.status === 422) {
      await logRefusal('creating the curation branch', res);
      // Someone created it in the meantime: use theirs. If it still does not exist, GitHub
      // refused for another reason; the usual one is a branch named `${branch}/…`, since git
      // cannot hold both `curation` and `curation/x`.
      const theirs = await headOf(gh, branch);
      if (theirs) return theirs;
      throw new CurateError(
        502,
        `GitHub refused to create the ${branch} branch (422). A branch named ${branch}/… may block it: delete it on GitHub.`,
      );
    }
    if (!res.ok) {
      await logRefusal('creating the curation branch', res);
      throw ghFailed('creating the curation branch', res);
    }
    return main;
  }
  if (head === main) return head;
  const cmp = await compare(gh, branch);
  if (cmp && cmp.ahead_by === 0) {
    const res = await gh.call('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, {
      body: { sha: main, force: true },
    });
    if (!res.ok) throw ghFailed('resetting the curation branch to main', res);
    return main;
  }
  return head;
}

/** Points the branch at `main` again, throwing away what was not published. */
export async function resetBranch(gh: Gh, branch: string): Promise<void> {
  const main = await headOf(gh, MAIN);
  if (!main) throw new CurateError(502, 'GitHub has no main branch in this repository.');
  if ((await headOf(gh, branch)) === null) return;
  const res = await gh.call('PATCH', `/git/refs/heads/${encodeURIComponent(branch)}`, {
    body: { sha: main, force: true },
  });
  if (!res.ok) throw ghFailed('resetting the curation branch to main', res);
}
