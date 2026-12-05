import { Fragment, useState, type ReactNode } from 'react';
import { Button, Card } from '../components/index.ts';
import { useAuth } from './AuthProvider.tsx';
import './AuthGate.css';

export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, error } = useAuth();
  if (user && !error) return <Fragment key={user.uid}>{children}</Fragment>;
  return <SignIn loading={loading} initializationError={error} />;
}

function SignIn({
  loading,
  initializationError,
}: {
  loading: boolean;
  initializationError: string | null;
}) {
  const { signIn } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openPopup() {
    setPending(true);
    setError(null);
    try {
      await signIn();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not sign in. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="sign-in">
      <Card className="sign-in__card">
        <h1>BBC Log</h1>
        <p>Track your coffee and split group orders.</p>
        {loading && <p role="status">Loading…</p>}
        {!loading && !initializationError && (
          <Button disabled={pending} onClick={() => void openPopup()}>
            Sign in with Google
          </Button>
        )}
        {(initializationError || error) && <p role="alert">{initializationError ?? error}</p>}
      </Card>
    </main>
  );
}
