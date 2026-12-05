// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryRepo } from './memoryRepo.ts';
import { RepoProvider, useCollection, type Loadable } from './RepoProvider.tsx';
import type { Repo, WhereClause } from './repo.ts';

afterEach(cleanup);

const mk = () => createMemoryRepo({ storage: null });

function Probe({
  path,
  where,
  onValue,
}: {
  path: string;
  where?: WhereClause[];
  onValue: (v: Loadable<Record<string, unknown>>) => void;
}) {
  onValue(useCollection(path, where));
  return null;
}

describe('RepoProvider hooks', () => {
  it('resets loading when the repo instance changes', async () => {
    const a = mk();
    const b = mk();
    await a.commit([{ kind: 'set', path: 'c/1', data: { n: 1 } }]);
    const out = { current: null as Loadable<Record<string, unknown>> | null };
    const view = render(
      <RepoProvider repo={a}>
        <Probe path="c" onValue={(v) => (out.current = v)} />
      </RepoProvider>,
    );
    expect(out.current?.loading).toBe(false);
    expect(Object.keys(out.current!.data)).toEqual(['1']);
    // A repo whose subscription never delivers: stale data must not leak through.
    const silent: Repo = { ...b, subscribeCollection: () => () => {} };
    view.rerender(
      <RepoProvider repo={silent}>
        <Probe path="c" onValue={(v) => (out.current = v)} />
      </RepoProvider>,
    );
    expect(out.current?.loading).toBe(true);
    expect(out.current?.data).toEqual({});
  });

  it('subscribes with the original where value and no setState after unmount', async () => {
    const repo = mk();
    const spy = vi.spyOn(repo, 'subscribeCollection');
    const where: WhereClause[] = [['kind', '==', 'a']];
    const out = { current: null as Loadable<Record<string, unknown>> | null };
    const view = render(
      <RepoProvider repo={repo}>
        <Probe path="c" where={where} onValue={(v) => (out.current = v)} />
      </RepoProvider>,
    );
    expect(spy.mock.calls[0][2]?.where).toBe(where);
    // Equal-but-new where array must not resubscribe.
    view.rerender(
      <RepoProvider repo={repo}>
        <Probe path="c" where={[['kind', '==', 'a']]} onValue={(v) => (out.current = v)} />
      </RepoProvider>,
    );
    expect(spy).toHaveBeenCalledTimes(1);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    view.unmount();
    await act(async () => {
      await repo.commit([{ kind: 'set', path: 'c/1', data: { kind: 'a' } }]);
    });
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });
});
