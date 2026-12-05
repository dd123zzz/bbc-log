// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Order } from '../types.ts';
import PeopleView from './PeopleView.tsx';

afterEach(cleanup);

function renderPeople(repo: Repo) {
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <MemoryRouter>
          <PeopleView />
        </MemoryRouter>
      </RepoProvider>
    </AuthProvider>,
  );
}

it('sets up Me and saves an added person in a separate single batch', async () => {
  const repo = createMemoryRepo({ storage: null });
  const commit = vi.spyOn(repo, 'commit');
  renderPeople(repo);
  expect(await screen.findByRole('button', { name: 'Me ME' })).toBeTruthy();
  expect(commit).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole('button', { name: 'Add person' }));
  const dialog = screen.getByRole('dialog', { name: 'Add person' });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Bee' } });
  fireEvent.change(within(dialog).getByLabelText('Initials'), { target: { value: 'BE' } });
  fireEvent.change(within(dialog).getByLabelText('Email'), {
    target: { value: 'bee@example.com' },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save person' }));

  const row = await screen.findByRole('button', { name: /^Bee/ });
  expect(within(row).getByText('bee@example.com')).toBeTruthy();
  expect(within(row).getByText('BE')).toBeTruthy();
  expect(commit).toHaveBeenCalledTimes(2);
  expect(commit.mock.calls[1][0]).toHaveLength(1);
});

it('blocks removing a person used by an order', async () => {
  const repo = createMemoryRepo({ storage: null });
  const order: Order = {
    id: 'order',
    ownerUid: 'demo',
    viewerEmails: [],
    title: 'Group order',
    date: '2026-12-04',
    currency: 'USD',
    fxRate: 1,
    tariffPct: 0,
    items: [],
    extras: [],
    alloc: {},
    payments: [],
    participants: ['A', 'B'],
    v: 1,
  };
  await repo.commit([
    ...savePeopleOps(
      'demo',
      [
        { id: 'A', name: 'A', initials: 'AA' },
        { id: 'B', name: 'B', initials: 'BB' },
      ],
      'A',
    ),
    { kind: 'set', path: 'orders/order', data: { ...order } },
  ]);
  const commit = vi.spyOn(repo, 'commit');
  renderPeople(repo);
  fireEvent.click(await screen.findByRole('button', { name: 'B BB' }));

  const dialog = screen.getByRole('dialog', { name: 'Edit person' });
  expect(within(dialog).getByText('B appears in an order and cannot be removed.')).toBeTruthy();
  const remove = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Remove person' });
  expect(remove.disabled).toBe(true);
  fireEvent.click(remove);
  expect(commit).not.toHaveBeenCalled();
});

it('trims and lowercases emails in the settings write builder', async () => {
  const repo = createMemoryRepo({ storage: null });
  const me = { id: 'A', name: 'Me', initials: 'ME', email: '  Me@EXAMPLE.com  ' };
  await repo.commit(savePeopleOps('demo', [me], me.id));
  expect((await repo.getCollection('users')).demo).toMatchObject({
    people: [{ ...me, email: 'me@example.com' }],
  });
  expect(me.email).toBe('  Me@EXAMPLE.com  ');
});

it('requires selfId to reference one of the saved people', () => {
  expect(() => savePeopleOps('demo', [{ id: 'A', name: 'Me', initials: 'ME' }], 'B')).toThrow(
    'Self must be one of the people',
  );
});
