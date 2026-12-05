import type { WriteOp } from '../../data/repo.ts';
import type { Bag } from '../../types.ts';
import { bagPath } from './paths.ts';

/**
 * The only multi-batch action: an import can exceed Firestore's 500-op batch limit, so it is
 * chunked (default 450 for headroom). Each chunk is committed as its own batch; set (no merge)
 * makes re-running an import idempotent.
 */
export function importBatches(
  uid: string,
  bags: Bag[],
  opts: { maxOps?: number } = {},
): WriteOp[][] {
  const max = Math.max(1, opts.maxOps ?? 450);
  const ops: WriteOp[] = bags.map((bag) => ({
    kind: 'set',
    path: bagPath(uid, bag.id),
    data: bag as unknown as Record<string, unknown>,
  }));
  const out: WriteOp[][] = [];
  for (let i = 0; i < ops.length; i += max) out.push(ops.slice(i, i + max));
  return out;
}

/**
 * Decide which parsed bags to write. By default bags whose id already exists in the app are
 * skipped (a re-import would erase usage logged in the app); `replace` overwrites them.
 */
export function planImport(
  bags: Bag[],
  existingIds: Iterable<string>,
  opts: { replace?: boolean } = {},
): { toWrite: Bag[]; skipped: Bag[] } {
  const existing = new Set(existingIds);
  if (opts.replace === true) return { toWrite: bags, skipped: [] };
  const toWrite: Bag[] = [];
  const skipped: Bag[] = [];
  for (const b of bags) (existing.has(b.id) ? skipped : toWrite).push(b);
  return { toWrite, skipped };
}
