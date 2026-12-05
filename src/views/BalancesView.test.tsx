// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import {
  o1,
  o2,
  o3,
  o4,
  o5,
  o6,
  o7,
  paidOrder,
  stage4People,
} from '../lib/settle/settleFixtures.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Order } from '../types.ts';

afterEach(cleanup);

async function renderOrders(orders: Order[], path = '/balances') {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    ...savePeopleOps(
      'demo',
      stage4People.map((id) => ({ id, name: id === 'A' ? 'Owner' : id, initials: id })),
      'A',
    ),
    ...orders.map((order) => ({
      kind: 'set' as const,
      path: 'orders/' + order.id,
      data: { ...order },
    })),
  ]);
  const commit = vi.spyOn(repo, 'commit');
  window.history.replaceState(null, '', '#' + path);
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  return commit;
}

async function pairs() {
  return within(await screen.findByRole('list', { name: 'Settle up' }));
}

function buttonFor(label: string, button: string) {
  return within(screen.getByText(label).closest('li')!).getByRole('button', { name: button });
}

it('shows the O1 card and row net, then updates balances after one single-op commit', async () => {
  const commit = await renderOrders([o1], '/orders');
  const summary = await screen.findByRole('link', { name: "Balances You're owed $35.00" });
  const orderList = within(screen.getByRole('list', { name: 'Orders' }));
  expect(orderList.getByText("You're owed $35.00")).toBeTruthy();
  fireEvent.click(summary);

  const list = await pairs();
  expect(
    list.getAllByRole('listitem').map((row) => within(row).getByText(/pays/).textContent),
  ).toEqual([
    'C pays Me $25.00 · 1 order',
    'D pays B $15.00 · 1 order',
    'D pays Me $10.00 · 1 order',
  ]);
  expect(screen.getByText("You're owed $35.00")).toBeTruthy();
  fireEvent.click(buttonFor('C pays Me $25.00 · 1 order', 'Record C pays Me $25.00'));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  expect(form.getByLabelText<HTMLInputElement>('Amount ($)').value).toBe('25.00');
  fireEvent.click(form.getByRole('button', { name: 'Save' }));

  await screen.findByText("You're owed $10.00");
  const table = within(screen.getByRole('table', { name: 'Per-person balances' }));
  const c = within(table.getByRole('rowheader', { name: 'C' }).closest('tr')!);
  expect(c.getByRole('cell').textContent).toBe('settled');
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(1);
});

it('validates the amount across O2 and O3 then records $20.00 with two ops in one commit', async () => {
  const commit = await renderOrders([o2, o3]);
  await pairs();
  fireEvent.click(buttonFor('C pays Me $20.00 · 2 orders', 'Record C pays Me $20.00'));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  const amount = form.getByLabelText<HTMLInputElement>('Amount ($)');
  expect(amount.value).toBe('20.00');
  expect(form.getByText('Up to $20.00 across 2 orders')).toBeTruthy();
  fireEvent.change(amount, { target: { value: '25' } });
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  expect((await form.findByRole('alert')).textContent).toContain('$20.00');
  expect(commit).not.toHaveBeenCalled();

  fireEvent.change(amount, { target: { value: '20' } });
  expect(form.queryByRole('alert')).toBeNull();
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  await screen.findByText('No order debts to settle.');
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(2);
});

it('closes out the two even order debts without moving money, in one commit', async () => {
  const commit = await renderOrders([o6, o7]);
  await pairs();
  const line = 'Me and B are even · 2 orders to close';
  fireEvent.click(buttonFor(line, 'Close out Me and B'));
  const confirmation = within(screen.getByRole('dialog', { name: 'Close out' }));
  expect(
    confirmation.getByText('Record offsetting payments on 2 orders? No money changes hands.'),
  ).toBeTruthy();
  fireEvent.click(confirmation.getByRole('button', { name: 'Close out' }));
  await waitFor(() => expect(screen.queryByText(line)).toBeNull());
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(2);
});

it('shows both debts in the chain and never suggests Me to D', async () => {
  await renderOrders([o4, o5]);
  const list = await pairs();
  expect(
    list.getAllByRole('listitem').map((row) => within(row).getByText(/pays/).textContent),
  ).toEqual(['Me pays B $20.00 · 1 order', 'B pays D $20.00 · 1 order']);
});

it('fixes the amount and records both directions when an offset leaves money owed', async () => {
  const commit = await renderOrders([
    o6,
    paidOrder('more', o7.date, ['A', 'B'], 20, [['A', 4000]]),
  ]);
  await pairs();
  fireEvent.click(buttonFor('B pays Me $10.00 · 2 orders', 'Record B pays Me $10.00'));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  const amount = form.getByLabelText<HTMLInputElement>('Amount ($)');
  expect(amount.value).toBe('10.00');
  expect(amount.readOnly).toBe(true);
  expect(form.getByText('Settles in full (debts go both ways)')).toBeTruthy();
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  await screen.findByText('No order debts to settle.');
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(2);
});
