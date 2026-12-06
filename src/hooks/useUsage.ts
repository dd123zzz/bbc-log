import { useCallback } from 'react';
import { useDoc, useRepo } from '../data/RepoProvider.tsx';
import type { WriteOp } from '../data/repo.ts';
import { monthKeyOf } from '../lib/dates/index.ts';
import { dateKeyInZone } from '../lib/shelf/index.ts';
import type { UsageCtx } from '../lib/writes/usage.ts';
import { logPath } from '../lib/writes/paths.ts';
import type { MonthLog } from '../types.ts';
import { useToday } from './useToday.ts';
import { useUid } from './useBags.ts';

const realClock = (): Date => new Date();
const APP_TZ = 'America/Los_Angeles';

const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Builds the context at the moment of commit, so `today` and the month are never stale. */
export function makeUsageCtx(
  uid: string,
  now: Date = new Date(),
  makeId: () => string = newId,
): UsageCtx {
  return { uid, today: dateKeyInZone(now, APP_TZ), nowIso: now.toISOString(), newId: makeId };
}

/**
 * Runs one usage action as ONE batch. The builder runs synchronously (so validation errors come back
 * inline); the commit is then fired optimistically and a late failure goes to onAsyncError.
 * `onSettled` fires when the commit finishes (success or failure).
 */
export function useUsage({ clock = realClock, append = true } = {}): {
  today: string;
  apply: (
    build: (ctx: UsageCtx) => WriteOp[],
    onAsyncError?: (message: string) => void,
    onSettled?: () => void,
  ) => string | null;
} {
  const repo = useRepo();
  const uid = useUid();
  const today = useToday();
  const month = monthKeyOf(today);
  const { data: log } = useDoc<MonthLog>(append ? logPath(uid, month) : null);
  const apply = useCallback(
    (
      build: (ctx: UsageCtx) => WriteOp[],
      onAsyncError?: (message: string) => void,
      onSettled?: () => void,
    ) => {
      let ops: WriteOp[];
      try {
        const ctx = makeUsageCtx(uid, clock());
        if (log && monthKeyOf(ctx.today) === month) ctx.monthEntryCount = log.entries.length;
        ops = build(ctx);
      } catch (e) {
        return e instanceof Error ? e.message : 'Something went wrong';
      }
      if (ops.length > 0) {
        repo
          .commit(ops)
          .catch((e: unknown) => {
            onAsyncError?.(e instanceof Error ? e.message : 'Save failed');
          })
          .finally(() => onSettled?.());
      } else onSettled?.();
      return null;
    },
    [repo, uid, clock, log, month],
  );
  return { today, apply };
}
