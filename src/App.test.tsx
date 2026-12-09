// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import AuthGate from './auth/AuthGate.tsx';
import { BLOCKED_SIGN_OUT_MESSAGE, saveSignOutNotice } from './auth/signOutNotice.ts';
import { RepoProvider } from './data/RepoProvider.tsx';
import { createMemoryRepo } from './data/memoryRepo.ts';

const auth = vi.hoisted(() => {
  const user = { uid: 'real-user', email: 'owner@example.com', displayName: 'Owner' };
  let listener: (state: typeof user | null) => void;
  return {
    db: {},
    instance: {},
    observe: vi.fn((_auth: unknown, cb: typeof listener) => {
      listener = cb;
      cb(null);
      return () => {};
    }),
    create: vi.fn<(auth: unknown, email: string, password: string) => Promise<void>>(async () =>
      listener(user),
    ),
    signIn: vi.fn<(auth: unknown, email: string, password: string) => Promise<void>>(async () =>
      listener(user),
    ),
    reset: vi.fn<(auth: unknown, email: string) => Promise<void>>(async () => {}),
    signOut: vi.fn(async () => listener(null)),
    terminate: vi.fn(async () => {}),
    pending: vi.fn<(db: unknown) => Promise<void>>(async () => {}),
    clearPersistence: vi.fn(async () => {}),
    reload: vi.fn(),
  };
});
vi.mock('./firebase.ts', () => ({
  getFirebase: () => ({ auth: auth.instance, db: auth.db }),
  reloadApp: auth.reload,
}));
vi.mock('firebase/firestore', () => ({
  terminate: auth.terminate,
  waitForPendingWrites: auth.pending,
  clearIndexedDbPersistence: auth.clearPersistence,
}));
vi.mock('firebase/auth', () => ({
  onIdTokenChanged: auth.observe,
  createUserWithEmailAndPassword: auth.create,
  signInWithEmailAndPassword: auth.signIn,
  sendPasswordResetEmail: auth.reset,
  signOut: auth.signOut,
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('App (demo mode)', () => {
  it('redirects / to the Shelf', async () => {
    window.location.hash = '';
    render(
      <AuthProvider demo>
        <AuthGate>
          <RepoProvider repo={createMemoryRepo({ storage: null })}>
            <App />
          </RepoProvider>
        </AuthGate>
      </AuthProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Shelf' })).toBeTruthy();
    expect(screen.getAllByRole('link')).toHaveLength(5);
    expect(auth.observe).not.toHaveBeenCalled();
  });
});

function openSignIn() {
  render(
    <AuthProvider demo={false}>
      <AuthGate>
        <p>Signed in</p>
      </AuthGate>
    </AuthProvider>,
  );
}

async function fillCredentials() {
  fireEvent.change(await screen.findByLabelText('Email'), {
    target: { value: 'owner@example.com' },
  });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'password123' } });
}

describe('Email and password sign-in', () => {
  it('creates an account and opens the app immediately', async () => {
    openSignIn();
    fireEvent.click(await screen.findByRole('radio', { name: 'Create account' }));
    await fillCredentials();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(await screen.findByText('Signed in')).toBeTruthy();
    expect(auth.create).toHaveBeenCalledExactlyOnceWith(
      auth.instance,
      'owner@example.com',
      'password123',
    );
  });

  it('signs in, opens the original route, and clears local data before signing out', async () => {
    window.history.replaceState(null, '', '#/settings');
    const repo = createMemoryRepo({ storage: null });
    const subscribe = vi.spyOn(repo, 'subscribeDoc');
    render(
      <AuthProvider demo={false}>
        <AuthGate>
          <RepoProvider repo={repo}>
            <App />
          </RepoProvider>
        </AuthGate>
      </AuthProvider>,
    );
    await fillCredentials();
    expect(screen.getByRole('heading', { name: 'BBC Log' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Google/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('owner@example.com')).toBeTruthy();
    expect(auth.signIn).toHaveBeenCalledExactlyOnceWith(
      auth.instance,
      'owner@example.com',
      'password123',
    );
    expect(subscribe.mock.calls.map(([path]) => path)).toContain('users/real-user');

    fireEvent.click(screen.getByRole('button', { name: 'Change password' }));
    expect((await screen.findByRole('status')).textContent).toBe(
      'If an account exists for that email, we sent a reset link.',
    );
    expect(auth.reset).toHaveBeenCalledExactlyOnceWith(auth.instance, 'owner@example.com');

    auth.pending.mockReturnValueOnce(new Promise(() => {}));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await act(() => vi.advanceTimersByTimeAsync(5000));
    vi.useRealTimers();
    expect((await screen.findByRole('alert')).textContent).toBe(
      "Some changes haven't synced yet. Reconnect, then sign out.",
    );
    expect(auth.terminate).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(auth.reload).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeTruthy();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.terminate).toHaveBeenCalledWith(auth.db);
    expect(auth.clearPersistence).toHaveBeenCalledWith(auth.db);
    expect(auth.terminate.mock.invocationCallOrder.at(-1)).toBeLessThan(
      auth.clearPersistence.mock.invocationCallOrder.at(-1)!,
    );
    expect(auth.clearPersistence).toHaveBeenCalledBefore(auth.signOut);
    expect(auth.signOut).toHaveBeenCalledBefore(auth.reload);
  });

  it('shows the reason a sign-out could not finish after the page reloads', async () => {
    window.history.replaceState(null, '', '#/settings');
    saveSignOutNotice(BLOCKED_SIGN_OUT_MESSAGE);
    auth.observe.mockImplementationOnce((_auth, cb) => {
      cb({ uid: 'real-user', email: 'owner@example.com', displayName: 'Owner' });
      return () => {};
    });
    render(
      <AuthProvider demo={false}>
        <AuthGate>
          <RepoProvider repo={createMemoryRepo({ storage: null })}>
            <App />
          </RepoProvider>
        </AuthGate>
      </AuthProvider>,
    );
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Close other BBC Log tabs or the installed app, then sign out again.',
    );
    // The notice renders from the first render; the mount effect forgets it afterwards,
    // which can land a tick after the alert is found.
    await waitFor(() => expect(sessionStorage.getItem('bbc-log-sign-out-notice')).toBeNull());
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
  });

  it.each([undefined, 'auth/user-not-found', 'auth/network-request-failed'])(
    'keeps password reset feedback generic (%s)',
    async (code) => {
      if (code) auth.reset.mockRejectedValueOnce({ code });
      openSignIn();
      fireEvent.click(await screen.findByRole('button', { name: 'Forgot password?' }));
      fireEvent.change(screen.getByLabelText('Email'), {
        target: { value: 'someone@example.com' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));
      expect((await screen.findByRole('status')).textContent).toBe(
        'If an account exists for that email, we sent a reset link.',
      );
      expect(auth.reset).toHaveBeenCalledExactlyOnceWith(auth.instance, 'someone@example.com');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );

  it.each([
    ['auth/invalid-credential', 'Email or password is incorrect'],
    ['auth/user-not-found', 'Email or password is incorrect'],
    ['auth/wrong-password', 'Email or password is incorrect'],
    ['auth/network-request-failed', 'Check your internet connection and try again.'],
    ['auth/too-many-requests', 'Too many attempts. Wait a little while and try again.'],
  ])('shows a usable sign-in error for %s', async (code, message) => {
    auth.signIn.mockRejectedValueOnce({ code });
    openSignIn();
    await fillCredentials();
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(screen.queryByText('Signed in')).toBeNull();
  });

  it.each([
    [
      'auth/email-already-in-use',
      'An account already uses this email. Sign in or reset your password.',
    ],
    ['auth/weak-password', 'Use a password with at least 6 characters.'],
  ])('explains an account creation error for %s', async (code, message) => {
    auth.create.mockRejectedValueOnce({ code });
    openSignIn();
    fireEvent.click(await screen.findByRole('radio', { name: 'Create account' }));
    await fillCredentials();
    fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
  });
});
