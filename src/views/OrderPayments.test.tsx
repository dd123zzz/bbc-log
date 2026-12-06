// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { makeUsageCtx } from '../hooks/useUsage.ts';
import { o2 } from '../lib/settle/settleFixtures.ts';
import type { Payment } from '../types.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';

afterEach(cleanup);

async function renderOrder(payments: Payment[] = []) {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    ...savePeopleOps(
      'demo',
      [
        { id: 'A', name: 'Me', initials: 'ME' },
        { id: 'C', name: 'C', initials: 'CC' },
      ],
      'A',
    ),
    { kind: 'set', path: 'orders/O2', data: { ...o2, payments } },
  ]);
  window.history.replaceState(null, '', '#/orders/O2');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  await screen.findByRole('table', { name: 'Order balances' });
  return repo;
}

function myBalance() {
  const table = within(screen.getByRole('table', { name: 'Order balances' }));
  return within(table.getByRole('rowheader', { name: 'Me' }).closest('tr')!).getByRole('cell');
}

it('records and deletes a seller payment in one batch each, restoring the original balances', async () => {
  const repo = await renderOrder();
  const commit = vi.spyOn(repo, 'commit');
  expect(myBalance().textContent).toBe('−$10.00 owes');
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  expect(form.getByLabelText<HTMLInputElement>('Date').value).toBe(makeUsageCtx('demo').today);
  fireEvent.change(form.getByLabelText('Amount ($)'), { target: { value: '20' } });
  fireEvent.change(form.getByLabelText('Date'), { target: { value: '2026-11-11' } });
  fireEvent.click(form.getByRole('button', { name: 'Save' }));

  const list = within(await screen.findByRole('list', { name: 'Payments' }));
  expect(list.getByText('Me → Seller')).toBeTruthy();
  expect(list.getByText('$20.00')).toBeTruthy();
  expect(list.getByText('2026-11-11')).toBeTruthy();
  expect(myBalance().textContent).toBe('+$10.00 owed');
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(1);

  fireEvent.click(list.getByRole('button', { name: 'Delete payment Me to Seller $20.00' }));
  const confirmation = within(screen.getByRole('dialog', { name: 'Delete payment' }));
  expect(confirmation.getByText('Delete this $20.00 payment?')).toBeTruthy();
  fireEvent.click(confirmation.getByRole('button', { name: 'Delete payment' }));
  await screen.findByText('No payments yet.');
  expect(myBalance().textContent).toBe('−$10.00 owes');
  expect(commit).toHaveBeenCalledTimes(2);
  expect(commit.mock.calls[1][0]).toHaveLength(1);
});

it('clears errors on edits and prevents another save while the payment is pending', async () => {
  const repo = await renderOrder();
  const original = repo.commit;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const commit = vi.spyOn(repo, 'commit').mockImplementation(async (ops) => {
    await gate;
    await original(ops);
  });

  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  const save = form.getByRole<HTMLButtonElement>('button', { name: 'Save' });
  fireEvent.click(save);
  expect(await form.findByRole('alert')).toBeTruthy();
  expect(commit).not.toHaveBeenCalled();

  fireEvent.change(form.getByLabelText('Amount ($)'), { target: { value: '20' } });
  expect(form.queryByRole('alert')).toBeNull();
  fireEvent.click(save);
  expect(save.disabled).toBe(true);
  fireEvent.click(save);
  expect(commit).toHaveBeenCalledTimes(1);
  await act(async () => {
    release();
  });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});

it('explains the payment limit in the dialog before queuing a write', async () => {
  const payments = Array.from({ length: 500 }, (_, id) => ({
    ...o2.payments[0],
    id: 'paid-' + id,
    amountCents: 1,
  }));
  const repo = await renderOrder(payments);
  const commit = vi.spyOn(repo, 'commit');
  fireEvent.click(screen.getByRole('button', { name: 'Record payment' }));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  fireEvent.change(form.getByLabelText('Amount ($)'), { target: { value: '20' } });
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  expect((await form.findByRole('alert')).textContent).toMatch(/500 payments.*Remove a payment/);
  expect(commit).not.toHaveBeenCalled();
});
