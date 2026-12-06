import { useEffect, useState } from 'react';
import { useRepo } from '../data/RepoProvider.tsx';
import { Button } from './Button.tsx';
import './WriteErrorBanner.css';

export function WriteErrorBanner() {
  const repo = useRepo();
  const [error, setError] = useState<Error | null>(null);
  useEffect(() => repo.onWriteError?.(setError), [repo]);
  if (!error) return null;
  return (
    <aside className="write-error">
      <p role="alert">A change couldn&apos;t be saved: {error.message}</p>
      <Button variant="secondary" onClick={() => setError(null)}>
        Dismiss
      </Button>
    </aside>
  );
}
