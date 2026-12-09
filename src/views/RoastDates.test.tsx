// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { bagPath } from '../lib/writes/paths.ts';
import type { Bag } from '../types.ts';
import BagView from './BagView.tsx';
import FreezerView from './FreezerView.tsx';
import ShelfView from './ShelfView.tsx';

// 2026-12-09 in Los Angeles, so 2026-10-26 is 44 days off roast.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-09T20:00:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// Chips come from each bag's own peak window; this is the old fixed one (peak 8, past peak 46).
const WINDOW = { peakFromDays: 8, pastPeakFromDays: 46 };

const bag = (id: string, o: Partial<Bag> = {}): Bag => ({
  id,
  roaster: 'Datura',
  name: id,
  distributor: 'Datura',
  roastDate: '2026-10-26',
  purchased: '2026-10',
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

function renderAt(repo: Repo, path: string) {
  return render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/shelf" element={<ShelfView />} />
            <Route path="/freezer" element={<FreezerView />} />
            <Route path="/bag/:id" element={<BagView />} />
          </Routes>
        </MemoryRouter>
      </RepoProvider>
    </AuthProvider>,
  );
}

describe('Shelf row roast age', () => {
  it('shows the band and plain days off roast for a dated bag', async () => {
    renderAt(await seeded(bag('Dated', WINDOW)), '/shelf');
    const list = await screen.findByRole('list', { name: 'Active bags' });
    expect(within(list).getByText('Peak · 44 days off roast')).toBeTruthy();
    expect(within(list).queryByText('No roast date')).toBeNull();
  });

  it('shows only the days, with no dot, for a bag with no peak window', async () => {
    renderAt(await seeded(bag('Plain')), '/shelf');
    const list = await screen.findByRole('list', { name: 'Active bags' });
    const label = within(list).getByText('44 days off roast');
    expect(label.previousElementSibling).toBeNull();
    expect(list.querySelector('.age-chip__dot')).toBeNull();
  });

  it('shows muted "No roast date" text (not a nested control) for an undated bag', async () => {
    renderAt(await seeded(bag('Undated', { roastDate: null })), '/shelf');
    const list = await screen.findByRole('list', { name: 'Active bags' });
    const note = within(list).getByText('No roast date');
    expect(note.closest('button')).toBeNull();
    expect(note.closest('a')?.getAttribute('href')).toBe('/bag/Undated');
    expect(within(list).queryByText(/off roast/)).toBeNull();
  });
});

describe('Freezer chip wording', () => {
  it('reports the age at freezing, not days off roast', async () => {
    const repo = await seeded(
      bag('Alpha', {
        ...WINDOW,
        portions: { p1: { grams: 50, consumedG: 0, frozenOn: '2026-11-07' } },
      }),
    );
    renderAt(repo, '/freezer');
    expect(await screen.findByText('Peak · frozen at 12 days')).toBeTruthy();
    expect(screen.queryByText(/off roast/)).toBeNull();
  });
});

describe('Bag screen roast date', () => {
  it('formats the roast date in a <time> element and shows the chip', async () => {
    renderAt(await seeded(bag('Alpha', WINDOW)), '/bag/Alpha');
    const time = await screen.findByText('Oct 26');
    expect(time.tagName).toBe('TIME');
    expect(time.getAttribute('datetime')).toBe('2026-10-26');
    expect(screen.getByText('Peak · 44 days off roast')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Add roast date' })).toBeNull();
  });

  it('includes the year for a roast date in an earlier year', async () => {
    renderAt(await seeded(bag('Alpha', { roastDate: '2025-10-26' })), '/bag/Alpha');
    expect((await screen.findByText('Oct 26, 2025')).tagName).toBe('TIME');
  });

  it('adds a missing roast date through the focused edit sheet as one editBag batch', async () => {
    const repo = await seeded(bag('Alpha', { roastDate: null }));
    const commit = vi.spyOn(repo, 'commit');
    renderAt(repo, '/bag/Alpha');
    expect(await screen.findByText('Roast date: not set')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Add roast date' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit bag' });
    const input = within(sheet).getByLabelText('Roast date');
    expect(document.activeElement).toBe(input);

    fireEvent.change(input, { target: { value: '2026-10-26' } });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save bag' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(commit).toHaveBeenCalledExactlyOnceWith([
      {
        kind: 'update',
        path: 'users/demo/bags/Alpha',
        fields: { roastDate: '2026-10-26', note: '' },
      },
    ]);
    expect((await screen.findByText('Oct 26')).tagName).toBe('TIME');
    expect(screen.getByText('44 days off roast')).toBeTruthy();
    expect(screen.queryByText('Roast date: not set')).toBeNull();
  });

  it('keeps focus on the sheet itself when opened from Edit', async () => {
    renderAt(await seeded(bag('Alpha')), '/bag/Alpha');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit bag' });
    expect(document.activeElement).toBe(sheet);
  });
});

describe('Bag screen focus after adding a roast date', () => {
  it('moves focus to the Roasted summary once the Add button is gone', async () => {
    renderAt(await seeded(bag('Alpha', { roastDate: null })), '/bag/Alpha');
    fireEvent.click(await screen.findByRole('button', { name: 'Add roast date' }));
    const sheet = screen.getByRole('dialog', { name: 'Edit bag' });
    fireEvent.change(within(sheet).getByLabelText('Roast date'), {
      target: { value: '2026-10-26' },
    });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Save bag' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => {
      const active = document.activeElement as HTMLElement;
      expect(active).not.toBe(document.body);
      expect(active.textContent).toMatch(/^RoastedOct 26$/);
    });
  });

  it('returns focus to the Add button when the sheet is cancelled', async () => {
    renderAt(await seeded(bag('Alpha', { roastDate: null })), '/bag/Alpha');
    const add = await screen.findByRole('button', { name: 'Add roast date' });
    add.focus(); // jsdom's click does not move focus the way a browser does
    fireEvent.click(add);
    fireEvent.click(
      within(screen.getByRole('dialog', { name: 'Edit bag' })).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(document.activeElement).toBe(add);
  });

  it('does not steal focus on first render', async () => {
    renderAt(await seeded(bag('Alpha')), '/bag/Alpha');
    await screen.findByText('Oct 26');
    expect(document.activeElement).toBe(document.body);
  });
});

describe('Row wording', () => {
  it('uses non-redundant freezer date and lowercase chip phrase', async () => {
    const repo = await seeded(
      bag('Alpha', { portions: { p1: { grams: 50, consumedG: 0, frozenOn: '2026-11-07' } } }),
    );
    renderAt(repo, '/freezer');
    expect(await screen.findByText('Frozen Nov 7')).toBeTruthy();
  });

  it('lowercases the phrase inside the chip', async () => {
    renderAt(await seeded(bag('Fresh', { ...WINDOW, roastDate: '2026-12-09' })), '/shelf');
    expect(await screen.findByText('Resting · roasted today')).toBeTruthy();
  });
});
