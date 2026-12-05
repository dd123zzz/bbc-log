import type { Sentinel } from '../../data/repo.ts';

export const increment = (by: number): Sentinel => ({ __op: 'increment', by });
export const arrayUnion = (...items: unknown[]): Sentinel => ({ __op: 'arrayUnion', items });
export const arrayRemove = (...items: unknown[]): Sentinel => ({ __op: 'arrayRemove', items });
export const deleteField = (): Sentinel => ({ __op: 'deleteField' });
export const serverTime = (): Sentinel => ({ __op: 'serverTime' });

const OPS = new Set(['increment', 'arrayUnion', 'arrayRemove', 'deleteField', 'serverTime']);

export function isSentinel(v: unknown): v is Sentinel {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    typeof (v as { __op?: unknown }).__op === 'string' &&
    OPS.has((v as { __op: string }).__op)
  );
}
