// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import { paidOrder } from '../lib/settle/settleFixtures.ts';
import type { Invite, Order, Settings } from '../types.ts';
import PeopleView from './PeopleView.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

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
    viewerUids: [],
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
    directory: { people: [{ ...me, email: 'me@example.com' }] },
  });
  expect(me.email).toBe('  Me@EXAMPLE.com  ');
});

it('requires selfId to reference one of the saved people', () => {
  expect(() => savePeopleOps('demo', [{ id: 'A', name: 'Me', initials: 'ME' }], 'B')).toThrow(
    'Self must be one of the people',
  );
});

it('invites, approves, and revokes access in one commit per action', async () => {
  const repo = createMemoryRepo({ storage: null });
  const me = { id: 'me', name: 'Daniel', initials: 'D' };
  const partner = { id: 'B', name: 'Bee', initials: 'BE' };
  const shared: Order = {
    ...paidOrder('O1', '2026-12-05', ['me', 'B'], 80, [['me', 8000]]),
    ownerUid: 'demo',
    people: { me, B: partner },
  };
  await repo.commit([
    ...savePeopleOps('demo', [me, partner], 'me'),
    { kind: 'set', path: 'orders/O1', data: { ...shared } },
  ]);
  const commit = vi.spyOn(repo, 'commit');
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  renderPeople(repo);

  fireEvent.click(await screen.findByRole('button', { name: 'Invite' }));
  expect(await screen.findByText('Invited')).toBeTruthy();
  expect(commit).toHaveBeenCalledTimes(1);
  const [invite] = Object.values(await repo.getCollection<Invite>('invites'));
  expect(invite).toMatchObject({ ownerUid: 'demo', ownerName: 'Daniel', status: 'open' });
  expect(screen.getByText(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
  await act(() =>
    repo.commit([
      {
        kind: 'update',
        path: 'invites/' + invite.code,
        fields: {
          status: 'claimed',
          claimedUid: 'uid-b',
          claimedEmail: 'bee@example.com',
          claimVersion: 1,
        },
      },
    ]),
  );

  commit.mockClear();
  expect(await screen.findByText('Unverified account email: bee@example.com')).toBeTruthy();
  expect(
    screen.getByText(
      /confirm with Bee directly \(in person or by message\) that it is their account/,
    ),
  ).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Approve' }).getAttribute('aria-describedby')).toBe(
    screen.getByText(/confirm with Bee directly/).id,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByText('Approved · bee@example.com')).toBeTruthy();
  expect(commit.mock.calls[0][1]).toEqual({ awaitServer: true });
  expect(await screen.findByText('Access approved for Bee. The server confirmed it.')).toBeTruthy();
  expect(confirm).toHaveBeenLastCalledWith(
    'Approve unverified account email bee@example.com? BBC Log does not check that this email belongs to Bee. Only continue if you have confirmed with Bee directly. It will give this account read access to 1 orders for Bee.',
  );
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(3);
  expect((await repo.getCollection<Settings>('users')).demo.grants?.['uid-b']).toEqual({
    personId: 'B',
    revision: 1,
  });
  expect((await repo.getCollection<Order>('orders')).O1.viewerUids).toEqual(['uid-b']);

  commit.mockClear();
  const lookup = vi
    .spyOn(repo, 'getCollection')
    .mockRejectedValueOnce(new Error('Connect to the internet to check existing data.'));
  fireEvent.click(screen.getByRole('button', { name: 'Revoke access' }));
  expect(
    await screen.findByText(
      'Access was not revoked for Bee. Connect to the internet to check existing data.',
    ),
  ).toBeTruthy();
  expect(lookup).toHaveBeenCalledWith('orders', { where: [['ownerUid', '==', 'demo']] });
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(commit).not.toHaveBeenCalled();
  expect(screen.getByText('Approved · bee@example.com')).toBeTruthy();
  expect((await repo.getCollection<Settings>('users')).demo.grants?.['uid-b']).toBeDefined();

  fireEvent.click(screen.getByRole('button', { name: 'Revoke access' }));
  expect(await screen.findByText('No access')).toBeTruthy();
  expect(confirm).toHaveBeenLastCalledWith('Revoke read access for Bee?');
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(3);
  expect((await repo.getCollection<Order>('orders')).O1.viewerUids).toEqual([]);
  expect((await repo.getCollection<Invite>('invites'))[invite.code].status).toBe('revoked');
});

it('keeps a legacy claim email out of the approval UI and lets the owner reopen the invite', async () => {
  const repo = createMemoryRepo({ storage: null });
  const uid = 'demo';
  const me = { id: 'A', name: 'Me', initials: 'ME' };
  const partner = { id: 'B', name: 'Bee', initials: 'BE', uid: 'old-uid' };
  await repo.commit([
    { kind: 'set', path: 'users/demo', data: { people: [me, partner], selfId: me.id, v: 1 } },
    {
      kind: 'set',
      path: 'invites/ABCDEFGH1JK1',
      data: {
        code: 'ABCDEFGH1JK1',
        ownerUid: uid,
        ownerName: me.name,
        personId: partner.id,
        personName: partner.name,
        status: 'approved',
        claimedUid: partner.uid,
        claimedEmail: 'legacy@example.com',
        createdAt: '2026-12-05T00:00:00Z',
        v: 1,
      },
    },
  ]);
  renderPeople(repo);
  expect(
    await screen.findByText('Ask Bee to claim the invite again before approving access.'),
  ).toBeTruthy();
  expect(screen.queryByText(/legacy@example.com/)).toBeNull();
  expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Reopen invite' }));
  expect(await screen.findByText('Invited')).toBeTruthy();
});

async function claimedRepo() {
  const repo = createMemoryRepo({ storage: null });
  const me = { id: 'me', name: 'Daniel', initials: 'D' };
  const partner = { id: 'B', name: 'Bee', initials: 'BE' };
  const shared: Order = {
    ...paidOrder('O1', '2026-12-05', ['me', 'B'], 80, [['me', 8000]]),
    ownerUid: 'demo',
    people: { me, B: partner },
  };
  await repo.commit([
    ...savePeopleOps('demo', [me, partner], 'me'),
    { kind: 'set', path: 'orders/O1', data: { ...shared } },
    {
      kind: 'set',
      path: 'invites/ABCDEFGH1JK1',
      data: {
        code: 'ABCDEFGH1JK1',
        ownerUid: 'demo',
        ownerName: 'Daniel',
        personId: 'B',
        personName: 'Bee',
        status: 'claimed',
        claimedUid: 'uid-b',
        claimedEmail: 'bee@example.com',
        claimVersion: 1,
        createdAt: '2026-12-05T00:00:00Z',
        v: 1,
      },
    },
  ]);
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  return repo;
}

it('shows a pending state and blocks a second approval until the server answers', async () => {
  const repo = await claimedRepo();
  let accept!: () => void;
  const real = repo.commit.bind(repo);
  const commit = vi.spyOn(repo, 'commit').mockImplementation(async (ops, options) => {
    await real(ops, options);
    await new Promise<void>((resolve) => {
      accept = resolve;
    });
  });
  renderPeople(repo);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
  expect((await screen.findByRole('status')).textContent).toBe(
    'Approving Bee. Waiting for the server to confirm…',
  );
  for (const button of screen.getAllByRole<HTMLButtonElement>('button', {
    name: /Revoke|Reject|Approve/,
  })) {
    expect(button.disabled).toBe(true);
    fireEvent.click(button);
  }
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][1]).toEqual({ awaitServer: true });

  await act(async () => accept());
  expect(await screen.findByText('Access approved for Bee. The server confirmed it.')).toBeTruthy();
});

it('shows the server error next to the action when an approval is refused', async () => {
  const repo = await claimedRepo();
  const real = repo.commit.bind(repo);
  vi.spyOn(repo, 'commit').mockImplementation(async (ops, options) => {
    if (options?.awaitServer) throw new Error('Missing or insufficient permissions.');
    return real(ops, options);
  });
  renderPeople(repo);
  fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
  const alert = await screen.findByRole('alert');
  expect(alert.textContent).toBe(
    'Access was not approved for Bee. Missing or insufficient permissions.',
  );
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(false);
  expect(screen.queryByText(/The server confirmed it/)).toBeNull();
});

it('rejects a claim with a server-confirmed commit', async () => {
  const repo = await claimedRepo();
  const commit = vi.spyOn(repo, 'commit');
  renderPeople(repo);
  fireEvent.click(await screen.findByRole('button', { name: 'Reject' }));
  expect(await screen.findByText('Claim rejected for Bee. The server confirmed it.')).toBeTruthy();
  expect(commit.mock.calls[0][1]).toEqual({ awaitServer: true });
});

function holdCommit(repo: Repo) {
  const real = repo.commit.bind(repo);
  const held: { settle: (error?: Error) => void } = { settle: () => {} };
  const commit = vi.spyOn(repo, 'commit').mockImplementation(async (ops, options) => {
    await real(ops, options);
    await new Promise<void>((resolve, reject) => {
      held.settle = (error) => (error ? reject(error) : resolve());
    });
  });
  return { commit, held };
}

it.each([
  [false, "Queued — this will apply when you're back online."],
  [true, 'Queued — still waiting for the server. This will apply when it responds.'],
])(
  'frees the page after a slow write is queued (online: %s) and still reports the result',
  async (online, message) => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(online);
    const repo = await claimedRepo();
    const { commit, held } = holdCommit(repo);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      renderPeople(repo);
      await act(() => vi.advanceTimersByTimeAsync(0));
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByRole('status').textContent).toMatch(/^Approving Bee/);
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add person' }).disabled).toBe(
        true,
      );

      await act(() => vi.advanceTimersByTimeAsync(4000));
      expect(screen.getByRole('status').textContent).toBe(message);
      // Unrelated controls work again, but the same action cannot be sent twice.
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Add person' }).disabled).toBe(
        false,
      );
      for (const name of ['Revoke access', 'Approve', 'Reject']) {
        const button = screen.queryByRole<HTMLButtonElement>('button', { name });
        if (button) {
          expect(button.disabled).toBe(true);
          fireEvent.click(button);
        }
      }
      expect(commit).toHaveBeenCalledTimes(1);

      await act(async () => {
        held.settle(new Error('Missing or insufficient permissions.'));
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(screen.getByRole('alert').textContent).toBe(
        'Access was not approved for Bee. Missing or insufficient permissions.',
      );
      expect(screen.getByRole('status').textContent).toBe('');
    } finally {
      vi.useRealTimers();
    }
  },
);

it('announces through an always-present status region and only shows pending after the owner confirms', async () => {
  const repo = await claimedRepo();
  vi.mocked(window.confirm).mockReturnValue(false);
  const commit = vi.spyOn(repo, 'commit');
  renderPeople(repo);
  const status = await screen.findByRole('status');
  expect(status.textContent).toBe('');
  commit.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  await vi.waitFor(() => expect(window.confirm).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('status')).toBe(status);
  expect(status.textContent).toBe('');
  expect(commit).not.toHaveBeenCalled();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Approve' }).disabled).toBe(false);
});
