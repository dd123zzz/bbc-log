import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => ({
  waitForPendingWrites: vi.fn<(db: unknown) => Promise<void>>(),
  terminate: vi.fn<(db: unknown) => Promise<void>>(),
  clearIndexedDbPersistence: vi.fn<(db: unknown) => Promise<void>>(),
  signOut: vi.fn<(auth: unknown) => Promise<void>>(),
}));
vi.mock('firebase/firestore', () => ({
  waitForPendingWrites: sdk.waitForPendingWrites,
  terminate: sdk.terminate,
  clearIndexedDbPersistence: sdk.clearIndexedDbPersistence,
}));
vi.mock('firebase/auth', () => ({
  signOut: sdk.signOut,
  onIdTokenChanged: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));

const { createFirebaseAuth, PENDING_WRITES_TIMEOUT_MS, UNSYNCED_MESSAGE } =
  await import('./firebaseAuth.ts');

const auth = {} as Parameters<typeof createFirebaseAuth>[0];
const db = {} as Parameters<typeof createFirebaseAuth>[1];
const reload = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  sdk.waitForPendingWrites.mockResolvedValue(undefined);
  sdk.terminate.mockResolvedValue(undefined);
  sdk.clearIndexedDbPersistence.mockResolvedValue(undefined);
  sdk.signOut.mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe('signOut', () => {
  it('waits for pending writes, then terminates, clears, signs out, and reloads in order', async () => {
    await createFirebaseAuth(auth, db, reload).signOut();
    expect(sdk.waitForPendingWrites).toHaveBeenCalledExactlyOnceWith(db);
    const order = [
      sdk.waitForPendingWrites,
      sdk.terminate,
      sdk.clearIndexedDbPersistence,
      sdk.signOut,
      reload,
    ].map((fn) => fn.mock.invocationCallOrder[0]);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not terminate or sign out when pending writes do not flush in time', async () => {
    vi.useFakeTimers();
    sdk.waitForPendingWrites.mockReturnValue(new Promise(() => {})); // offline: never settles
    const result = createFirebaseAuth(auth, db, reload).signOut();
    const rejected = expect(result).rejects.toThrow(UNSYNCED_MESSAGE);
    await vi.advanceTimersByTimeAsync(PENDING_WRITES_TIMEOUT_MS - 1);
    expect(sdk.terminate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(sdk.terminate).not.toHaveBeenCalled();
    expect(sdk.clearIndexedDbPersistence).not.toHaveBeenCalled();
    expect(sdk.signOut).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('treats a failed wait as unsynced and clears the timeout when writes flush', async () => {
    sdk.waitForPendingWrites.mockRejectedValueOnce(new Error('terminated'));
    await expect(createFirebaseAuth(auth, db, reload).signOut()).rejects.toThrow(UNSYNCED_MESSAGE);
    expect(sdk.terminate).not.toHaveBeenCalled();

    vi.useFakeTimers();
    await createFirebaseAuth(auth, db, reload).signOut();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('signs out and reloads when clearing local data fails after terminate', async () => {
    sdk.clearIndexedDbPersistence.mockRejectedValueOnce(new Error('Another tab is open'));
    await expect(createFirebaseAuth(auth, db, reload).signOut()).resolves.toBeUndefined();
    expect(sdk.signOut).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sdk.terminate.mock.invocationCallOrder[0]).toBeLessThan(
      reload.mock.invocationCallOrder[0],
    );
  });

  it('reloads instead of continuing on the terminated client when auth sign-out fails', async () => {
    sdk.signOut.mockRejectedValueOnce(new Error('network'));
    await expect(createFirebaseAuth(auth, db, reload).signOut()).resolves.toBeUndefined();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('reports a terminate failure without signing out', async () => {
    sdk.terminate.mockRejectedValueOnce(new Error('busy'));
    await expect(createFirebaseAuth(auth, db, reload).signOut()).rejects.toThrow(
      'Could not clear local data.',
    );
    expect(sdk.signOut).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });
});
