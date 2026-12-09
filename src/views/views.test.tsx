// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { dateKeyInZone } from '../lib/shelf/index.ts';
import { bagPath } from '../lib/writes/paths.ts';
import type { Bag, Order } from '../types.ts';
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

  it('says the coffee is on the way when every bag is in transit', async () => {
    const repo = await seeded(bag('Coming', { inTransit: true }));
    renderAt(repo, '/shelf');
    expect(await screen.findByText('Your coffee is on the way.')).toBeTruthy();
    expect(screen.queryByText(/No bags yet/)).toBeNull();
    expect(screen.queryByRole('list', { name: 'Active bags' })).toBeNull();
  });

  it('does not say it when a bag is on hand', async () => {
    const repo = await seeded(bag('Here'), bag('Coming', { inTransit: true }));
    renderAt(repo, '/shelf');
    await screen.findByText('Datura Here');
    expect(screen.queryByText('Your coffee is on the way.')).toBeNull();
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
    expect(screen.getByRole('dialog').textContent).toMatch(/Delete this freeze\?/);
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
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
    fireEvent.click(await screen.findByRole('button', { name: 'Import 2 bags' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Imported 2 bags/);
    expect(Object.keys(await repo.getCollection('users/demo/bags'))).toHaveLength(2);
  });

  it('skips bags already in the app and only replaces after confirm', async () => {
    const repo = await seeded(bag('import-1', { consumedG: 77 }));
    renderAt(repo, '/import');
    fireEvent.change(screen.getByLabelText('Pasted data'), { target: { value: csv } });
    expect(await screen.findByText('1 new, 1 already in the app (skipped)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 bags' }));
    expect((await screen.findByRole('status')).textContent).toMatch(/Imported 1 bags, skipped 1/);
    const bags = await repo.getCollection<Bag>('users/demo/bags');
    expect(bags['import-1'].consumedG).toBe(77);
    expect(Object.keys(bags)).toHaveLength(2);

    fireEvent.change(screen.getByLabelText('Pasted data'), { target: { value: csv } });
    fireEvent.click(await screen.findByLabelText(/Replace existing bags/));
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 bags' }));
    expect((await repo.getCollection<Bag>('users/demo/bags'))['import-1'].consumedG).toBe(77);
    fireEvent.click(screen.getByRole('button', { name: 'Replace 2 bags' }));
    await waitFor(async () =>
      expect((await repo.getCollection<Bag>('users/demo/bags'))['import-1'].consumedG).toBe(20),
    );
  });
});

describe('Brew sheet extras', () => {
  it('repeat chip logs the last dose immediately and clears errors on edit', async () => {
    const repo = await seeded(bag('Alpha', { lastDoseG: 15 }));
    renderAt(repo, '/shelf');
    await screen.findByText('Datura Alpha');
    fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
    fireEvent.change(screen.getByLabelText('Grams'), { target: { value: '999' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save brew' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Grams'), { target: { value: '5' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Repeat 15 g' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(async () =>
      expect((await repo.getCollection<Bag>('users/demo/bags')).Alpha.consumedG).toBe(15),
    );
    const logs = await repo.getCollection<{ entries: unknown[] }>('users/demo/logs');
    expect(Object.values(logs)[0].entries).toHaveLength(1);
  });

  it('confirms before deleting a brew and deletes once', async () => {
    const repo = await seeded(bag('Alpha'));
    renderAt(repo, '/bag/Alpha');
    await screen.findByRole('heading', { name: 'Datura Alpha' });
    fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
    fireEvent.change(screen.getByLabelText('Grams'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save brew' }));
    fireEvent.click(await screen.findByRole('button', { name: /Delete entry: Brew 18.0 g/ }));
    expect(screen.getByText('Delete this brew? This puts 18.0 g back.')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(async () =>
      expect((await repo.getCollection<Bag>('users/demo/bags')).Alpha.consumedG).toBe(0),
    );
  });
});

it('edits an order bag in one update and links to the current order title', async () => {
  const repo = await seeded(
    bag('Alpha', {
      roastDate: null,
      distributor: 'Old title',
      orderRef: { orderId: 'order-1', itemId: 'X' },
    }),
  );
  const order: Order = {
    id: 'order-1',
    ownerUid: 'demo',
    viewerUids: [],
    title: 'Current title',
    date: '2026-12-04',
    currency: 'USD',
    fxRate: 1,
    tariffPct: 0,
    items: [],
    extras: [],
    participants: ['A'],
    alloc: {},
    payments: [],
    v: 1,
  };
  await repo.commit([{ kind: 'set', path: 'orders/order-1', data: { ...order } }]);
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/bag/Alpha');
  const link = await screen.findByRole('link', { name: 'From order: Current title' });
  expect(link.getAttribute('href')).toBe('/orders/order-1');

  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  const sheet = screen.getByRole('dialog', { name: 'Edit bag' });
  fireEvent.change(within(sheet).getByLabelText('Roast date'), { target: { value: '2026-11-30' } });
  fireEvent.change(within(sheet).getByLabelText('Note'), { target: { value: 'Use for espresso' } });
  fireEvent.click(within(sheet).getByRole('button', { name: 'Save bag' }));

  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(commit).toHaveBeenCalledExactlyOnceWith([
    {
      kind: 'update',
      path: 'users/demo/bags/Alpha',
      fields: { roastDate: '2026-11-30', note: 'Use for espresso' },
    },
  ]);
  expect(screen.getByText(/^Nov 30/)).toBeTruthy();
  expect(screen.getByText('Use for espresso')).toBeTruthy();
  expect(await repo.getCollection('users/demo/logs')).toEqual({});
});

it('shows the current month limit for shelf quick-repeat before queuing brew or bag writes', async () => {
  const repo = await seeded(bag('Alpha', { lastDoseG: 18 }));
  const today = dateKeyInZone(new Date(), 'America/Los_Angeles');
  const month = today.slice(0, 7);
  await repo.commit([
    {
      kind: 'set',
      path: 'users/demo/logs/' + month,
      data: {
        v: 1,
        entries: Array.from({ length: 2000 }, (_, id) => ({
          id: String(id),
          bagId: 'Alpha',
          at: today + 'T12:00:00Z',
          kind: 'brew',
          grams: 1,
        })),
      },
    },
  ]);
  const subscribe = vi.spyOn(repo, 'subscribeDoc');
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/shelf');
  await screen.findByText('Datura Alpha');
  fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
  await waitFor(() =>
    expect(subscribe.mock.calls.some(([path]) => path === 'users/demo/logs/' + month)).toBe(true),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Repeat 18 g' }));
  expect(await screen.findByText(/usage log is full/)).toBeTruthy();
  expect(commit).not.toHaveBeenCalled();
});
