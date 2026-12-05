// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { equalAlloc, saveOrderOps } from '../lib/splits/index.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Order, OrderItem } from '../types.ts';
import OrderView from './OrderView.tsx';
import OrdersView from './OrdersView.tsx';

afterEach(cleanup);

it('lists newest orders first and opens the EUR order cost breakdown', async () => {
  const repo = createMemoryRepo({ storage: null });
  const item: OrderItem = {
    id: 'coffee',
    roaster: 'Test Roaster',
    name: 'Coffee',
    qty: 1,
    unitPrice: 50,
    bagGrams: 100,
  };
  const order: Order = {
    id: 'euro',
    ownerUid: 'demo',
    viewerEmails: [],
    title: 'European order',
    date: '2026-12-04',
    currency: 'EUR',
    fxRate: 1.1,
    tariffPct: 15,
    items: [item],
    extras: [],
    participants: ['A'],
    alloc: { coffee: equalAlloc(item, ['A']) },
    payments: [],
    v: 1,
  };
  const older = { ...order, id: 'older', title: 'Older order', date: '2026-11-04' };
  await repo.commit([
    ...savePeopleOps('demo', [{ id: 'A', name: 'A', initials: 'AA' }], 'A'),
    ...saveOrderOps('demo', older, 'A', { newBagId: () => 'older-bag', existingBags: [] }),
    ...saveOrderOps('demo', order, 'A', { newBagId: () => 'euro-bag', existingBags: [] }),
  ]);
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <MemoryRouter initialEntries={['/orders']}>
          <Routes>
            <Route path="/orders" element={<OrdersView />} />
            <Route path="/orders/:id" element={<OrderView />} />
          </Routes>
        </MemoryRouter>
      </RepoProvider>
    </AuthProvider>,
  );
  const list = await screen.findByRole('list', { name: 'Orders' });
  const links = within(list).getAllByRole('link');
  expect(links[0].textContent).toContain('European order');
  expect(links[0].textContent).toContain('2026-12-04 · 1 item');
  expect(links[0].textContent).toContain('My share $63.25');
  expect(links[1].textContent).toContain('Older order');

  fireEvent.click(links[0]);
  const costs = await screen.findByRole('table', { name: 'Item costs' });
  expect(
    within(costs)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['$55.00', '$8.25', '$63.25']);
  expect(screen.getByRole('heading', { name: 'Payments' })).toBeTruthy();
  expect(
    within(screen.getByRole('list', { name: 'My bags' }))
      .getByRole('link')
      .getAttribute('href'),
  ).toBe('/bag/euro-bag');
});

it('shows a fallback row for a corrupt order in the list and detail', async () => {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    {
      kind: 'set',
      path: 'orders/corrupt',
      data: {
        id: 'corrupt',
        ownerUid: 'demo',
        title: 'Corrupt order',
        date: '2026-11-20',
        currency: 'USD',
        fxRate: 0,
        tariffPct: 0,
        participants: ['A'],
        items: [],
        extras: [],
        payments: [],
        alloc: {},
        viewerEmails: [],
        v: 1,
      },
    },
  ]);
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <MemoryRouter initialEntries={['/orders']}>
          <Routes>
            <Route path="/orders" element={<OrdersView />} />
            <Route path="/orders/:id" element={<OrderView />} />
          </Routes>
        </MemoryRouter>
      </RepoProvider>
    </AuthProvider>,
  );

  const list = await screen.findByRole('list', { name: 'Orders' });
  expect(within(list).getByText("Couldn't calculate this order")).toBeTruthy();
  fireEvent.click(within(list).getByRole('link', { name: /Corrupt order/ }));
  const fallback = await screen.findByRole('list', { name: 'Order calculation' });
  expect(within(fallback).getByText("Couldn't calculate this order")).toBeTruthy();
});
