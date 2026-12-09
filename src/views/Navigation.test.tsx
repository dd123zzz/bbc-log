// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { bagPath } from '../lib/writes/paths.ts';
import type { Bag } from '../types.ts';

// 2026-12-09 in Los Angeles.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T20:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const bag = (id: string, o: Partial<Bag> = {}): Bag => ({
  id,
  roaster: 'Datura',
  name: id,
  distributor: 'Datura',
  roastDate: '2026-11-20',
  purchased: '2026-11',
  grams: 200,
  costCents: 2000,
  consumedG: 0,
  portions: {},
  note: '',
  archived: false,
  ...o,
});

async function seeded(...bags: Bag[]): Promise<Repo> {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit(
    bags.map((b) => ({
      kind: 'set' as const,
      path: bagPath('demo', b.id),
      data: b as unknown as Record<string, unknown>,
    })),
  );
  return repo;
}

function renderApp(repo: Repo, hash: string) {
  window.history.replaceState(null, '', '#' + hash);
  return render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
}

const currentTab = () =>
  screen.getByRole('navigation', { name: 'Main' }).querySelector('[aria-current="page"]')
    ?.textContent;

const frozen = { p1: { grams: 50, consumedG: 0, frozenOn: '2026-11-27' } };

describe('Settings rows', () => {
  it('shows a chevron on People and Import inventory, and both are links', async () => {
    renderApp(await seeded(), '/settings');
    for (const [name, href] of [
      [/^People/, '#/settings/people'],
      [/^Import inventory/, '#/import'],
    ] as const) {
      const link = await screen.findByRole('link', { name });
      expect(link.getAttribute('href')).toBe(href);
      expect(link.querySelector('.list-row__chevron')?.getAttribute('aria-hidden')).toBe('true');
    }
    expect(currentTab()).toBe('Settings');
  });

  it('highlights Settings on the import screen', async () => {
    renderApp(await seeded(), '/import');
    await screen.findByRole('link', { name: '‹ Settings' });
    expect(currentTab()).toBe('Settings');
  });
});

describe('Bag screen origin', () => {
  it('names the Shelf and highlights it when opened from the Shelf', async () => {
    renderApp(await seeded(bag('Alpha')), '/shelf');
    fireEvent.click(await screen.findByRole('link', { name: /Datura Alpha/ }));
    const back = await screen.findByRole('link', { name: '‹ Shelf' });
    expect(back.getAttribute('href')).toBe('#/shelf');
    expect(currentTab()).toBe('Shelf');
  });

  it('names the Freezer and highlights it when opened from the Freezer', async () => {
    renderApp(await seeded(bag('Alpha', { portions: frozen })), '/freezer');
    fireEvent.click(await screen.findByRole('link', { name: 'View bag Datura Alpha' }));
    const back = await screen.findByRole('link', { name: '‹ Freezer' });
    expect(back.getAttribute('href')).toBe('#/freezer');
    expect(currentTab()).toBe('Freezer');
    fireEvent.click(back);
    expect(await screen.findByRole('list', { name: 'Frozen portions' })).toBeTruthy();
  });

  it('falls back to the Shelf when the bag is loaded directly', async () => {
    renderApp(await seeded(bag('Alpha', { portions: frozen })), '/bag/Alpha');
    expect((await screen.findByRole('link', { name: '‹ Shelf' })).getAttribute('href')).toBe(
      '#/shelf',
    );
    expect(currentTab()).toBe('Shelf');
  });
});

describe('In-transit bags', () => {
  it('shows "On the way" and no brew, correct, or freeze actions', async () => {
    renderApp(await seeded(bag('Coming', { inTransit: true })), '/bag/Coming');
    expect(await screen.findByText('On the way')).toBeTruthy();
    for (const name of ['Log brew', 'Correct', 'Freeze']) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.getByRole('button', { name: 'Edit' })).toBeTruthy();
  });

  it('shows the actions and no "On the way" for a bag on hand', async () => {
    renderApp(await seeded(bag('Here')), '/bag/Here');
    expect(await screen.findByRole('button', { name: 'Log brew' })).toBeTruthy();
    expect(screen.queryByText('On the way')).toBeNull();
  });

  it('leaves in-transit bags off the Shelf and out of the brew picker', async () => {
    renderApp(await seeded(bag('Here'), bag('Coming', { inTransit: true })), '/shelf');
    const list = await screen.findByRole('list', { name: 'Active bags' });
    expect(within(list).getByText('Datura Here')).toBeTruthy();
    expect(within(list).queryByText('Datura Coming')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
    const picker = within(screen.getByRole('dialog', { name: 'Log brew' })).getByLabelText('Bag');
    const options = within(picker).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Datura Here']);
  });

  it('keeps an in-transit bag out of the brew picker even if handed to the sheet', async () => {
    const { LogBrewSheet } = await import('./sheets/LogBrewSheet.tsx');
    render(
      <AuthProvider demo>
        <RepoProvider repo={await seeded()}>
          <LogBrewSheet
            bags={[bag('Coming', { inTransit: true }), bag('Here')]}
            onClose={() => {}}
          />
        </RepoProvider>
      </AuthProvider>,
    );
    const picker = within(screen.getByRole('dialog', { name: 'Log brew' })).getByLabelText('Bag');
    expect(
      within(picker)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Datura Here']);
  });
});

describe('Chips use each bag’s own window', () => {
  it('reads Peak for a bag with a 5/20 window at day 12', async () => {
    renderApp(
      await seeded(
        bag('Alpha', { roastDate: '2026-11-27', peakFromDays: 5, pastPeakFromDays: 20 }),
      ),
      '/bag/Alpha',
    );
    expect(await screen.findByText('Peak · 12 days off roast')).toBeTruthy();
  });

  it('shows plain days for a bag with no window', async () => {
    renderApp(await seeded(bag('Alpha', { roastDate: '2026-10-26' })), '/bag/Alpha');
    expect(await screen.findByText('44 days off roast')).toBeTruthy();
    expect(document.querySelector('.age-chip__dot')).toBeNull();
  });
});
