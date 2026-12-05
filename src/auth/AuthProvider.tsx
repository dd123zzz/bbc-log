/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { isDemo } from '../data/demo.ts';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
}

export interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

export const DEMO_USER: AuthUser = {
  uid: 'demo',
  email: 'demo@example.com',
  displayName: 'Demo',
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children, demo = isDemo }: { children: ReactNode; demo?: boolean }) {
  // Stage 6 will load Firebase auth here via dynamic import (never in demo mode).
  const value = useMemo<AuthContextValue>(
    () => ({
      user: demo ? DEMO_USER : null,
      loading: false,
      signIn: async () => {
        if (!demo) throw new Error('Sign-in arrives in Stage 6');
      },
      signOut: async () => {},
    }),
    [demo],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
