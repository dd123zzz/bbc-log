import { useRef, useState } from 'react';
import { useRepo } from '../data/RepoProvider.tsx';
import type { WriteOp } from '../data/repo.ts';
import { useUid } from './useBags.ts';
import { makeUsageCtx } from './useUsage.ts';

export function usePaymentCommit() {
  const repo = useRepo();
  const uid = useUid();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function commit(
    build: (ctx: ReturnType<typeof makeUsageCtx>) => WriteOp[],
    onSaved: () => void,
  ) {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await repo.commit(build(makeUsageCtx(uid)));
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save payment');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return { commit, pending, error, clearError: () => setError(null) };
}
