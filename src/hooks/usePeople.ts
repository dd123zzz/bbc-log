import { useEffect, useMemo, useRef, useState } from 'react';
import { useDoc, useRepo } from '../data/RepoProvider.tsx';
import { peopleWithGrants } from '../lib/access/grants.ts';
import { ensureSelf, savePeopleOps } from '../lib/writes/settings.ts';
import { DEFAULT_SETTINGS, type Settings } from '../types.ts';
import { useUid } from './useBags.ts';
import { makeUsageCtx } from './useUsage.ts';

export function usePeople() {
  const uid = useUid();
  const { data, loading, error } = useDoc<Settings>('users/' + uid);
  const settings = useMemo(() => peopleWithGrants({ ...DEFAULT_SETTINGS, ...data }), [data]);
  return { settings, loading, error };
}

export function usePeopleSetup(initialize = true) {
  const uid = useUid();
  const repo = useRepo();
  const { settings, loading, error } = usePeople();
  const attempted = useRef<Settings | null>(null);
  const [failure, setFailure] = useState<string | null>(null);

  useEffect(() => {
    if (!initialize || loading || error || settings.selfId || attempted.current === settings)
      return;
    attempted.current = settings;
    void Promise.resolve()
      .then(() => {
        const ready = ensureSelf(settings, makeUsageCtx(uid).newId);
        return repo.commit(savePeopleOps(uid, ready.people, ready.selfId, ready.accessRevision));
      })
      .catch((cause: unknown) => {
        setFailure(cause instanceof Error ? cause.message : 'Could not set up People');
      });
  }, [uid, repo, settings, loading, error, initialize]);

  return {
    settings,
    loading: loading || (initialize && !settings.selfId && !error && !failure),
    error: error?.message ?? failure,
  };
}
