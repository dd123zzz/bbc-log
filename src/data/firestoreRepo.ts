import {
  arrayRemove,
  arrayUnion,
  collection,
  deleteField,
  doc,
  documentId,
  getDocsFromCache,
  getDocs,
  getDocsFromServer,
  increment,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Firestore,
  type QuerySnapshot,
  type WriteBatch,
} from 'firebase/firestore';
import { BatchError, MAX_BATCH_OPS, validatePath } from '../lib/writes/apply.ts';
import { isSentinel } from '../lib/writes/ops.ts';
import { PLAN_ALREADY_SAVED, withPlanSaveLock } from './planSaveLock.ts';
import type { Repo, SnapshotMeta, Unsubscribe, WhereClause, WriteOp } from './repo.ts';

type Fields = Record<string, unknown>;

function translate(value: unknown, transforms: boolean, canDelete: boolean): unknown {
  if (isSentinel(value)) {
    if (!transforms) throw new BatchError('Field transforms cannot be used inside arrays');
    switch (value.__op) {
      case 'increment':
        if (typeof value.by !== 'number' || !Number.isFinite(value.by)) {
          throw new BatchError('Increment requires a finite number');
        }
        return increment(value.by);
      case 'arrayUnion':
        return arrayUnion(...value.items.map((item) => translate(item, false, false)));
      case 'arrayRemove':
        return arrayRemove(...value.items.map((item) => translate(item, false, false)));
      case 'deleteField':
        if (!canDelete) throw new BatchError('Use deleteField in a merged set or a field update');
        return deleteField();
      case 'serverTime':
        return serverTimestamp();
    }
  }
  if (Array.isArray(value)) return value.map((item) => translate(item, false, false));
  if (value !== null && typeof value === 'object') {
    return translateFields(value as Fields, transforms, canDelete);
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  throw new BatchError('Writes require plain data with defined, finite values');
}

function translateFields(fields: Fields, transforms: boolean, canDelete: boolean): Fields {
  const prototype = fields && Object.getPrototypeOf(fields);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new BatchError('Write data must be a plain object');
  }
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, translate(value, transforms, canDelete)]),
  );
}

function translateUpdate(fields: Fields): Fields {
  for (const key of Object.keys(fields)) {
    const parts = key.split('.');
    if (parts.includes('')) throw new BatchError(`Invalid update field ${key}`);
    for (let i = 1; i < parts.length; i++) {
      if (Object.hasOwn(fields, parts.slice(0, i).join('.'))) {
        throw new BatchError(`Overlapping update fields at ${key}`);
      }
    }
  }
  return translateFields(fields, true, true);
}

function byId<T>(snapshot: QuerySnapshot): Record<string, T> {
  return Object.fromEntries(snapshot.docs.map((entry) => [entry.id, entry.data() as T]));
}

function report(error: unknown, callback: (error: Error) => void) {
  try {
    callback(error instanceof Error ? error : new Error(String(error)));
  } catch (cause) {
    console.error('Repo subscriber threw', cause);
  }
}

function deliver(run: () => void) {
  try {
    run();
  } catch (error) {
    console.error('Repo subscriber threw', error);
  }
}

export function createFirestoreRepo(db: Firestore): Repo {
  const listeners = new Set<(error: Error) => void>();
  const metadata = { includeMetadataChanges: true };

  function collectionQuery(path: string, clauses: WhereClause[] = []) {
    validatePath(path, 'collection');
    return query(
      collection(db, path),
      ...clauses.map(([field, op, value]) =>
        where(field === '__id' ? documentId() : field, op, value),
      ),
    );
  }

  function reportWriteError(error: unknown) {
    for (const listener of listeners) report(error, listener);
  }

  async function commitPlan(batch: WriteBatch, path: string) {
    validatePath(path, 'doc');
    const ref = doc(db, path);
    await withPlanSaveLock(path, async () => {
      // A query over the cache returns an empty result for an uncached doc, so no SDK error text is needed.
      const slash = path.lastIndexOf('/');
      const cached = await getDocsFromCache(
        query(
          collection(db, path.slice(0, slash)),
          where(documentId(), '==', path.slice(slash + 1)),
        ),
      );
      if (!cached.empty) throw new Error(PLAN_ALREADY_SAVED);

      // Release only once the order is visible in the shared cache, while still supporting offline writes.
      let stop: Unsubscribe = () => {};
      let queued = false;
      try {
        await new Promise<void>((resolve, reject) => {
          stop = onSnapshot(
            ref,
            { ...metadata, source: 'cache' },
            (snapshot) => {
              if (snapshot.exists() && snapshot.metadata.hasPendingWrites) {
                queued = true;
                resolve();
              }
            },
            reject,
          );
          void batch.commit().then(resolve, (error: unknown) => {
            if (queued) reportWriteError(error);
            else reject(error);
          });
        });
      } finally {
        stop();
      }
    });
  }

  return {
    async commit(ops: WriteOp[], { ifAbsent, awaitServer } = {}) {
      if (ifAbsent && awaitServer)
        throw new Error('ifAbsent and awaitServer cannot be used together');
      if (ops.length > MAX_BATCH_OPS)
        throw new BatchError(`A batch can contain at most ${MAX_BATCH_OPS} operations`);
      const batch = writeBatch(db);
      for (const op of ops) {
        validatePath(op.path, 'doc');
        const ref = doc(db, op.path);
        switch (op.kind) {
          case 'set': {
            const data = translateFields(op.data, true, op.merge === true);
            if (op.merge === undefined) batch.set(ref, data);
            else batch.set(ref, data, { merge: op.merge });
            break;
          }
          case 'update':
            batch.update(ref, translateUpdate(op.fields));
            break;
          case 'delete':
            batch.delete(ref);
            break;
        }
      }
      if (ifAbsent) return commitPlan(batch, ifAbsent);
      // Firestore queues the entire batch locally. Its promise waits for a server response.
      if (awaitServer) return batch.commit(); // the caller gets the failure, so no global report
      void batch.commit().catch(reportWriteError);
    },

    onWriteError(callback) {
      listeners.add(callback);
      return () => void listeners.delete(callback);
    },

    subscribeDoc<T>(
      path: string,
      cb: (value: T | null, meta: SnapshotMeta) => void,
      onError?: (e: Error) => void,
    ): Unsubscribe {
      try {
        validatePath(path, 'doc');
        return onSnapshot(
          doc(db, path),
          metadata,
          (snapshot) => {
            deliver(() =>
              cb((snapshot.data() as T | undefined) ?? null, {
                fromCache: snapshot.metadata.fromCache,
              }),
            );
          },
          onError && ((error) => report(error, onError)),
        );
      } catch (error) {
        if (onError) report(error, onError);
        return () => {};
      }
    },

    subscribeCollection<T>(
      path: string,
      cb: (values: Record<string, T>, meta: SnapshotMeta) => void,
      opts?: { where?: WhereClause[] },
      onError?: (e: Error) => void,
    ): Unsubscribe {
      try {
        return onSnapshot(
          collectionQuery(path, opts?.where),
          metadata,
          (snapshot) => {
            deliver(() => cb(byId<T>(snapshot), { fromCache: snapshot.metadata.fromCache }));
          },
          onError && ((error) => report(error, onError)),
        );
      } catch (error) {
        if (onError) report(error, onError);
        return () => {};
      }
    },

    async getCollection<T>(path: string, opts?: { where?: WhereClause[] }) {
      const ref = collectionQuery(path, opts?.where);
      const snapshot =
        globalThis.navigator?.onLine === false
          ? await getDocs(ref)
          : await getDocsFromServer(ref).catch((error: unknown) => {
              if (
                typeof error === 'object' &&
                error &&
                'code' in error &&
                error.code === 'unavailable'
              ) {
                return getDocs(ref);
              }
              throw error;
            });
      // A successful cache read can omit existing bags. Importing from it could overwrite usage.
      if (snapshot.metadata.fromCache)
        throw new Error('Connect to the internet to check existing data.');
      return byId<T>(snapshot);
    },
  };
}
