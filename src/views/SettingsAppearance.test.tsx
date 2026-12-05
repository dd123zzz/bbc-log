// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { ThemeSync } from '../components/ThemeSync.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { saveThemeOps } from '../lib/writes/settings.ts';
import type { ThemePref } from '../types.ts';

afterEach(() => {
  cleanup();
  localStorage.removeItem('bbc-log-theme');
  document.head.querySelectorAll('[data-theme-test]').forEach((element) => element.remove());
});

it('builds exactly one merged theme write and rejects an invalid preference', () => {
  for (const theme of ['system', 'light', 'dark'] as const) {
    expect(saveThemeOps('owner', theme)).toEqual([
      { kind: 'set', path: 'users/owner', merge: true, data: { theme, v: 1 } },
    ]);
  }
  expect(() => saveThemeOps('owner', 'blue' as ThemePref)).toThrow(RangeError);
});

it('applies Dark and then System to the root and both theme colors with one op each', async () => {
  const repo = createMemoryRepo({ storage: null });
  const commit = vi.spyOn(repo, 'commit');
  const stylesheet = document.createElement('style');
  stylesheet.dataset.themeTest = '';
  stylesheet.textContent = `
    :root { --bg: #f3f0eb; }
    :root[data-theme='dark'] { --bg: #121110; }
  `;
  document.head.append(stylesheet);
  const colors = ['light', 'dark'].map((scheme) => {
    const meta = document.createElement('meta');
    meta.dataset.themeTest = '';
    meta.name = 'theme-color';
    meta.media = `(prefers-color-scheme: ${scheme})`;
    document.head.append(meta);
    return meta;
  });

  window.history.replaceState(null, '', '#/settings');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <ThemeSync />
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  const appearance = within(await screen.findByRole('radiogroup', { name: 'Appearance' }));
  const root = document.documentElement;
  const dark = appearance.getByRole<HTMLButtonElement>('radio', { name: 'Dark' });
  await waitFor(() => expect(dark.disabled).toBe(false));
  fireEvent.click(dark);
  await waitFor(() => expect(root.dataset.theme).toBe('dark'));
  expect(localStorage.getItem('bbc-log-theme')).toBe('dark');
  expect(colors.map((meta) => meta.content.toLowerCase())).toEqual(['#121110', '#121110']);
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toEqual(saveThemeOps('demo', 'dark'));

  const system = appearance.getByRole<HTMLButtonElement>('radio', { name: 'System' });
  await waitFor(() => expect(system.disabled).toBe(false));
  fireEvent.click(system);
  await waitFor(() => expect(root.hasAttribute('data-theme')).toBe(false));
  expect(localStorage.getItem('bbc-log-theme')).toBe('light');
  expect(colors.map((meta) => meta.content.toLowerCase())).toEqual(['#f3f0eb', '#f3f0eb']);
  expect(commit).toHaveBeenCalledTimes(2);
  expect(commit.mock.calls[1][0]).toEqual(saveThemeOps('demo', 'system'));
});

it('keeps focus on the selected option when changing Appearance with arrow keys', async () => {
  const repo = createMemoryRepo({ storage: null });
  const commit = repo.commit.bind(repo);
  let finishSave!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  vi.spyOn(repo, 'commit').mockImplementation(async (ops) => {
    await commit(ops);
    await pending;
  });
  window.history.replaceState(null, '', '#/settings');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  const system = await screen.findByRole<HTMLButtonElement>('radio', { name: 'System' });
  await waitFor(() => expect(system.disabled).toBe(false));
  system.focus();
  fireEvent.keyDown(system, { key: 'ArrowRight' });
  const light = await screen.findByRole('radio', { name: 'Light', checked: true });
  expect(document.activeElement).toBe(light);
  expect(light).toHaveProperty('disabled', false);
  finishSave();
});
