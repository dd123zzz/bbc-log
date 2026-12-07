// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { paidOrder } from '../lib/settle/settleFixtures.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Invite, Order } from '../types.ts';

afterEach(cleanup);

const shared: Order = {
  ...paidOrder('shared', '2026-12-04', ['o', 'd'], 100, [['o', 8000]]),
  ownerUid: 'owner-1',
  title: 'Shared coffee order',
  people: {
    o: { name: 'Daniel', initials: 'D' },
    d: { name: 'Me', initials: 'ME', email: 'demo@example.com', uid: 'demo' },
  },
  viewerUids: ['demo'],
  viewerGrants: ['1'],
};

const unrelated: Order = {
  ...shared,
  id: 'unrelated',
  title: 'Unrelated order',
  ownerUid: 'stranger',
  viewerUids: ['demo'],
};

const danielInvite: Invite = {
  code: 'ABCD1234EFGH',
  ownerUid: 'owner-1',
  ownerName: 'Daniel',
  personId: 'd',
  personName: 'Me',
  status: 'approved',
  createdAt: '2026-12-04T00:00:00Z',
  claimedUid: 'demo',
  claimedEmail: 'demo@example.com',
  claimVersion: 1,
  approvedRevision: 1,
  v: 1,
};

async function seedOrders(orders: Order[], invites: Invite[] = [danielInvite]) {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    ...orders.map((order) => ({
      kind: 'set' as const,
      path: 'orders/' + order.id,
      data: { ...order },
    })),
    ...invites.map((invite) => ({
      kind: 'set' as const,
      path: 'invites/' + invite.code,
      data: { ...invite },
    })),
  ]);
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
  const repo = await seedOrders([
    {
      ...shared,
      people: {
        o: { name: 'Me', initials: 'ME' },
        d: { name: 'JZ', initials: 'JZ', uid: 'demo' },
      },
    },
    unrelated,
  ]);
  const commit = vi.spyOn(repo, 'commit');
  const subscribe = vi.spyOn(repo, 'subscribeCollection');
  open(repo, '/orders');
  const list = within(await screen.findByRole('list', { name: 'Shared with me' }));
  expect(screen.getByRole('link', { name: 'Balances You owe $40.00' })).toBeTruthy();
  expect(list.getAllByRole('link')).toHaveLength(1);
  expect(screen.queryByText('Unrelated order')).toBeNull();
  expect(
    subscribe.mock.calls.some(
      ([path, , options]) =>
        path === 'invites' &&
        options?.where?.some(
          ([field, op, uid]) => field === 'claimedUid' && op === '==' && uid === 'demo',
        ),
    ),
  ).toBe(true);
  const queries = subscribe.mock.calls
    .filter(([path]) => path === 'orders')
    .map((call) => call[2]?.where);
  expect(queries).toContainEqual([['ownerUid', '==', 'demo']]);
  expect(queries).toContainEqual([
    ['ownerUid', '==', 'owner-1'],
    ['viewerGrants', 'array-contains', '1'],
  ]);
  expect(queries).toHaveLength(2);
  fireEvent.click(list.getByRole('link', { name: /Shared coffee order/ }));

  await screen.findByRole('heading', { name: 'Shared coffee order' });
  const shares = within(screen.getByRole('table', { name: 'Per-person shares' }));
  for (const name of ['Daniel', 'JZ']) {
    const row = shares.getByRole('rowheader', { name }).closest('tr')!;
    expect(within(row).getAllByRole('cell').at(-1)?.textContent).toBe('$40.00');
  }
  expect(shares.queryByRole('rowheader', { name: 'Me' })).toBeNull();
  expect(screen.getByText('Daniel → Seller')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  expect(screen.queryByRole('button', { name: /Edit|Record|Delete/ })).toBeNull();

  fireEvent.click(screen.getByRole('link', { name: '‹ Orders' }));
  fireEvent.click(await screen.findByRole('link', { name: /Balances/ }));
  const owner = within(await screen.findByRole('region', { name: 'With Daniel' }));
  expect(screen.getByText('You owe $40.00')).toBeTruthy();
  expect(owner.getByText('You pay Daniel $40.00')).toBeTruthy();
  expect(owner.queryByRole('button')).toBeNull();
  expect(commit).not.toHaveBeenCalled();
});

it('includes both directions in the balance summary and updates it when sharing ends', async () => {
  const personal = paidOrder('own', '2026-12-04', ['self', 'friend'], 100, [['self', 8000]]);
  const repo = await seedOrders([personal, shared]);
  await repo.commit(savePeopleOps('demo', [{ id: 'self', name: 'Me', initials: 'ME' }], 'self'));
  open(repo, '/orders');
  const summary = await screen.findByRole('link', {
    name: "Balances You owe $40.00 · You're owed $40.00",
  });
  fireEvent.click(summary);
  expect(await screen.findByText("You owe $40.00 · You're owed $40.00")).toBeTruthy();
  expect(screen.queryByText('All settled')).toBeNull();

  await act(() =>
    repo.commit([
      {
        kind: 'update',
        path: 'invites/' + danielInvite.code,
        fields: { status: 'revoked' },
      },
    ]),
  );
  expect(await screen.findByText("You're owed $40.00")).toBeTruthy();
  expect(screen.queryByRole('region', { name: 'With Daniel' })).toBeNull();
});

it('includes the unpaid portion of a shared order in the balance summary', async () => {
  open(await seedOrders([{ ...shared, payments: [] }]), '/balances');
  expect(await screen.findByText('You owe $40.00')).toBeTruthy();
  expect(screen.queryByText('All settled')).toBeNull();
});

it.each([
  ['/orders/unrelated', 'Order not found.'],
  ['/orders/shared/edit', 'Order not found.'],
])('protects the direct link %s without creating People settings', async (path, message) => {
  const repo = await seedOrders([shared, unrelated]);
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
    viewerUids: shared.viewerUids,
  };
  const caseyInvite: Invite = {
    ...danielInvite,
    code: 'ABCD1234EFGJ',
    ownerUid: other.ownerUid,
    ownerName: 'casey@example.com',
  };
  open(await seedOrders([shared, reverse, other], [danielInvite, caseyInvite]), '/balances');
  const daniel = within(await screen.findByRole('region', { name: 'With Daniel' }));
  const casey = within(screen.getByRole('region', { name: 'With Casey' }));
  expect(daniel.getByText('You pay Daniel $12.00')).toBeTruthy();
  expect(casey.getByText('You pay Casey $40.00')).toBeTruthy();
});

it.each<Invite['status']>(['claimed', 'rejected', 'revoked'])(
  'keeps a listed order hidden when the invite is %s',
  async (status) => {
    open(await seedOrders([shared], [{ ...danielInvite, status }]), '/orders/shared');
    expect(await screen.findByText('Order not found.')).toBeTruthy();
    expect(screen.queryByText('Shared coffee order')).toBeNull();
  },
);

it('hides an open direct link after revocation even if the order still carries its grant', async () => {
  const repo = await seedOrders([shared]);
  open(repo, '/orders/shared');
  await screen.findByRole('heading', { name: 'Shared coffee order' });
  await act(() =>
    repo.commit([
      {
        kind: 'update',
        path: 'invites/' + danielInvite.code,
        fields: { status: 'revoked' },
      },
    ]),
  );
  expect(await screen.findByText('Order not found.')).toBeTruthy();
  await act(() =>
    repo.commit([
      {
        kind: 'update',
        path: 'invites/' + danielInvite.code,
        fields: { status: 'approved', approvedRevision: 3, claimVersion: 2 },
      },
    ]),
  );
  expect(screen.getByText('Order not found.')).toBeTruthy();
});

it('hides a legacy approved invite with no bound claim evidence', async () => {
  const legacy = { ...danielInvite };
  delete legacy.claimVersion;
  open(await seedOrders([shared], [legacy]), '/orders/shared');
  expect(await screen.findByText('Order not found.')).toBeTruthy();
});
