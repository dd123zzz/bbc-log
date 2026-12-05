export type Unsubscribe = () => void;
export interface SnapshotMeta {
  fromCache: boolean;
}
export type Sentinel =
  | { __op: 'increment'; by: number }
  | { __op: 'arrayUnion'; items: unknown[] }
  | { __op: 'arrayRemove'; items: unknown[] }
  | { __op: 'deleteField' }
  | { __op: 'serverTime' };
export type WriteOp =
  | { kind: 'set'; path: string; data: Record<string, unknown>; merge?: boolean }
  | { kind: 'update'; path: string; fields: Record<string, unknown> } // keys may be dotted paths ("portions.p1.consumedG"); doc must exist
  | { kind: 'delete'; path: string };
export type WhereClause = [
  field: string,
  op: '==' | 'array-contains' | '>=' | '<=',
  value: unknown,
];
/**
 * Semantics mirror Firestore batched writes: commit is all-or-nothing and rejects on any invalid op
 * (undefined, NaN/Infinity, non-plain objects, sentinels inside arrays, deleteField outside
 * set-merge/update top-level, overlapping update paths). Type-mismatched increment/arrayUnion/
 * arrayRemove overwrite the field. Commits that change nothing do not notify subscribers; a throwing
 * subscriber never affects commit or other subscribers.
 */
export interface Repo {
  /** Applies all ops atomically as ONE batch (max 500 ops). Rejects and applies nothing if any op is invalid. */
  commit(ops: WriteOp[]): Promise<void>;
  subscribeDoc<T>(
    path: string,
    cb: (doc: T | null, meta: SnapshotMeta) => void,
    onError?: (e: Error) => void,
  ): Unsubscribe;
  subscribeCollection<T>(
    path: string,
    cb: (docs: Record<string, T>, meta: SnapshotMeta) => void,
    opts?: { where?: WhereClause[] },
    onError?: (e: Error) => void,
  ): Unsubscribe;
  getCollection<T>(path: string, opts?: { where?: WhereClause[] }): Promise<Record<string, T>>;
}
