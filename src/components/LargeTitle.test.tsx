// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { LargeTitle } from './LargeTitle.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it('moves focus to the visible action and makes the hidden action inert in both directions', () => {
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
                boundingClientRect: { top: visible ? 0 : -20 },
              } as IntersectionObserverEntry,
            ],
            this as unknown as IntersectionObserver,
          );
      }
      observe() {}
      disconnect() {}
    },
  );

  const { container } = render(
    <LargeTitle title="Orders" action={{ label: 'New order', icon: '+', onClick: () => {} }} />,
  );
  const compact = container.querySelector<HTMLButtonElement>('.large-title__action')!;
  const fab = screen.getByRole<HTMLButtonElement>('button', { name: 'New order' });
  expect(compact.hasAttribute('inert')).toBe(true);
  expect(compact.getAttribute('aria-hidden')).toBe('true');
  expect(compact.disabled).toBe(false);

  fab.focus();
  act(() => report(false));
  expect(document.activeElement).toBe(compact);
  expect(compact.hasAttribute('inert')).toBe(false);
  expect(fab.hasAttribute('inert')).toBe(true);
  expect(fab.getAttribute('aria-hidden')).toBe('true');
  expect(fab.disabled).toBe(false);

  act(() => report(true));
  expect(document.activeElement).toBe(fab);
  expect(fab.hasAttribute('inert')).toBe(false);
  expect(compact.hasAttribute('inert')).toBe(true);
});
