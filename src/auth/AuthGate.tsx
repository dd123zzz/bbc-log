import { Fragment, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Card, SegmentedControl } from '../components/index.ts';
import { Field } from '../views/sheets/fields.tsx';
import { PASSWORD_RESET_MESSAGE, useAuth } from './AuthProvider.tsx';
import './AuthGate.css';

type Mode = 'sign-in' | 'create' | 'reset';
const modes: { value: Exclude<Mode, 'reset'>; label: string }[] = [
  { value: 'sign-in', label: 'Sign in' },
  { value: 'create', label: 'Create account' },
];

export default function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, error } = useAuth();
  if (user && !error) return <Fragment key={user.uid}>{children}</Fragment>;
  return (
    <main className="sign-in">
      <Card className="sign-in__card">
        <h1>BBC Log</h1>
        <p>Track your coffee and split group orders.</p>
        {loading && <p role="status">Loading…</p>}
        {error && <p role="alert">{error}</p>}
        {!loading && !error && <SignInForm />}
      </Card>
    </main>
  );
}

function SignInForm() {
  const { signIn, createAccount, resetPassword } = useAuth();
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const label =
    mode === 'reset' ? 'Send reset link' : mode === 'create' ? 'Create account' : 'Sign in';

  function changeMode(next: Mode) {
    if (pending || next === mode) return;
    setMode(next);
    setPassword('');
    setError(null);
    setStatus(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    setStatus(null);
    try {
      if (mode === 'reset') {
        await resetPassword(email.trim());
      } else if (mode === 'create') {
        await createAccount(email.trim(), password);
      } else {
        await signIn(email.trim(), password);
      }
    } catch (cause) {
      if (mode !== 'reset') {
        setError(cause instanceof Error ? cause.message : 'Could not continue. Please try again.');
      }
    } finally {
      if (mode === 'reset') setStatus(PASSWORD_RESET_MESSAGE);
      setPending(false);
    }
  }

  return (
    <form className="sign-in__form" onSubmit={(event) => void submit(event)}>
      {mode !== 'reset' && (
        <SegmentedControl
          options={modes}
          value={mode}
          label="Account action"
          onChange={changeMode}
          disabled={pending}
        />
      )}
      <Field label="Email">
        {(id) => (
          <input
            className="field__input"
            id={id}
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={pending}
            required
          />
        )}
      </Field>
      {mode !== 'reset' && (
        <Field label="Password">
          {(id) => (
            <input
              className="field__input"
              id={id}
              type="password"
              autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={pending}
              required
            />
          )}
        </Field>
      )}
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <Button type="submit" disabled={pending}>
        {label}
      </Button>
      {mode !== 'create' && (
        <button
          type="button"
          className="sign-in__link"
          disabled={pending}
          onClick={() => changeMode(mode === 'reset' ? 'sign-in' : 'reset')}
        >
          {mode === 'reset' ? 'Back to sign in' : 'Forgot password?'}
        </button>
      )}
    </form>
  );
}
