// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import AuthGate from './auth/AuthGate.tsx';
import { RepoProvider } from './data/RepoProvider.tsx';
import { createMemoryRepo } from './data/memoryRepo.ts';

const auth = vi.hoisted(() => {
  const user = {
    uid: 'real-user',
    email: 'owner@example.com',
    emailVerified: true,
    displayName: 'Owner',
  };
  let listener: (state: typeof user | null) => void;
  return {
    observe: vi.fn((_auth: unknown, cb: typeof listener) => {
      listener = cb;
      cb(null);
      return () => {};
    }),
    popup: vi.fn(async () => listener(user)),
    signOut: vi.fn(async () => listener(null)),
    terminate: vi.fn(async () => {}),
    clearPersistence: vi.fn(async () => {}),
    reload: vi.fn(),
  };
});
vi.mock('./firebase.ts', () => ({
  getFirebase: () => ({ auth: {}, db: {} }),
  reloadApp: auth.reload,
}));
vi.mock('firebase/firestore', () => ({
  terminate: auth.terminate,
  clearIndexedDbPersistence: auth.clearPersistence,
}));
vi.mock('firebase/auth', () => ({
  GoogleAuthProvider: class {},
  onIdTokenChanged: auth.observe,
  signInWithPopup: auth.popup,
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

describe('Google sign-in', () => {
  it('uses a popup, opens the original route, and lets the account sign out', async () => {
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
    const button = await screen.findByRole('button', { name: 'Sign in with Google' });
    expect(screen.getByRole('heading', { name: 'BBC Log' })).toBeTruthy();
    fireEvent.click(button);
    expect(await screen.findByText('owner@example.com')).toBeTruthy();
    expect(auth.popup).toHaveBeenCalledTimes(1);
    expect(subscribe.mock.calls.map(([path]) => path)).toContain('users/real-user');
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in with Google' })).toBeTruthy();
    expect(auth.signOut).toHaveBeenCalledTimes(1);
    expect(auth.terminate).toHaveBeenCalledBefore(auth.clearPersistence);
    expect(auth.clearPersistence).toHaveBeenCalledBefore(auth.signOut);
    expect(auth.signOut).toHaveBeenCalledBefore(auth.reload);
  });

  it.each([
    [
      'auth/popup-blocked',
      'Your browser blocked the sign-in popup. Allow popups for this site and try again.',
    ],
    [
      'auth/popup-closed-by-user',
      'The sign-in window closed before you finished. Please try again.',
    ],
    ['auth/network-request-failed', 'Check your internet connection and try again.'],
  ])('shows a friendly error for %s', async (code, message) => {
    auth.popup.mockRejectedValueOnce({ code });
    render(
      <AuthProvider demo={false}>
        <AuthGate>
          <p>Signed in</p>
        </AuthGate>
      </AuthProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Sign in with Google' }));
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(screen.queryByText('Signed in')).toBeNull();
  });
});
