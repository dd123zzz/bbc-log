// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { RepoProvider } from '../data/RepoProvider.tsx';
import type { Invite } from '../types.ts';

afterEach(cleanup);

it('prompts a new account to join and tracks the owner’s decision', async () => {
  const repo = createMemoryRepo({ storage: null });
  const invite: Invite = {
    code: 'ABCDEFGH1JK1',
    ownerUid: 'owner-1',
    ownerName: 'Daniel',
    personId: 'B',
    personName: 'Bee',
    createdAt: '2026-12-05T01:00:00.000Z',
    status: 'open',
    v: 1,
  };
  const path = 'invites/' + invite.code;
  await repo.commit([{ kind: 'set', path, data: { ...invite } }]);
  const commit = vi.spyOn(repo, 'commit');
  window.history.replaceState(null, '', '#/shelf');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  expect(
    await screen.findByText("Joining someone's ledger? Enter an invite code in Settings."),
  ).toBeTruthy();

  fireEvent.click(screen.getByRole('link', { name: 'Settings' }));
  fireEvent.change(await screen.findByLabelText('Invite code'), {
    target: { value: ' abcd-efgh-ijkl ' },
  });
  expect(await screen.findByText('From Daniel, as Bee')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Join' }));
  expect(await screen.findByText('Waiting for Daniel to approve')).toBeTruthy();
  expect(commit).toHaveBeenCalledExactlyOnceWith([
    {
      kind: 'update',
      path,
      fields: {
        status: 'claimed',
        claimedUid: 'demo',
        claimedEmail: 'demo@example.com',
        claimVersion: 1,
      },
    },
  ]);

  await act(() =>
    repo.commit([{ kind: 'update', path, fields: { status: 'approved', approvedRevision: 1 } }]),
  );
  expect(await screen.findByText('Approved')).toBeTruthy();
  await act(() => repo.commit([{ kind: 'update', path, fields: { status: 'revoked' } }]));
  expect(await screen.findByText('Not approved')).toBeTruthy();

  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  await screen.findByRole('heading', { name: 'Shelf' });
  expect(
    screen.queryByText("Joining someone's ledger? Enter an invite code in Settings."),
  ).toBeNull();
});
