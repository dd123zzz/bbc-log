// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { paidOrder } from '../lib/settle/settleFixtures.ts';
import type { Order } from '../types.ts';

afterEach(cleanup);

const shared: Order = {
  ...paidOrder('shared', '2026-12-04', ['o', 'd'], 100, [['o', 8000]]),
  ownerUid: 'owner-1',
  title: 'Shared coffee order',
  people: {
    o: { name: 'Daniel', initials: 'D' },
    d: { name: 'Me', initials: 'ME', email: 'demo@example.com' },
  },
  viewerEmails: ['demo@example.com'],
};

const unrelated: Order = {
  ...shared,
  id: 'unrelated',
  title: 'Unrelated order',
  ownerUid: 'someone-else',
  viewerEmails: ['other@example.com'],
};

async function seedOrders(...orders: Order[]) {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit(
    orders.map((order) => ({ kind: 'set', path: 'orders/' + order.id, data: { ...order } })),
  );
  return repo;
}

function open(repo: Repo, path: string) {
  window.history.replaceState(null, '', '#' + path);
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
}

it('shows an $80 order and its $40 share read-only, then shows the viewer’s balance', async () => {
  const repo = await seedOrders(shared, unrelated);
  const commit = vi.spyOn(repo, 'commit');
  const subscribe = vi.spyOn(repo, 'subscribeCollection');
  open(repo, '/orders');
  const list = within(await screen.findByRole('list', { name: 'Shared with me' }));
  expect(list.getAllByRole('link')).toHaveLength(1);
  const queries = subscribe.mock.calls
    .filter(([path]) => path === 'orders')
    .map((call) => call[2]?.where);
  expect(queries).toContainEqual([['ownerUid', '==', 'demo']]);
  expect(queries).toContainEqual([['viewerEmails', 'array-contains', 'demo@example.com']]);
  fireEvent.click(list.getByRole('link', { name: /Shared coffee order/ }));

  await screen.findByRole('heading', { name: 'Shared coffee order' });
  const shares = within(screen.getByRole('table', { name: 'Per-person shares' }));
  for (const name of ['Daniel', 'Me']) {
    const row = shares.getByRole('rowheader', { name }).closest('tr')!;
    expect(within(row).getAllByRole('cell').at(-1)?.textContent).toBe('$40.00');
  }
  expect(screen.getByText('Daniel → Seller')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Edit|Record|Delete/ })).toBeNull();

  fireEvent.click(screen.getByRole('link', { name: '‹ Orders' }));
  fireEvent.click(await screen.findByRole('link', { name: /Balances/ }));
  const owner = within(await screen.findByRole('region', { name: 'With Daniel' }));
  expect(owner.getByText('You pay Daniel $40.00')).toBeTruthy();
  expect(owner.queryByRole('button')).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it.each([
  ['/orders/unrelated', 'Order not found.'],
  ['/orders/shared/edit', 'Order not found.'],
])('protects the direct link %s without creating People settings', async (path, message) => {
  const repo = await seedOrders(shared, unrelated);
  const commit = vi.spyOn(repo, 'commit');
  open(repo, path);
  expect(await screen.findByText(message)).toBeTruthy();
  expect(screen.queryByText('Shared coffee order')).toBeNull();
  expect(screen.queryByLabelText('Title')).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it('nets opposite debts for the same owner without combining other owners’ orders', async () => {
  const other: Order = {
    ...shared,
    id: 'other-owner',
    ownerUid: 'someone-else',
    people: { ...shared.people, o: { name: 'Casey', initials: 'C' } },
  };
  const reverse: Order = {
    ...shared,
    ...paidOrder('reverse', '2026-12-05', ['o', 'd'], 100, [['d', 5600]]),
    ownerUid: shared.ownerUid,
    viewerEmails: shared.viewerEmails,
  };
  open(await seedOrders(shared, reverse, other), '/balances');
  const daniel = within(await screen.findByRole('region', { name: 'With Daniel' }));
  const casey = within(screen.getByRole('region', { name: 'With Casey' }));
  expect(daniel.getByText('You pay Daniel $12.00')).toBeTruthy();
  expect(casey.getByText('You pay Casey $40.00')).toBeTruthy();
});
