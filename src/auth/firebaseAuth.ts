import {
  GoogleAuthProvider,
  onIdTokenChanged,
  signInWithPopup,
  signOut,
  type Auth,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate, type Firestore } from 'firebase/firestore';
import type { AuthBackend } from './AuthProvider.tsx';

const messages: Readonly<Record<string, string>> = {
  'auth/popup-blocked':
    'Your browser blocked the sign-in popup. Allow popups for this site and try again.',
  'auth/popup-closed-by-user': 'The sign-in window closed before you finished. Please try again.',
  'auth/cancelled-popup-request':
    'The sign-in window closed before you finished. Please try again.',
  'auth/network-request-failed': 'Check your internet connection and try again.',
  'auth/unauthorized-domain': 'This domain is not authorized for Google sign-in.',
};

function friendlyError(cause: unknown, fallback: string): Error {
  const code = typeof cause === 'object' && cause && 'code' in cause ? String(cause.code) : '';
  return new Error(messages[code] ?? fallback, { cause });
}

export function createFirebaseAuth(auth: Auth, db: Firestore, reload: () => void): AuthBackend {
  return {
    subscribe(cb, onError) {
      return onIdTokenChanged(
        auth,
        (user) =>
          cb(
            user && {
              uid: user.uid,
              email: user.email ?? '',
              emailVerified: user.emailVerified,
              displayName: user.displayName ?? '',
            },
          ),
        (cause) => onError(friendlyError(cause, 'Could not check your sign-in. Please try again.')),
      );
    },
    async signIn() {
      try {
        await signInWithPopup(auth, new GoogleAuthProvider());
      } catch (cause) {
        throw friendlyError(cause, 'Could not sign in with Google. Please try again.');
      }
    },
    async signOut() {
      try {
        await terminate(db);
        await clearIndexedDbPersistence(db);
      } catch (cause) {
        throw new Error('Could not clear local data. Close other BBC Log tabs and try again.', {
          cause,
        });
      }
      try {
        await signOut(auth);
        reload();
      } catch (cause) {
        throw friendlyError(cause, 'Could not sign out. Please try again.');
      }
    },
  };
}
