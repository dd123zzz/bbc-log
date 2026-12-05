// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { dateKeyInZone } from '../lib/shelf/index.ts';
import { bagPath } from '../lib/writes/paths.ts';
import type { Bag } from '../types.ts';
import BagView from './BagView.tsx';
import FreezerView from './FreezerView.tsx';
import ImportView from './ImportView.tsx';
import ShelfView from './ShelfView.tsx';

afterEach(cleanup);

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

function renderAt(repo: Repo, path: string) {
  return render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/shelf" element={<ShelfView />} />
            <Route path="/freezer" element={<FreezerView />} />
            <Route path="/bag/:id" element={<BagView />} />
            <Route path="/import" element={<ImportView />} />
          </Routes>
        </MemoryRouter>
      </RepoProvider>
    </AuthProvider>,
  );
}

describe('Shelf', () => {
  it('lists active bags, collapses finished, and logs a brew optimistically', async () => {
    const repo = await seeded(bag('Alpha'), bag('Done', { consumedG: 200 }));
    renderAt(repo, '/shelf');
    const list = await screen.findByRole('list', { name: 'Active bags' });
    expect(within(list).getByText('Datura Alpha')).toBeTruthy();
    expect(within(list).getByText('200.0 g')).toBeTruthy();
    expect(screen.queryByText('Datura Done')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Finished \(1\)/ }));
    expect(screen.getByText('Datura Done')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
    fireEvent.change(screen.getByLabelText('Grams'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save brew' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(within(list).getByText('182.0 g')).toBeTruthy());
    const logs = await repo.getCollection<{ entries: unknown[] }>('users/demo/logs');
    expect(Object.values(logs)[0].entries).toHaveLength(1);
  });

  it('shows builder errors inline and keeps the sheet open', async () => {
    const repo = await seeded(bag('Alpha'));
    renderAt(repo, '/shelf');
    await screen.findByText('Datura Alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
    fireEvent.change(screen.getByLabelText('Grams'), { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save brew' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Not enough/);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});

describe('Bag detail and Freezer', () => {
  it('freezes vials, lists them in the freezer, and deletes the entry', async () => {
    const repo = await seeded(bag('Alpha'));
    renderAt(repo, '/bag/Alpha');
    await screen.findByRole('heading', { name: 'Datura Alpha' });
    fireEvent.click(screen.getByRole('button', { name: 'Freeze' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Vials' }));
    fireEvent.change(screen.getByLabelText('Grams per vial'), { target: { value: '20' } });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Freeze' }));
    const frozen = await screen.findByRole('list', { name: 'Frozen portions' });
    expect(within(frozen).getAllByText('20.0 g')).toHaveLength(2);

    const del = await screen.findByRole('button', { name: /Delete entry: Froze 40.0 g/ });
    fireEvent.click(del);
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Frozen portions' })).toBeNull());
    const b = (await repo.getCollection<Bag>('users/demo/bags')).Alpha;
    expect(Object.keys(b.portions)).toHaveLength(0);
  });

  it('corrects and logs from a freezer portion', async () => {
    const today = dateKeyInZone(new Date(), 'America/Los_Angeles');
    const repo = await seeded(
      bag('Alpha', { portions: { p1: { grams: 50, consumedG: 0, frozenOn: today } }, grams: 250 }),
    );
    renderAt(repo, '/freezer');
    fireEvent.click(await screen.findByRole('button', { name: /Datura Alpha/ }));
    fireEvent.change(screen.getByLabelText('Grams'), { target: { value: '15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save brew' }));
    await waitFor(() => expect(screen.getByText('35.0 g')).toBeTruthy());
    const b = (await repo.getCollection<Bag>('users/demo/bags')).Alpha;
    expect(b.portions.p1.consumedG).toBe(15);
    expect(b.consumedG).toBe(0);
  });
});

describe('Import', () => {
  const csv = [
    'id,roaster,description,distributor,roast,amount,consumed,current,cost,pur. month',
    '1,Datura,Alpha,Datura,11/20,100,20,80,$10,Nov',
    '2,Moonwake,Beta,Moon,,50,0,50,$5,Dec',
  ].join('\n');

  it('previews totals then commits', async () => {
    const repo = createMemoryRepo({ storage: null });
    renderAt(repo, '/import');
    fireEvent.change(screen.getByLabelText('Pasted data'), { target: { value: csv } });
    expect(screen.getByText('150.0 g')).toBeTruthy();
    expect(screen.getByText('$15.00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 bags' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Imported 2 bags/);
    expect(Object.keys(await repo.getCollection('users/demo/bags'))).toHaveLength(2);
  });
});
