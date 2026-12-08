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

/** The two options cannot be combined. Repos also throw if both are passed. */
export type CommitOptions =
  | {
      /** Avoid recreating a planned order with the same document ID in another browser tab. */
      ifAbsent?: string;
      awaitServer?: never;
    }
  | {
      /**
       * Resolve only once the server has accepted the batch, and reject with its error. Use it for
       * changes whose outcome the user must see, such as approving or revoking access. By default
       * Firestore resolves when the batch is queued locally. Never resolves while offline, so show
       * a pending state. A failure is returned here, not sent to `onWriteError`.
       */
      awaitServer?: boolean;
      ifAbsent?: never;
    };
/**
 * Semantics mirror Firestore batched writes: writes are all-or-nothing. Batch validation rejects invalid ops
 * (undefined, NaN/Infinity, non-plain objects, sentinels inside arrays, deleteField outside
 * set-merge/update top-level, overlapping update paths). Type-mismatched increment/arrayUnion/
 * arrayRemove overwrite the field. Commits that change nothing do not notify subscribers; a throwing
 * subscriber never affects commit or other subscribers.
 */
export interface Repo {
  /** Applies one atomic batch (max 500 ops). Firestore resolves when queued locally. */
  commit(ops: WriteOp[], options?: CommitOptions): Promise<void>;
  /** Receives failures reported after a batch was queued locally. */
  onWriteError?(cb: (e: Error) => void): Unsubscribe;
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
