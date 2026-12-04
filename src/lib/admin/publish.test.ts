import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { summarizeChanges } from './change-summary';
import { FakeGitHub, type FakeRun } from './github-fake';
import { createGitHubWriter } from './github-writer';
import { createPublisher, judge, jobState, type Publisher } from './publish';

const FIX = path.resolve(__dirname, '../../../tests/fixtures/curate');
const fix = (n: string) => readFileSync(path.join(FIX, `${n}.yaml`), 'utf8');
const P = (slug: string) => `content/tracks/${slug}.yaml`;

let gh: FakeGitHub;
let pub: Publisher;

const writer = () =>
  createGitHubWriter({
    repo: 'o/r',
    token: 'tok',
    branch: 'curation',
    fetch: gh.fetch as unknown as typeof fetch,
  });

const run = (over: Partial<FakeRun> & Pick<FakeRun, 'jobs'>): FakeRun => ({
  id: 100,
  name: 'CI',
  path: '.github/workflows/ci.yml',
  head_sha: gh.refs.get('curation') as string,
  event: 'pull_request',
  status: 'completed',
  conclusion: 'success',
  html_url: 'https://github.com/o/r/actions/runs/100',
  ...over,
});
const job = (name: string, status: string, conclusion: string | null) => ({
  name,
  status,
  conclusion,
  html_url: `https://github.com/o/r/actions/runs/100/job/${name}`,
});

beforeEach(async () => {
  gh = new FakeGitHub();
  gh.seedMain({
    [P('deep-house')]: fix('deep-house'),
    [P('tech-house')]: fix('tech-house'),
    [P('afro-house')]: fix('afro-house'),
  });
  pub = createPublisher({
    repo: 'o/r',
    token: 'tok',
    branch: 'curation',
    fetch: gh.fetch as unknown as typeof fetch,
    now: () => new Date('2026-12-04T10:00:00Z'),
  });
  await writer().act('deep-house', 'alpha-one', { type: 'approve' });
});

describe('publish state and PR', () => {
  it('counts unpublished commits and summarises them', async () => {
    await writer().act('deep-house', 'beta-two', { type: 'reject' });
    expect(await pub.unpublished()).toBe(2);
    const s = await pub.state();
    expect(s.unpublished).toBe(2);
    expect(s.diffUrl).toBe('https://github.com/o/r/compare/main...curation');
    expect(s.changes).toMatchObject([
      { slug: 'deep-house', approved: [{ id: 'alpha-one' }], rejects: 1 },
    ]);
  });

  it('opens a PR titled "Curation <date>" with the summary, and reuses it the second time', async () => {
    const first = await pub.open();
    expect(first.pr?.number).toBe(1);
    expect(gh.prs[0]?.title).toBe('Curation 2026-12-04');
    expect(gh.prs[0]?.body).toContain('Approved: Alpha One');
    const second = await pub.open();
    expect(second.pr?.number).toBe(1);
    expect(gh.prs).toHaveLength(1);
  });

  it('has nothing to open when everything is published', async () => {
    await pub.open();
    gh.runs = [
      run({ jobs: [job('ci', 'completed', 'success'), job('lighthouse', 'completed', 'success')] }),
    ];
    await pub.merge();
    await expect(pub.open()).rejects.toMatchObject({ status: 409 });
    expect(await pub.unpublished()).toBe(0);
  });
});

describe('merge only on green', () => {
  beforeEach(async () => {
    await pub.open();
  });
  const merged = () => gh.merges.length;

  const J = (ci: string, lh: string) => () => [
    run({
      jobs: [
        job('ci', ci === 'success' ? 'completed' : ci, ci === 'success' ? 'success' : null),
        job('lighthouse', lh === 'success' ? 'completed' : lh, lh === 'success' ? 'success' : null),
      ],
    }),
  ];
  it.each([
    ['no run yet (missing)', () => [] as FakeRun[]],
    ['lighthouse pending', J('success', 'in_progress')],
    ['ci queued', J('queued', 'success')],
    ['lighthouse job missing', () => [run({ jobs: [job('ci', 'completed', 'success')] })]],
  ])('refuses while %s', async (_n, runs) => {
    gh.runs = runs();
    expect((await pub.checks())?.state).toBe('waiting');
    await expect(pub.merge()).rejects.toMatchObject({ status: 409 });
    expect(merged()).toBe(0);
  });

  it('refuses on a failed check and says which, with a link', async () => {
    gh.runs = [
      run({ jobs: [job('ci', 'completed', 'success'), job('lighthouse', 'completed', 'failure')] }),
    ];
    const c = await pub.checks();
    expect(c?.state).toBe('blocked');
    expect(c?.message).toContain('lighthouse');
    expect(c?.checks.find((x) => x.name === 'lighthouse')?.url).toContain('lighthouse');
    await expect(pub.merge()).rejects.toMatchObject({ status: 409 });
    expect(merged()).toBe(0);
  });

  it('ignores a green run for another commit', async () => {
    gh.runs = [
      run({
        head_sha: 'f'.repeat(40),
        jobs: [job('ci', 'completed', 'success'), job('lighthouse', 'completed', 'success')],
      }),
    ];
    expect((await pub.checks())?.state).toBe('waiting');
    await expect(pub.merge()).rejects.toMatchObject({ status: 409 });
  });

  it('merges with a merge commit, pinned to the checked head, when ci and lighthouse succeed', async () => {
    gh.runs = [
      run({ jobs: [job('ci', 'completed', 'success'), job('lighthouse', 'completed', 'success')] }),
      run({
        id: 200,
        name: 'Deploy',
        path: '.github/workflows/deploy.yml',
        event: 'push',
        head_sha: 'unused',
        jobs: [],
        html_url: 'https://github.com/o/r/actions/runs/200',
      }),
    ];
    const head = gh.refs.get('curation');
    const out = await pub.merge();
    expect(gh.merges).toEqual([{ merge_method: 'merge', sha: head }]);
    expect(out.merged).toBe(true);
    expect(out.deployUrl).toBe('https://github.com/o/r/actions/workflows/deploy.yml');
    // The branch is now fully in main.
    expect(await pub.unpublished()).toBe(0);
  });

  it('says plainly when the PR conflicts, naming the files, and does not merge', async () => {
    gh.runs = [
      run({ jobs: [job('ci', 'completed', 'success'), job('lighthouse', 'completed', 'success')] }),
    ];
    (gh.prs[0] as { mergeable: boolean | null }).mergeable = false;
    const c = await pub.checks();
    expect(c?.state).toBe('blocked');
    expect(c?.message).toBe(
      "Can't publish: conflict in content/tracks/deep-house.yaml. Ask Claude.",
    );
    await expect(pub.merge()).rejects.toMatchObject({ status: 409 });
    expect(merged()).toBe(0);
  });

  it('waits while GitHub is still computing mergeability', async () => {
    gh.runs = [
      run({ jobs: [job('ci', 'completed', 'success'), job('lighthouse', 'completed', 'success')] }),
    ];
    (gh.prs[0] as { mergeable: boolean | null }).mergeable = null;
    expect((await pub.checks())?.state).toBe('waiting');
  });
});

describe('judge and jobState', () => {
  it('only success counts; cancelled and skipped block', () => {
    expect(jobState({ status: 'completed', conclusion: 'success' })).toBe('success');
    expect(jobState({ status: 'completed', conclusion: 'cancelled' })).toBe('failure');
    expect(jobState({ status: 'completed', conclusion: 'skipped' })).toBe('failure');
    expect(jobState({ status: 'in_progress', conclusion: null })).toBe('pending');
    expect(jobState(undefined)).toBe('missing');
    const ok = [
      { name: 'ci', state: 'success' as const },
      { name: 'lighthouse', state: 'success' as const },
    ];
    expect(judge(ok, true)).toBe('ready');
    expect(judge(ok, null)).toBe('waiting');
    expect(judge([...ok.slice(0, 1), { name: 'lighthouse', state: 'missing' }], true)).toBe(
      'waiting',
    );
  });
});

describe('discard', () => {
  it('resets curation to main after the count matches, and closes the open PR', async () => {
    await pub.open();
    await expect(pub.discard(5)).rejects.toMatchObject({ status: 409 });
    expect(await pub.unpublished()).toBe(1);
    await pub.discard(1);
    expect(gh.refs.get('curation')).toBe(gh.refs.get('main'));
    expect(gh.prs[0]?.state).toBe('closed');
  });
});

describe('summarizeChanges', () => {
  it('reports approved, removed, rank changes in the top 10, moves and rejects', () => {
    const deep = fix('deep-house');
    // Approve alpha-one in deep-house; move gamma-three from deep-house into afro-house.
    const before = new Map([
      ['deep-house', deep],
      ['afro-house', fix('afro-house')],
    ]);
    const afterDeep = deep
      .replace(
        /(id: alpha-one[\s\S]*?)labels: \[\]\n(\s+)status: candidate/,
        '$1labels: []\n$2status: approved',
      )
      .replace(/(id: epsilon-five[\s\S]*?status: )rejected/, '$1rejected');
    const gamma = /( {2}- id: gamma-three\n[\s\S]*?)(?= {2}- id: epsilon-five)/.exec(
      deep,
    )?.[1] as string;
    const afterDeepNoGamma = afterDeep.replace(gamma, '');
    const afterAfro = fix('afro-house').trimEnd() + '\n' + gamma;
    const res = summarizeChanges(
      before,
      new Map([
        ['deep-house', afterDeepNoGamma],
        ['afro-house', afterAfro],
      ]),
    );
    const deepRow = res.find((r) => r.slug === 'deep-house');
    const afroRow = res.find((r) => r.slug === 'afro-house');
    expect(deepRow?.approved.map((t) => t.id)).toEqual(['alpha-one']);
    expect(deepRow?.movedOut).toMatchObject([{ id: 'gamma-three', to: 'afro-house' }]);
    expect(afroRow?.movedIn).toMatchObject([{ id: 'gamma-three', from: 'deep-house' }]);
  });

  it('reports rank changes inside the top 10, new rejects and removals from the ranking', () => {
    const tech = fix('tech-house');
    const lines = tech.split('\n');
    const start = (id: string) => lines.findIndex((l) => l.includes(`- id: ${id}`));
    const block = (id: string) => {
      const s = start(id);
      let e = s + 1;
      while (e < lines.length && !/^ {2}- id:/.test(lines[e] as string)) e++;
      return lines.slice(s, e).join('\n') + '\n';
    };
    // swap tech-01 and tech-02 → both change rank; reject tech-12; candidate tech-11 → rejected
    const swapped = tech.replace(
      block('tech-01') + block('tech-02'),
      block('tech-02') + block('tech-01'),
    );
    expect(swapped).not.toBe(tech);
    const after = swapped
      .replace(block('tech-12'), block('tech-12').replace('status: approved', 'status: rejected'))
      .replace(
        block('tech-candidate'),
        block('tech-candidate').replace('status: candidate', 'status: rejected'),
      );
    const res = summarizeChanges(new Map([['tech-house', tech]]), new Map([['tech-house', after]]));
    expect(res).toHaveLength(1);
    const r = res[0];
    expect(r?.rankChanges.map((c) => [c.id, c.from, c.to]).sort()).toEqual([
      ['tech-01', 1, 2],
      ['tech-02', 2, 1],
    ]);
    expect(r?.removed.map((t) => t.id)).toEqual(['tech-12']);
    expect(r?.rejects).toBe(2);
    expect(r?.approved).toEqual([]);
  });

  it('shows nothing for a rank shift caused only by a removal, or a change below the top 10', () => {
    const tech = fix('tech-house');
    const after = tech.replace(/(id: tech-01\n[\s\S]*?status: )approved/, '$1candidate');
    const res = summarizeChanges(new Map([['tech-house', tech]]), new Map([['tech-house', after]]));
    expect(res[0]?.removed.map((t) => t.id)).toEqual(['tech-01']);
    // The others moved up one place only because tech-01 left: positions among the common ones are unchanged.
    expect(res[0]?.rankChanges).toEqual([]);
  });
});
