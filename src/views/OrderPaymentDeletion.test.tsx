// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { o1 } from '../lib/settle/settleFixtures.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Payment } from '../types.ts';

afterEach(cleanup);

async function openDelete() {
  const repo = createMemoryRepo({ storage: null });
  const payment: Payment = { id: 'transfer', from: 'C', to: 'A', amountCents: 2500, at: o1.date };
  await repo.commit([
    ...savePeopleOps(
      'demo',
      o1.participants.map((id) => ({ id, name: id === 'A' ? 'Me' : id, initials: id })),
      'A',
    ),
    { kind: 'set', path: 'orders/O1', data: { ...o1, payments: [...o1.payments, payment] } },
  ]);
  const commit = vi.spyOn(repo, 'commit');
  window.history.replaceState(null, '', '#/orders/O1');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Delete payment C to Me $25.00' }));
  const sheet = within(screen.getByRole('dialog', { name: 'Delete payment' }));
  async function setPayments(payments: Payment[]) {
    await act(() => repo.commit([{ kind: 'update', path: 'orders/O1', fields: { payments } }]));
    commit.mockClear();
  }
  return { commit, payment, setPayments, sheet };
}

it('removes the current payment contents when the same id changed while the sheet was open', async () => {
  const { commit, payment, setPayments, sheet } = await openDelete();
  const changed = { ...payment, amountCents: 1500 };
  await setPayments([...o1.payments, changed]);
  expect(sheet.getByText('Delete this $15.00 payment?')).toBeTruthy();
  fireEvent.click(sheet.getByRole('button', { name: 'Delete payment' }));
  await screen.findByRole('button', { name: 'Delete payment Me to Seller $60.00' });
  expect(screen.queryByRole('button', { name: 'Delete payment C to Me $15.00' })).toBeNull();
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toEqual([
    {
      kind: 'update',
      path: 'orders/O1',
      fields: { payments: { __op: 'arrayRemove', items: [changed] } },
    },
  ]);
});

it('shows an inline message and commits nothing when the selected payment is gone', async () => {
  const { commit, setPayments, sheet } = await openDelete();
  await setPayments(o1.payments);
  fireEvent.click(sheet.getByRole('button', { name: 'Delete payment' }));
  expect((await sheet.findByRole('alert')).textContent).toBe('This payment was already deleted');
  expect(commit).not.toHaveBeenCalled();
});
