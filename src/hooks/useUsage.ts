import { useCallback } from 'react';
import { useRepo } from '../data/RepoProvider.tsx';
import type { WriteOp } from '../data/repo.ts';
import type { UsageCtx } from '../lib/writes/usage.ts';
import { useToday } from './useToday.ts';
import { useUid } from './useBags.ts';

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/**
 * Runs one usage action as ONE batch. The builder runs synchronously (so validation errors come back
 * inline); the commit is then fired optimistically and a late failure goes to onAsyncError.
 */
export function useUsage(): {
  today: string;
  apply: (
    build: (ctx: UsageCtx) => WriteOp[],
    onAsyncError?: (message: string) => void,
  ) => string | null;
} {
  const repo = useRepo();
  const uid = useUid();
  const today = useToday();
  const apply = useCallback(
    (build: (ctx: UsageCtx) => WriteOp[], onAsyncError?: (message: string) => void) => {
      let ops: WriteOp[];
      try {
        ops = build({ uid, today, nowIso: new Date().toISOString(), newId });
      } catch (e) {
        return e instanceof Error ? e.message : 'Something went wrong';
      }
      if (ops.length > 0) {
        repo.commit(ops).catch((e: unknown) => {
          onAsyncError?.(e instanceof Error ? e.message : 'Save failed');
        });
      }
      return null;
    },
    [repo, uid, today],
  );
  return { today, apply };
}
