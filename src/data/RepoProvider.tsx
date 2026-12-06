/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isDemo } from './demo.ts';
import { createMemoryRepo } from './memoryRepo.ts';
import type { Repo, WhereClause } from './repo.ts';

const RepoContext = createContext<Repo | null>(null);

export function RepoProvider({ children, repo: provided }: { children: ReactNode; repo?: Repo }) {
  const localRepo = useMemo(() => provided ?? (isDemo ? createMemoryRepo() : null), [provided]);
  const [remoteRepo, setRemoteRepo] = useState<Repo | null>(null);
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => {
    if (localRepo) return;
    let active = true;
    void Promise.all([import('../firebase.ts'), import('./firestoreRepo.ts')])
      .then(([{ getFirebase }, { createFirestoreRepo }]) => {
        if (active) setRemoteRepo(createFirestoreRepo(getFirebase().db));
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause : new Error(String(cause)));
      });
    return () => {
      active = false;
    };
  }, [localRepo]);
  const repo = localRepo ?? remoteRepo;
  if (!repo)
    return error ? <p role="alert">Could not open data: {error.message}</p> : <p>Loading…</p>;
  return <RepoContext.Provider value={repo}>{children}</RepoContext.Provider>;
}

export function useRepo(): Repo {
  const repo = useContext(RepoContext);
  if (!repo) throw new Error('useRepo must be used inside <RepoProvider>');
  return repo;
}

export interface Loadable<T> {
  data: T;
  loading: boolean;
  error: Error | null;
}

interface State<T> {
  repo: Repo;
  key: string;
  data: T;
  error: Error | null;
}

export function useDoc<T>(path: string | null): Loadable<T | null> {
  const repo = useRepo();
  const [state, setState] = useState<State<T | null> | null>(null);
  useEffect(() => {
    if (path === null) return;
    let active = true;
    const off = repo.subscribeDoc<T>(
      path,
      (data) => active && setState({ repo, key: path, data, error: null }),
      (error) => active && setState({ repo, key: path, data: null, error }),
    );
    return () => {
      active = false;
      off();
    };
  }, [repo, path]);
  const ready = path !== null && state?.repo === repo && state.key === path;
  return {
    data: ready ? state.data : null,
    loading: path !== null && !ready,
    error: ready ? state.error : null,
  };
}

const NONE = {};

export function useCollection<T>(
  path: string | null,
  where?: WhereClause[],
): Loadable<Record<string, T>> {
  const repo = useRepo();
  const whereKey = JSON.stringify(where ?? []);
  const key = `${path}|${whereKey}`;
  // Keep the caller's original where value; the serialized key decides when it changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stableWhere = useMemo(() => where, [whereKey]);
  const [state, setState] = useState<State<Record<string, T>> | null>(null);
  useEffect(() => {
    if (path === null) return;
    let active = true;
    const off = repo.subscribeCollection<T>(
      path,
      (data) => active && setState({ repo, key, data, error: null }),
      { where: stableWhere },
      (error) => active && setState({ repo, key, data: NONE as Record<string, T>, error }),
    );
    return () => {
      active = false;
      off();
    };
  }, [repo, path, key, stableWhere]);
  const ready = path !== null && state?.repo === repo && state.key === key;
  return {
    data: ready ? state.data : (NONE as Record<string, T>),
    loading: path !== null && !ready,
    error: ready ? state.error : null,
  };
}
