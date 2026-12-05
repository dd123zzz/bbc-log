// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthProvider.tsx';
import AuthGate from './auth/AuthGate.tsx';
import { RepoProvider } from './data/RepoProvider.tsx';
import { createMemoryRepo } from './data/memoryRepo.ts';

afterEach(cleanup);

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
  });

  it('shows the Stage 6 notice when not in demo mode', () => {
    render(
      <AuthProvider demo={false}>
        <AuthGate>
          <p>app</p>
        </AuthGate>
      </AuthProvider>,
    );
    expect(screen.getByText(/Sign-in arrives in Stage 6/)).toBeTruthy();
  });
});
