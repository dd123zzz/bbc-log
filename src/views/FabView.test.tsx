// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it.each([
  ['/orders', 'New order'],
  ['/shelf', 'Log brew'],
])('moves the %s action into the compact header on scroll', async (path, label) => {
  let report!: (visible: boolean) => void;
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: IntersectionObserverCallback) {
        report = (visible) =>
          callback(
            [
              {
                isIntersecting: visible,
                boundingClientRect: { top: visible ? 4 : -48 },
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
    },
  );

  window.history.replaceState(null, '', '#' + path);
  render(
    <AuthProvider demo>
      <RepoProvider repo={createMemoryRepo({ storage: null })}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );

  const fab = screen.getByRole('button', { name: label });
  expect(fab.classList.contains('fab')).toBe(true);
  act(() => report(false));
  const compact = screen.getByRole('button', { name: label });
  expect(compact.closest('.large-title__bar')).toBeTruthy();
  expect(fab.getAttribute('aria-hidden')).toBe('true');
  expect(fab.getAttribute('data-collapsed')).toBe('true');

  act(() => report(true));
  expect(screen.getByRole('button', { name: label })).toBe(fab);
  act(() => report(false));
  fireEvent.click(screen.getByRole('button', { name: label }));
  if (path === '/orders') {
    expect(await screen.findByLabelText('Title')).toBeTruthy();
  } else {
    expect(await screen.findByRole('dialog', { name: 'Log brew' })).toBeTruthy();
  }
});
