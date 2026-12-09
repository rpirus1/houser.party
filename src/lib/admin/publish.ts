/**
 * Publish (P-01b, D60): what changed, a pull request from `curation` into `main`, a watch on its
 * checks, and the merge, once, when they are green. The same rules the coordinator follows:
 * merge only when the `ci` and `lighthouse` jobs of the PR head commit are `success`, and always
 * with a merge commit (`merge_method: merge`).
 *
 * GitHub calls (each request stays under the Workers free plan's 50 subrequests):
 *   state()   compare + 2 per changed track file + names (<= 17)  | a PR lookup
 *   checks()  PR + runs + jobs of the newest CI run               | 3 calls
 *   open()    PR lookup, create; then state()
 *   merge()   PR + the checks again + merge (+ one lookup for the deploy run)
 */
import { CurateError, trackSlugs } from '../curate/snapshot';
import { MAIN, compare, resetBranch } from './branch';
import {
  summarizeChanges,
  summarizeCompareChanges,
  type CompareChange,
  type SubgenreChange,
} from './change-summary';
import { compareLine } from './compare-line';
import { readCompareMeta } from './compare-edit';
import { createGh, ghFailed, type Gh, type GhOptions } from './github-api';

/** The two jobs of `.github/workflows/ci.yml` that must pass. Job names are the keys there. */
export const REQUIRED_JOBS = ['ci', 'lighthouse'] as const;
const CI_WORKFLOW_PATH = '.github/workflows/ci.yml';
const DEPLOY_WORKFLOW_PATH = '.github/workflows/deploy.yml';
const TRACKS_DIR = 'content/tracks/';
const COMPARE_DIR = 'content/comparisons/';
/** Comparison files read for the summary (2 calls each, plus one per subgenre involved). */
const MAX_COMPARE_FILES = 6;
/** Files whose before/after texts are read for the summary (2 calls each). */
const MAX_SUMMARY_FILES = 15;

export type CheckState = 'success' | 'pending' | 'failure' | 'missing';

export interface CheckResult {
  name: string;
  state: CheckState;
  /** Where to look: the job, or the workflow run. */
  url?: string;
}

export interface PrInfo {
  number: number;
  url: string;
  headSha: string;
  title: string;
  /** `false`: GitHub found a conflict. `null`: still working it out. */
  mergeable: boolean | null;
}

export interface PublishState {
  /** Commits on `curation` that are not in `main`. */
  unpublished: number;
  diffUrl: string;
  changes: SubgenreChange[];
  /** Compare pages whose chosen tracks changed (P-01e). */
  compareChanges: CompareChange[];
  /** Files changed, when there were more than the summary reads. */
  truncated: boolean;
  /** Track files changed on the branch (for a conflict message). */
  files: string[];
  pr?: PrInfo;
}

/**
 * - `idle`     nothing to publish
 * - `waiting`  checks are running, missing or not yet reported
 * - `blocked`  a check failed, or the PR conflicts: do not merge
 * - `ready`    every required check is green and the PR can merge
 */
export type ChecksSummary = {
  state: 'waiting' | 'blocked' | 'ready';
  checks: CheckResult[];
  pr: PrInfo;
  /** Plain words for `blocked`. */
  message?: string;
};

export interface MergeResult {
  merged: true;
  sha: string;
  /** The deploy run for the merge commit when GitHub already has it, else the workflow's page. */
  deployUrl: string;
}

interface RawPr {
  number: number;
  html_url: string;
  title: string;
  state: string;
  merged?: boolean;
  mergeable: boolean | null;
  mergeable_state?: string;
  head: { sha: string };
}
interface RawRun {
  id: number;
  path: string;
  head_sha: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  run_number?: number;
}
interface RawJob {
  name: string;
  status: string;
  conclusion: string | null;
  html_url?: string;
}

export interface PublisherOptions extends GhOptions {
  branch: string;
  now?: () => Date;
}

const toPr = (p: RawPr): PrInfo => ({
  number: p.number,
  url: p.html_url,
  headSha: p.head.sha,
  title: p.title,
  mergeable: p.mergeable_state === 'dirty' ? false : p.mergeable,
});

/** One job's result. Anything finished but not `success` (failed, cancelled, skipped) blocks. */
export function jobState(job: Pick<RawJob, 'status' | 'conclusion'> | undefined): CheckState {
  if (!job) return 'missing';
  if (job.status !== 'completed') return 'pending';
  return job.conclusion === 'success' ? 'success' : 'failure';
}

/** The overall answer for a set of required checks; pure, so the merge rule can be tested alone. */
export function judge(
  checks: readonly CheckResult[],
  mergeable: boolean | null,
): ChecksSummary['state'] {
  if (mergeable === false) return 'blocked';
  if (checks.some((c) => c.state === 'failure')) return 'blocked';
  if (checks.every((c) => c.state === 'success') && mergeable === true) return 'ready';
  return 'waiting';
}

export function createPublisher(opts: PublisherOptions) {
  const gh: Gh = createGh(opts);
  const branch = opts.branch;
  const today = () => (opts.now?.() ?? new Date()).toISOString().slice(0, 10);

  async function openPr(): Promise<RawPr | undefined> {
    const owner = opts.repo.split('/')[0];
    const list = await gh.json<RawPr[]>(
      'GET',
      `/pulls?state=open&base=${MAIN}&head=${owner}:${encodeURIComponent(branch)}`,
      'looking for the open pull request',
    );
    const first = list[0];
    if (!first) return undefined;
    // The list view lacks `mergeable`; the single view has it.
    return gh.json<RawPr>('GET', `/pulls/${first.number}`, 'reading the pull request');
  }

  async function fileText(path: string, ref: string): Promise<string | undefined> {
    const res = await gh.call('GET', `/contents/${path}?ref=${encodeURIComponent(ref)}`, {
      accept: 'application/vnd.github.raw+json',
    });
    if (res.status === 404) return undefined;
    if (!res.ok) throw ghFailed('reading a changed file', res);
    return res.text();
  }

  async function state(): Promise<PublishState> {
    const cmp = await compare(gh, branch);
    const diffUrl = `https://github.com/${opts.repo}/compare/${MAIN}...${branch}`;
    if (!cmp || cmp.ahead_by === 0) {
      return {
        unpublished: 0,
        diffUrl,
        changes: [],
        compareChanges: [],
        truncated: false,
        files: [],
      };
    }
    const changed = (cmp.files ?? [])
      .map((f) => f.filename)
      .filter((f) => f.startsWith(TRACKS_DIR) && f.endsWith('.yaml'));
    const slugs = trackSlugs(changed.map((f) => f.slice(TRACKS_DIR.length)));
    const read = slugs.slice(0, MAX_SUMMARY_FILES);
    const before = new Map<string, string | undefined>();
    const after = new Map<string, string | undefined>();
    await Promise.all(
      read.map(async (slug) => {
        const path = `${TRACKS_DIR}${slug}.yaml`;
        const [b, a] = await Promise.all([fileText(path, MAIN), fileText(path, branch)]);
        before.set(slug, b);
        after.set(slug, a);
      }),
    );
    const compareChanges = await compareChangesOf((cmp.files ?? []).map((f) => f.filename));
    const pr = await openPr();
    return {
      unpublished: cmp.ahead_by,
      compareChanges,
      diffUrl,
      changes: summarizeChanges(before, after),
      truncated: slugs.length > read.length,
      files: changed,
      ...(pr ? { pr: toPr(pr) } : {}),
    };
  }

  /** Chosen-track changes of the compare pages among the changed files. */
  async function compareChangesOf(changed: readonly string[]): Promise<CompareChange[]> {
    const slugs = changed
      .filter((f) => f.startsWith(COMPARE_DIR) && f.endsWith('.md'))
      .map((f) => f.slice(COMPARE_DIR.length, -'.md'.length))
      .filter((s) => !s.startsWith('_'))
      .slice(0, MAX_COMPARE_FILES);
    if (slugs.length === 0) return [];
    const before = new Map<string, string | undefined>();
    const after = new Map<string, string | undefined>();
    await Promise.all(
      slugs.map(async (slug) => {
        const path = `${COMPARE_DIR}${slug}.md`;
        const [b, a] = await Promise.all([fileText(path, MAIN), fileText(path, branch)]);
        before.set(slug, b);
        after.set(slug, a);
      }),
    );
    const subs = new Set<string>();
    for (const text of after.values()) {
      const meta = text === undefined ? null : readCompareMeta(text);
      if (meta) {
        subs.add(meta.subgenreA);
        subs.add(meta.subgenreB);
      }
    }
    const tracks = new Map<string, string>();
    await Promise.all(
      [...subs].map(async (s) => {
        const t = await fileText(`${TRACKS_DIR}${s}.yaml`, branch);
        if (t !== undefined) tracks.set(s, t);
      }),
    );
    return summarizeCompareChanges(before, after, tracks);
  }

  /** Required jobs of the newest CI run for `sha`. */
  async function jobsFor(sha: string): Promise<{ results: CheckResult[]; runUrl?: string }> {
    const runs = await gh.json<{ workflow_runs: RawRun[] }>(
      'GET',
      `/actions/runs?head_sha=${sha}&per_page=50`,
      'reading the workflow runs',
    );
    const ci = runs.workflow_runs
      .filter((r) => r.head_sha === sha && r.path.endsWith(CI_WORKFLOW_PATH))
      .sort((x, y) => y.id - x.id)[0];
    if (!ci) return { results: REQUIRED_JOBS.map((name) => ({ name, state: 'missing' as const })) };
    const { jobs } = await gh.json<{ jobs: RawJob[] }>(
      'GET',
      `/actions/runs/${ci.id}/jobs?per_page=50`,
      'reading the checks',
    );
    return {
      runUrl: ci.html_url,
      results: REQUIRED_JOBS.map((name) => {
        const job = jobs.find((j) => j.name === name);
        return {
          name,
          state: jobState(job),
          url: job?.html_url ?? ci.html_url,
        };
      }),
    };
  }

  async function checksOf(pr: RawPr): Promise<ChecksSummary> {
    const { results } = await jobsFor(pr.head.sha);
    const info = toPr(pr);
    const verdict = judge(results, info.mergeable);
    const failed = results.filter((c) => c.state === 'failure');
    const message =
      verdict !== 'blocked'
        ? undefined
        : info.mergeable === false
          ? undefined // filled in by the caller, which knows the files
          : `Not published: ${failed.map((c) => c.name).join(' and ')} failed.`;
    return { state: verdict, checks: results, pr: info, ...(message ? { message } : {}) };
  }

  return {
    state,

    /** The cheap one, for the bar. */
    async unpublished(): Promise<number> {
      return (await compare(gh, branch))?.ahead_by ?? 0;
    },

    /** Opens the PR from `curation` into `main`, or reuses the open one. */
    async open(): Promise<PublishState> {
      const s = await state();
      if (s.unpublished === 0) throw new CurateError(409, 'Nothing to publish.');
      if (s.pr) return s;
      const body = renderBody(s);
      const made = await gh.json<RawPr>('POST', '/pulls', 'opening the pull request', {
        title: `Curation ${today()}`,
        head: branch,
        base: MAIN,
        body,
      });
      return { ...s, pr: toPr(made) };
    },

    /** The state of the checks for the open PR's current head. */
    async checks(): Promise<ChecksSummary | null> {
      const pr = await openPr();
      if (!pr) return null;
      const out = await checksOf(pr);
      if (out.pr.mergeable === false) {
        const files = (await state()).files.filter((f) => f.startsWith(TRACKS_DIR));
        const list = files.length > 0 ? files.join(', ') : 'a track file';
        return { ...out, message: `Can't publish: conflict in ${list}. Ask Claude.` };
      }
      return out;
    },

    /**
     * Merges the open PR, but only if every required check of its current head is `success` and
     * GitHub says it can merge. Checked again here, whatever the screen thought a moment ago.
     */
    async merge(): Promise<MergeResult> {
      const summary = await this.checks();
      if (!summary) throw new CurateError(409, 'There is no open pull request to merge.');
      if (summary.state !== 'ready') {
        throw new CurateError(
          409,
          summary.message ??
            'Checks are not green yet. Nothing was merged; wait for ci and lighthouse to pass.',
        );
      }
      const res = await gh.call('PUT', `/pulls/${summary.pr.number}/merge`, {
        body: {
          merge_method: 'merge',
          // The head the checks were read for: if the branch moved since, GitHub refuses (409).
          sha: summary.pr.headSha,
        },
      });
      if (res.status === 405 || res.status === 409) {
        throw new CurateError(
          409,
          'GitHub refused the merge (the branch changed or is not mergeable). Reload and look again.',
        );
      }
      if (!res.ok) throw ghFailed('merging the pull request', res);
      const done = (await res.json()) as { sha: string };
      return { merged: true, sha: done.sha, deployUrl: await deployUrl(done.sha) };
    },

    /** Resets `curation` to `main`; refuses if the number of unpublished changes is not `expected`. */
    async discard(expected: number): Promise<void> {
      const n = (await compare(gh, branch))?.ahead_by ?? 0;
      if (n !== expected) {
        throw new CurateError(
          409,
          `The branch has ${n} unpublished change${n === 1 ? '' : 's'} now, not ${expected}. Nothing was discarded: reload and look again.`,
          'stale',
        );
      }
      const pr = await openPr();
      await resetBranch(gh, branch);
      if (pr) {
        await gh.call('PATCH', `/pulls/${pr.number}`, { body: { state: 'closed' } });
      }
    },
  };

  async function deployUrl(mergeSha: string): Promise<string> {
    const fallback = `https://github.com/${opts.repo}/actions/workflows/deploy.yml`;
    try {
      const runs = await gh.json<{ workflow_runs: RawRun[] }>(
        'GET',
        `/actions/runs?head_sha=${mergeSha}&event=push&per_page=20`,
        'finding the deploy run',
      );
      return (
        runs.workflow_runs.find((r) => r.path.endsWith(DEPLOY_WORKFLOW_PATH))?.html_url ?? fallback
      );
    } catch {
      return fallback;
    }
  }
}

export type Publisher = ReturnType<typeof createPublisher>;

/** The PR body: the summary in words, one block per subgenre. */
export function renderBody(
  s: Pick<PublishState, 'changes' | 'compareChanges' | 'unpublished' | 'diffUrl'>,
): string {
  const lines = [
    `Curation from the admin panel: ${s.unpublished} change${s.unpublished === 1 ? '' : 's'}.`,
    '',
  ];
  for (const c of s.changes) {
    lines.push(`### ${c.name}`);
    if (c.approved.length) lines.push(`- Approved: ${c.approved.map((t) => t.title).join(', ')}`);
    if (c.removed.length)
      lines.push(`- Removed from the ranking: ${c.removed.map((t) => t.title).join(', ')}`);
    for (const r of c.rankChanges) lines.push(`- Rank: ${r.title} ${r.from} → ${r.to}`);
    for (const m of c.movedIn) lines.push(`- Moved in from ${m.from}: ${m.title}`);
    for (const m of c.movedOut) lines.push(`- Moved out to ${m.to}: ${m.title}`);
    if (c.rejects) lines.push(`- New rejects: ${c.rejects}`);
    if (c.added) lines.push(`- Added by hand: ${c.added}`);
    lines.push('');
  }
  if (s.compareChanges.length > 0) {
    lines.push('### Compare pages');
    for (const c of s.compareChanges) lines.push(`- ${compareLine(c)}`);
    lines.push('');
  }
  lines.push(`Diff: ${s.diffUrl}`);
  return lines.join('\n');
}
