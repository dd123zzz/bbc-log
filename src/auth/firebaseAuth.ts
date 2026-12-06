import {
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
} from 'firebase/auth';
import { clearIndexedDbPersistence, terminate, type Firestore } from 'firebase/firestore';
import type { AuthBackend } from './AuthProvider.tsx';

const commonMessages: Readonly<Record<string, string>> = {
  'auth/network-request-failed': 'Check your internet connection and try again.',
  'auth/too-many-requests': 'Too many attempts. Wait a little while and try again.',
};
const createMessages: Readonly<Record<string, string>> = {
  'auth/email-already-in-use':
    'An account already uses this email. Sign in or reset your password.',
  'auth/invalid-email': 'Enter a valid email address.',
  'auth/weak-password': 'Use a password with at least 6 characters.',
  'auth/password-does-not-meet-requirements': 'Choose a password that meets the password policy.',
};

function friendlyError(
  cause: unknown,
  fallback: string,
  messages: Readonly<Record<string, string>> = {},
): Error {
  const code = typeof cause === 'object' && cause && 'code' in cause ? String(cause.code) : '';
  return new Error(commonMessages[code] ?? messages[code] ?? fallback, { cause });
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
              displayName: user.displayName ?? '',
            },
          ),
        (cause) => onError(friendlyError(cause, 'Could not check your sign-in. Please try again.')),
      );
    },
    async signIn(email, password) {
      try {
        await signInWithEmailAndPassword(auth, email, password);
      } catch (cause) {
        throw friendlyError(cause, 'Email or password is incorrect');
      }
    },
    async createAccount(email, password) {
      try {
        await createUserWithEmailAndPassword(auth, email, password);
      } catch (cause) {
        throw friendlyError(
          cause,
          'Could not create your account. Please try again.',
          createMessages,
        );
      }
    },
    async resetPassword(email) {
      try {
        await sendPasswordResetEmail(auth, email);
      } catch (cause) {
        throw friendlyError(cause, 'Could not send a reset link. Please try again.');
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
