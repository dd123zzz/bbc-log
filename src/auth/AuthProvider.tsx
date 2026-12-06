/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { isDemo } from '../data/demo.ts';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
}

interface AuthActions {
  signIn(email: string, password: string): Promise<void>;
  createAccount(email: string, password: string): Promise<void>;
  resetPassword(email: string): Promise<void>;
  signOut(): Promise<void>;
}

export interface AuthBackend extends AuthActions {
  subscribe(cb: (user: AuthUser | null) => void, onError: (error: Error) => void): () => void;
}

export interface AuthContextValue extends AuthActions {
  user: AuthUser | null;
  loading: boolean;
  demo: boolean;
  error: string | null;
}

export const DEMO_USER: AuthUser = {
  uid: 'demo',
  email: 'demo@example.com',
  displayName: 'Demo',
};

const inactiveActions: AuthActions = {
  signIn: async () => {},
  createAccount: async () => {},
  resetPassword: async () => {},
  signOut: async () => {},
};

export const PASSWORD_RESET_MESSAGE = 'If an account exists for that email, we sent a reset link.';
const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children, demo = isDemo }: { children: ReactNode; demo?: boolean }) {
  const [session, setSession] = useState<{ user: AuthUser | null; actions: AuthActions } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (demo) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;
    const fail = (cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : 'Could not start sign-in.');
    };

    void Promise.all([import('../firebase.ts'), import('./firebaseAuth.ts')])
      .then(([{ getFirebase, reloadApp }, { createFirebaseAuth }]) => {
        if (!active) return;
        const { auth, db } = getFirebase();
        const { subscribe, ...actions } = createFirebaseAuth(auth, db, reloadApp);
        unsubscribe = subscribe((user) => {
          if (active) setSession({ user, actions });
        }, fail);
      })
      .catch(fail);
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [demo]);

  const value: AuthContextValue = {
    ...(demo ? inactiveActions : (session?.actions ?? inactiveActions)),
    user: demo ? DEMO_USER : (session?.user ?? null),
    loading: !demo && !session && !error,
    demo,
    error: demo ? null : error,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
