/**
 * An in-memory GitHub for the admin tests (P-01b): enough of the REST API to run the writer and
 * the publisher against real git-like state (blobs, trees, commits, refs, compare) with no
 * network. Tests only; nothing in the app imports it.
 *
 * Trees are flat `path → blob sha` maps, which is all the code under test needs.
 */
import { createHash } from 'node:crypto';

type Tree = Map<string, string>;
interface Commit {
  tree: string;
  parents: string[];
  message: string;
}

export interface FakePr {
  number: number;
  state: 'open' | 'closed';
  merged: boolean;
  title: string;
  body: string;
  /** `null` while GitHub is still working it out. */
  mergeable: boolean | null;
  html_url: string;
}
export interface FakeJob {
  name: string;
  status: string;
  conclusion: string | null;
  html_url?: string;
}
export interface FakeRun {
  id: number;
  name: string;
  path: string;
  head_sha: string;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  jobs: FakeJob[];
}

const sha1 = (s: string) => createHash('sha1').update(s).digest('hex');
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const notFound = () => json({ message: 'Not Found' }, 404);

export class FakeGitHub {
  blobs = new Map<string, string>();
  trees = new Map<string, Tree>();
  commits = new Map<string, Commit>();
  refs = new Map<string, string>();
  prs: FakePr[] = [];
  runs: FakeRun[] = [];
  /** Every request as `METHOD /path`, and its parsed body for writes. */
  log: { call: string; body?: unknown }[] = [];
  /** Merge calls' bodies, for asserting `merge_method`. */
  merges: Record<string, unknown>[] = [];
  /** Called right before a ref update; a test can commit concurrently here to lose the race. */
  beforeRefUpdate: (() => void) | undefined;
  /** Refuse every ref update with 422 while the branch does not move (a non-race failure). */
  refuseRefUpdates = false;
  /** The head sha of PRs is the head of `curation` at the time they are read. */

  constructor(readonly repo = 'o/r') {}

  blob(text: string): string {
    const sha = sha1(`blob ${text.length}\0${text}`);
    this.blobs.set(sha, text);
    return sha;
  }

  tree(entries: Tree): string {
    const sha = sha1('tree ' + JSON.stringify([...entries].sort()));
    this.trees.set(sha, entries);
    return sha;
  }

  commit(tree: Tree, parents: string[], message: string): string {
    const t = this.tree(tree);
    const sha = sha1(`commit ${t} ${parents.join(',')} ${message} ${this.commits.size}`);
    this.commits.set(sha, { tree: t, parents, message });
    return sha;
  }

  /** Creates `main` with these files (path → text). */
  seedMain(files: Record<string, string>): string {
    const tree: Tree = new Map(Object.entries(files).map(([p, t]) => [p, this.blob(t)]));
    const sha = this.commit(tree, [], 'init');
    this.refs.set('main', sha);
    return sha;
  }

  treeOf(commitSha: string): Tree {
    const c = this.commits.get(commitSha);
    return new Map(c ? (this.trees.get(c.tree) ?? []) : []);
  }

  /** File text at a branch (or commit sha). */
  read(ref: string, path: string): string | undefined {
    const sha = this.refs.get(ref) ?? ref;
    const blob = this.treeOf(sha).get(path);
    return blob === undefined ? undefined : this.blobs.get(blob);
  }

  /** Commits reachable from `sha`. */
  private reach(sha: string | undefined): Set<string> {
    const seen = new Set<string>();
    const stack = sha ? [sha] : [];
    while (stack.length > 0) {
      const s = stack.pop() as string;
      if (seen.has(s)) continue;
      seen.add(s);
      stack.push(...(this.commits.get(s)?.parents ?? []));
    }
    return seen;
  }

  /** Makes a commit on a branch changing some files; returns its sha. */
  commitOn(branch: string, files: Record<string, string>, message = 'test'): string {
    const head = this.refs.get(branch) as string;
    const tree = this.treeOf(head);
    for (const [p, t] of Object.entries(files)) tree.set(p, this.blob(t));
    const sha = this.commit(tree, [head], message);
    this.refs.set(branch, sha);
    return sha;
  }

  count(prefix: string): number {
    return this.log.filter((l) => l.call.startsWith(prefix)).length;
  }

  fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    const prefix = `/repos/${this.repo}`;
    if (!url.pathname.startsWith(prefix)) return notFound();
    const path = decodeURIComponent(url.pathname.slice(prefix.length));
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    this.log.push({ call: `${method} ${path}`, ...(body === undefined ? {} : { body }) });
    let m: RegExpExecArray | null;

    if (method === 'GET' && path === '') return json({});

    if ((m = /^\/git\/ref\/heads\/(.+)$/.exec(path))) {
      const sha = this.refs.get(m[1] as string);
      return sha ? json({ object: { sha } }) : notFound();
    }
    if (method === 'POST' && path === '/git/refs') {
      const name = String(body.ref).replace('refs/heads/', '');
      if (this.refs.has(name)) return json({ message: 'exists' }, 422);
      // git cannot hold `a` and `a/b` at once.
      if ([...this.refs.keys()].some((r) => r.startsWith(`${name}/`))) {
        return json({ message: 'Reference update failed' }, 422);
      }
      this.refs.set(name, body.sha);
      return json({}, 201);
    }
    if (method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
      const name = m[1] as string;
      this.beforeRefUpdate?.();
      const cur = this.refs.get(name);
      if (!cur) return notFound();
      if (this.refuseRefUpdates) return json({ message: 'Reference update failed' }, 422);
      if (!body.force && !this.reach(body.sha).has(cur)) {
        return json({ message: 'Update is not a fast forward' }, 422);
      }
      this.refs.set(name, body.sha);
      return json({});
    }
    if (method === 'GET' && (m = /^\/compare\/main\.\.\.(.+)$/.exec(path))) {
      const head = this.refs.get(m[1] as string);
      const main = this.refs.get('main');
      if (!head || !main) return notFound();
      const inMain = this.reach(main);
      const inHead = this.reach(head);
      const a = this.treeOf(main);
      const b = this.treeOf(head);
      const files = [...new Set([...a.keys(), ...b.keys()])]
        .filter((p) => a.get(p) !== b.get(p))
        .map((p) => ({ filename: p, status: a.has(p) ? 'modified' : 'added' }));
      return json({
        ahead_by: [...inHead].filter((c) => !inMain.has(c)).length,
        behind_by: [...inMain].filter((c) => !inHead.has(c)).length,
        html_url: `https://github.com/${this.repo}/compare/main...${m[1]}`,
        files,
      });
    }
    if (method === 'GET' && (m = /^\/git\/trees\/([^:]+):(.*)$/.exec(path))) {
      const sha = this.refs.get(m[1] as string) ?? (m[1] as string);
      if (!this.commits.has(sha)) return notFound();
      const dir = `${m[2]}/`;
      const tree = [...this.treeOf(sha)]
        .filter(([p]) => p.startsWith(dir) && !p.slice(dir.length).includes('/'))
        .map(([p, s]) => ({ path: p.slice(dir.length), type: 'blob', sha: s }));
      return tree.length > 0 ? json({ tree }) : notFound();
    }
    if (method === 'POST' && path === '/git/trees') {
      const tree = this.trees.get(body.base_tree);
      const next: Tree = new Map(tree ?? []);
      for (const e of body.tree) next.set(e.path, e.sha);
      return json({ sha: this.tree(next) }, 201);
    }
    if (method === 'GET' && (m = /^\/git\/blobs\/(.+)$/.exec(path))) {
      const t = this.blobs.get(m[1] as string);
      return t === undefined ? notFound() : new Response(t);
    }
    if (method === 'POST' && path === '/git/blobs')
      return json({ sha: this.blob(body.content) }, 201);
    if (method === 'GET' && (m = /^\/git\/commits\/(.+)$/.exec(path))) {
      const c = this.commits.get(m[1] as string);
      return c ? json({ sha: m[1], tree: { sha: c.tree } }) : notFound();
    }
    if (method === 'POST' && path === '/git/commits') {
      const tree = this.trees.get(body.tree) as Tree;
      return json({ sha: this.commit(tree, body.parents, body.message) }, 201);
    }
    if (method === 'GET' && (m = /^\/contents\/(.+)$/.exec(path))) {
      const t = this.read(url.searchParams.get('ref') ?? 'main', m[1] as string);
      return t === undefined ? notFound() : new Response(t);
    }

    // ---- pull requests and workflow runs
    if (method === 'GET' && path === '/pulls') {
      const state = url.searchParams.get('state') ?? 'open';
      return json(this.prs.filter((p) => p.state === state).map((p) => this.prView(p)));
    }
    if (method === 'POST' && path === '/pulls') {
      const pr: FakePr = {
        number: this.prs.length + 1,
        state: 'open',
        merged: false,
        title: body.title,
        body: body.body,
        mergeable: true,
        html_url: `https://github.com/${this.repo}/pull/${this.prs.length + 1}`,
      };
      this.prs.push(pr);
      return json(this.prView(pr), 201);
    }
    if ((m = /^\/pulls\/(\d+)(\/merge)?$/.exec(path))) {
      const pr = this.prs.find((p) => p.number === Number(m?.[1]));
      if (!pr) return notFound();
      if (method === 'GET') return json(this.prView(pr));
      if (method === 'PATCH') {
        if (body.state) pr.state = body.state;
        return json(this.prView(pr));
      }
      if (method === 'PUT' && m[2]) {
        this.merges.push(body);
        const head = this.refs.get('curation') as string;
        if (body.sha && body.sha !== head)
          return json({ message: 'Head branch was modified' }, 409);
        const main = this.refs.get('main') as string;
        const merged = this.commit(this.treeOf(head), [main, head], 'Merge pull request');
        this.refs.set('main', merged);
        pr.state = 'closed';
        pr.merged = true;
        return json({ merged: true, sha: merged });
      }
    }
    if (method === 'GET' && path === '/actions/runs') {
      const sha = url.searchParams.get('head_sha');
      const runs = this.runs.filter((r) => !sha || r.head_sha === sha);
      return json({ workflow_runs: runs.map(({ jobs: _j, ...r }) => r) });
    }
    if (method === 'GET' && (m = /^\/actions\/runs\/(\d+)\/jobs$/.exec(path))) {
      const run = this.runs.find((r) => r.id === Number(m?.[1]));
      return run ? json({ jobs: run.jobs }) : notFound();
    }
    return json({ message: `fake GitHub: no route for ${method} ${path}` }, 404);
  };

  private prView(p: FakePr) {
    return {
      ...p,
      head: { sha: this.refs.get('curation'), ref: 'curation' },
      mergeable_state: p.mergeable === false ? 'dirty' : 'clean',
    };
  }
}
