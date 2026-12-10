import { useCallback, useEffect, useRef, useState } from 'react';
import type { SubgenreChange } from '../../lib/admin/change-summary';
import { compareLine, type CompareChange } from '../../lib/admin/compare-line';
import { readJson } from '../../lib/admin/http';
import { ADMIN_CHANGED_EVENT } from './UnpublishedBar';

const API = '/api/admin/publish';
const POLL_MS = 15_000;

interface Pr {
  number: number;
  url: string;
  headSha: string;
}
interface State {
  unpublished: number;
  diffUrl: string;
  changes: SubgenreChange[];
  compareChanges?: CompareChange[];
  truncated: boolean;
  pr?: Pr;
}
interface Check {
  name: string;
  state: 'success' | 'pending' | 'failure' | 'missing';
  url?: string;
}
interface Checks {
  state: 'waiting' | 'blocked' | 'ready';
  checks: Check[];
  pr: Pr;
  message?: string;
}

type Phase =
  | { kind: 'loading' }
  | { kind: 'idle'; state: State }
  | { kind: 'watching'; state: State; checks: Checks | null }
  | { kind: 'published'; deployUrl: string }
  | { kind: 'error'; message: string };

const STATE_WORD: Record<Check['state'], string> = {
  success: '✓ passed',
  pending: '… running',
  failure: '✗ failed',
  missing: '… not started',
};

async function call<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    ...(body === undefined
      ? { headers: { Accept: 'application/json' } }
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(body),
        }),
  });
  const data = await readJson<{ error?: string } & T>(res);
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** `/admin/publish/`: what changed, Publish, the checks of the pull request, and Discard. */
export default function PublishScreen() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const merging = useRef(false);

  const load = useCallback(async () => {
    try {
      const state = await call<State>(API);
      setPhase(state.pr ? { kind: 'watching', state, checks: null } : { kind: 'idle', state });
    } catch (e) {
      setPhase({ kind: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // While a PR is open and this screen is: look at its checks every 15 s; merge once when green.
  const watching = phase.kind === 'watching';
  useEffect(() => {
    if (!watching) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const { checks } = await call<{ checks: Checks | null }>(`${API}/checks`);
        if (stop) return;
        if (!checks) {
          await load(); // the PR is gone (merged elsewhere, or closed)
          return;
        }
        setPhase((p) => (p.kind === 'watching' ? { ...p, checks } : p));
        if (checks.state === 'ready' && !merging.current) {
          merging.current = true;
          const done = await call<{ deployUrl: string }>(`${API}/merge`, {});
          if (stop) return;
          window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
          setPhase({ kind: 'published', deployUrl: done.deployUrl });
          return;
        }
      } catch (e) {
        merging.current = false;
        if (!stop) setNotice(e instanceof Error ? e.message : String(e));
      }
      if (!stop) timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [watching, load]);

  async function publish() {
    setBusy(true);
    setNotice(null);
    try {
      const state = await call<State>(API, {});
      setPhase({ kind: 'watching', state, checks: null });
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function discard(n: number) {
    setBusy(true);
    setNotice(null);
    try {
      await call(`${API}/discard`, { expected: n });
      setConfirming(false);
      window.dispatchEvent(new Event(ADMIN_CHANGED_EVENT));
      await load();
      setNotice(`Discarded ${plural(n, 'unpublished change')}.`);
    } catch (e) {
      setNotice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (phase.kind === 'loading') return <p className="mt-6 text-text-muted">Loading…</p>;
  if (phase.kind === 'error') {
    return (
      <div role="alert" className="mt-6 text-danger">
        <p>Could not read what changed: {phase.message}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="ml-3 min-h-11 rounded-md border border-border px-4 font-semibold"
        >
          Try again
        </button>
      </div>
    );
  }
  if (phase.kind === 'published') {
    return (
      <div className="mt-6" data-testid="publish-done">
        <p role="status" className="text-xl font-semibold">
          Published. Live in about 5 minutes.
        </p>
        <p className="mt-2">
          <a href={phase.deployUrl} className="underline">
            Follow the deploy on GitHub
          </a>
        </p>
      </div>
    );
  }

  const { state } = phase;
  const checks = phase.kind === 'watching' ? phase.checks : null;

  return (
    <div className="mt-6">
      {notice ? (
        <p role="status" data-testid="publish-notice" className="mb-4 font-semibold">
          {notice}
        </p>
      ) : null}

      {state.unpublished === 0 ? (
        <p data-testid="publish-empty">Nothing to publish: the site already has every change.</p>
      ) : (
        <>
          <p className="font-semibold" data-testid="publish-count">
            {plural(state.unpublished, 'unpublished change')}
          </p>
          <ul className="mt-4 space-y-4" data-testid="publish-summary">
            {state.changes.map((c) => (
              <li key={c.slug}>
                <h2 className="text-lg font-bold">{c.name}</h2>
                <ul className="mt-1 list-disc pl-5">
                  {c.approved.length > 0 ? (
                    <li>Approved: {c.approved.map((t) => t.title).join(', ')}</li>
                  ) : null}
                  {c.removed.length > 0 ? (
                    <li>Removed from the ranking: {c.removed.map((t) => t.title).join(', ')}</li>
                  ) : null}
                  {c.rankChanges.map((r) => (
                    <li key={r.id}>
                      Rank: {r.title} {r.from} → {r.to}
                    </li>
                  ))}
                  {c.movedIn.map((m) => (
                    <li key={m.id}>
                      Moved in from {m.from}: {m.title}
                    </li>
                  ))}
                  {c.movedOut.map((m) => (
                    <li key={m.id}>
                      Moved out to {m.to}: {m.title}
                    </li>
                  ))}
                  {c.rejects > 0 ? <li>New rejects: {c.rejects}</li> : null}
                  {c.added > 0 ? <li>Added by hand: {c.added}</li> : null}
                </ul>
              </li>
            ))}
          </ul>
          {state.compareChanges && state.compareChanges.length > 0 ? (
            <div className="mt-4" data-testid="publish-compare">
              <h2 className="text-lg font-bold">Compare pages</h2>
              <ul className="mt-1 list-disc pl-5">
                {state.compareChanges.map((c) => (
                  <li key={`${c.slug}-${c.side}`}>{compareLine(c)}</li>
                ))}
              </ul>
            </div>
          ) : null}
          {state.truncated ? (
            <p className="mt-2 text-text-muted">More files changed than are listed here.</p>
          ) : null}
          <p className="mt-4">
            <a href={state.diffUrl} className="underline">
              See the full diff on GitHub
            </a>
          </p>
        </>
      )}

      {phase.kind === 'watching' ? (
        <section aria-labelledby="checks-h" className="mt-6" data-testid="publish-checks">
          <h2 id="checks-h" className="text-lg font-bold">
            {checks?.state === 'blocked' ? 'Not published' : 'Waiting for checks'}
          </h2>
          <p className="mt-1 text-text-muted">
            Publishing merges by itself once ci and lighthouse pass. Keep this screen open;{' '}
            <a href={state.pr?.url ?? checks?.pr.url} className="underline">
              pull request #{state.pr?.number ?? checks?.pr.number}
            </a>
            .
          </p>
          {checks?.message ? (
            <p role="alert" className="mt-2 font-semibold text-danger">
              {checks.message}
            </p>
          ) : null}
          <ul className="mt-2">
            {(checks?.checks ?? []).map((c) => (
              <li key={c.name} data-testid={`check-${c.name}`}>
                <span className="font-semibold">{c.name}</span>: {STATE_WORD[c.state]}
                {c.state === 'failure' && c.url ? (
                  <>
                    {' '}
                    <a href={c.url} className="underline">
                      See why
                    </a>
                  </>
                ) : null}
              </li>
            ))}
            {checks === null ? <li className="text-text-muted">Looking at the checks…</li> : null}
          </ul>
        </section>
      ) : null}

      {state.unpublished > 0 ? (
        <div className="mt-6 flex flex-wrap gap-3">
          {phase.kind === 'idle' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void publish()}
              className="min-h-11 rounded-md border-2 border-accent px-4 py-2 font-semibold"
            >
              Publish
            </button>
          ) : null}
          {confirming ? (
            <div role="group" aria-label="Confirm discard" className="flex flex-wrap gap-3">
              <p className="w-full font-semibold">
                Discard {plural(state.unpublished, 'unpublished change')}? This cannot be undone.
              </p>
              <button
                type="button"
                disabled={busy}
                onClick={() => void discard(state.unpublished)}
                className="min-h-11 rounded-md border-2 border-danger px-4 py-2 font-semibold"
              >
                Yes, discard {state.unpublished}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                className="min-h-11 rounded-md border border-border px-4 py-2"
              >
                Keep them
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirming(true)}
              className="min-h-11 rounded-md border border-border px-4 py-2"
            >
              Discard unpublished changes
            </button>
          )}
        </div>
      ) : null}
    </div>
  );
}
