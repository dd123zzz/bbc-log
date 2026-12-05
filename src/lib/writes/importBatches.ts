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
