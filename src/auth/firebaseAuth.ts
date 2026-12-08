import {
  createUserWithEmailAndPassword,
  onIdTokenChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  terminate,
  waitForPendingWrites,
  type Firestore,
} from 'firebase/firestore';
import type { AuthBackend } from './AuthProvider.tsx';
import {
  BLOCKED_SIGN_OUT_MESSAGE,
  FAILED_SIGN_OUT_MESSAGE,
  saveSignOutNotice,
} from './signOutNotice.ts';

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

export const PENDING_WRITES_TIMEOUT_MS = 5000;
export const UNSYNCED_MESSAGE = "Some changes haven't synced yet. Reconnect, then sign out.";

/** True when every queued write has reached the server. Offline, this times out instead of hanging. */
async function writesFlushed(db: Firestore): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      waitForPendingWrites(db).then(() => true),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), PENDING_WRITES_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function createFirebaseAuth(auth: Auth, db: Firestore, reload: () => void): AuthBackend {
  // Once the client is terminated the page is only waiting to reload. Ignore further sign-outs.
  let reloading = false;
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
      if (reloading) return;
      // Clearing local data discards queued writes, so never do it while changes are unsynced.
      if (!(await writesFlushed(db))) throw new Error(UNSYNCED_MESSAGE);
      try {
        await terminate(db);
      } catch (cause) {
        throw new Error('Could not clear local data. Close other BBC Log tabs and try again.', {
          cause,
        });
      }
      // The client is terminated now, so every path below ends in a reload instead of a dead page.
      reloading = true;
      let cleared = false;
      try {
        // Without this, the next account on this device would see the previous account's data.
        await clearIndexedDbPersistence(db);
        cleared = true;
        await signOut(auth);
      } catch {
        // Another tab or the installed app may hold the database open. Stay signed in and say why.
        saveSignOutNotice(cleared ? FAILED_SIGN_OUT_MESSAGE : BLOCKED_SIGN_OUT_MESSAGE);
      }
      reload();
    },
  };
}
