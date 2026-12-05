import type { ReactNode } from 'react';
import { useAuth } from './AuthProvider.tsx';

/** Renders children for a signed-in user; otherwise a plain placeholder until Stage 6. */
export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p>Loading…</p>;
  if (!user)
    return (
      <main>
        <h1>BBC Log</h1>
        <p>Sign-in arrives in Stage 6.</p>
      </main>
    );
  return children;
}
