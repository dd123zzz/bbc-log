// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import type { Repo } from '../data/repo.ts';
import { planToOrder } from '../lib/planner/index.ts';
import { equalAlloc, saveOrderOps } from '../lib/splits/index.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';
import type { Bag, Order, OrderItem, Person } from '../types.ts';

afterEach(cleanup);

const people: Person[] = [
  { id: 'A', name: 'A', initials: 'AA', email: 'owner@example.com' },
  { id: 'B', name: 'B', initials: 'BB', email: 'b@example.com', uid: 'uid-b' },
  { id: 'C', name: 'C', initials: 'CC' },
  { id: 'D', name: 'D', initials: 'DD', email: 'd@example.com', uid: 'uid-d' },
];

async function seeded() {
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    ...savePeopleOps('demo', people, 'A'),
    {
      kind: 'update',
      path: 'users/demo',
      fields: {
        accessRevision: 2,
        grants: {
          'uid-b': { personId: 'B', revision: 1 },
          'uid-d': { personId: 'D', revision: 2 },
        },
      },
    },
  ]);
  return repo;
}

function renderAt(repo: Repo, path: string, state: unknown = null) {
  window.history.replaceState({ usr: state }, '', '#' + path);
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
}

it('opens a blank order with a hint when a plan from router state already exists', async () => {
  const repo = await seeded();
  const plannedOrder = planToOrder(
    { coffees: [], people: 1 },
    {
      id: 'already-saved',
      title: 'Old plan',
      date: '2026-12-04',
      ownerUid: 'demo',
      participants: ['A'],
      newItemId: () => 'item',
    },
  );
  await repo.commit([
    { kind: 'set', path: `orders/${plannedOrder.id}`, data: { ...plannedOrder } },
  ]);
  renderAt(repo, '/orders/new', { plannedOrder });
  expect((await screen.findByLabelText<HTMLInputElement>('Title')).value).toBe('');
  expect(screen.getByText('This plan was already saved. Start a new order below.')).toBeTruthy();
  expect((await repo.getCollection<Order>('orders'))[plannedOrder.id].title).toBe('Old plan');
});

function enter(label: string, value: string, scope: HTMLElement = document.body) {
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
}

function addItem(index: number, name: string, grams: string, price: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Add item' }));
  const item = screen.getByRole('group', { name: 'Item ' + index });
  enter('Roaster', 'Test Roaster', item);
  enter('Name', name, item);
  enter('Grams per bag', grams, item);
  enter('Quantity', '1', item);
  enter('Unit price', price, item);
}

function expectShares() {
  const table = screen.getByRole('table', { name: 'Per-person shares' });
  for (const [name, total] of [
    ['A', '$23.68'],
    ['B', '$23.67'],
    ['C', '$23.65'],
    ['D', '$11.00'],
    ['Order total', '$82.00'],
  ]) {
    const row = within(table).getByRole('rowheader', { name }).closest('tr')!;
    expect(within(row).getAllByRole('cell').at(-1)?.textContent).toBe(total);
  }
}

it('creates Order 1 through the editor in one batch and shows the proven shares and Shelf bags', async () => {
  const repo = await seeded();
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders');
  fireEvent.click(await screen.findByRole('button', { name: 'New order' }));
  await screen.findByLabelText('Title');
  enter('Title', 'Coffee order');
  enter('Seller', 'Roastful');
  enter('Date', '2026-12-04');

  const me = screen.getByRole<HTMLInputElement>('checkbox', { name: 'A (Me)' });
  expect(me.checked && me.disabled).toBe(true);
  addItem(1, 'Coffee X', '100', '40');
  for (const person of ['B', 'C', 'D']) {
    fireEvent.click(screen.getByRole('checkbox', { name: person }));
  }
  expect(screen.getByLabelText<HTMLInputElement>('Coffee X allocation for A').value).toBe('25');
  addItem(2, 'Coffee Y', '200', '30');
  enter('Coffee Y allocation for D', '0');
  expect(screen.getByText('200.0 of 200.0 g allocated')).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'Add extra' }));
  enter('Label', 'Shipping');
  enter('USD amount', '12');
  expectShares();

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Coffee order' });
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(3);
  const [order] = Object.values(await repo.getCollection<Order>('orders'));
  expect(order.viewerUids).toEqual(['uid-b', 'uid-d']);
  expect(order.people).toEqual({
    A: { name: 'A', initials: 'AA', email: 'owner@example.com' },
    B: { name: 'B', initials: 'BB', email: 'b@example.com', uid: 'uid-b' },
    C: { name: 'C', initials: 'CC' },
    D: { name: 'D', initials: 'DD', email: 'd@example.com', uid: 'uid-d' },
  });
  await act(() =>
    repo.commit([{ kind: 'update', path: 'users/demo', fields: { 'directory.people': [] } }]),
  );
  expectShares();

  // A new order starts Ordered, so its bags are in transit and stay off the Shelf.
  expect(order.status).toBe('ordered');
  expect(order.seller).toBe('Roastful');
  const bags = Object.values(await repo.getCollection<Bag>('users/demo/bags'));
  expect(bags.map(({ grams, costCents }) => [grams, costCents])).toEqual([
    [25, 1100],
    [66.7, 1268],
  ]);
  expect(bags.every((bag) => bag.distributor === 'Roastful' && bag.inTransit === true)).toBe(true);
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  expect(screen.queryByRole('list', { name: 'Active bags' })).toBeNull();

  // Marking it received moves both bags onto the Shelf at their landed cost.
  fireEvent.click(screen.getByRole('link', { name: 'Orders' }));
  fireEvent.click(await screen.findByRole('link', { name: /Coffee order/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Save received' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  const shelf = await screen.findByRole('list', { name: 'Active bags' });
  for (const [name, grams, price] of [
    ['Coffee X', '25.0 g', '$0.440/g'],
    ['Coffee Y', '66.7 g', '$0.190/g'],
  ]) {
    const row = within(shelf).getByRole('link', { name: new RegExp(name) });
    expect(within(row).getByText(grams)).toBeTruthy();
    expect(within(row).getByText(price)).toBeTruthy();
  }
});

it('preserves 10 g left after a title edit and blocks an allocation below usage', async () => {
  const repo = await seeded();
  const item: OrderItem = {
    id: 'X',
    roaster: 'Test Roaster',
    name: 'Coffee X',
    bagGrams: 25,
    qty: 1,
    unitPrice: 11,
  };
  const order: Order = {
    id: 'order-1',
    title: 'Coffee order',
    ownerUid: 'demo',
    viewerUids: [],
    currency: 'USD',
    date: '2026-12-04',
    fxRate: 1,
    tariffPct: 0,
    items: [item],
    extras: [],
    participants: ['A'],
    alloc: { X: equalAlloc(item, ['A']) },
    payments: [],
    v: 1,
  };
  await repo.commit(
    saveOrderOps('demo', order, 'A', { newBagId: () => 'bag-x', existingBags: [] }),
  );
  const commit = vi.spyOn(repo, 'commit');
  renderAt(repo, '/orders/order-1');

  const bags = await screen.findByRole('list', { name: 'My bags' });
  fireEvent.click(within(bags).getByRole('link'));
  await screen.findByRole('heading', { name: 'Test Roaster Coffee X' });
  fireEvent.click(screen.getByRole('button', { name: 'Log brew' }));
  enter('Grams', '15');
  fireEvent.click(screen.getByRole('button', { name: 'Save brew' }));
  await screen.findByText('Brew 15.0 g from shelf');

  fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Orders' }));
  const orders = await screen.findByRole('list', { name: 'Orders' });
  fireEvent.click(within(orders).getByRole('link', { name: /Coffee order/ }));
  fireEvent.click(await screen.findByRole('link', { name: 'Edit' }));
  await screen.findByLabelText('Title');
  enter('Title', 'Renamed coffee order');
  const beforeSave = commit.mock.calls.length;
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  await screen.findByRole('heading', { name: 'Renamed coffee order' });
  expect(commit.mock.calls.length).toBe(beforeSave + 1);
  expect(within(screen.getByRole('list', { name: 'My bags' })).getByText('10.0 g')).toBeTruthy();
  expect((await repo.getCollection<Bag>('users/demo/bags'))['bag-x'].consumedG).toBe(15);

  fireEvent.click(screen.getByRole('link', { name: 'Edit' }));
  await screen.findByLabelText('Coffee X allocation for A');
  enter('Coffee X allocation for A', '10');
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect((await screen.findByRole('alert')).textContent).toMatch(/already had more coffee used/i);
  expect(commit.mock.calls.length).toBe(beforeSave + 1);
});

it('shows an alert and disables Save for a priced item with no allocated grams', async () => {
  const repo = await seeded();
  renderAt(repo, '/orders/new');
  await screen.findByLabelText('Title');
  enter('Title', 'Coffee order');
  addItem(1, 'Coffee X', '100', '40');
  enter('Coffee X allocation for A', '0');
  expect(screen.getByRole('alert').textContent).toBe('Coffee X needs allocated grams');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true);
});

it('edits the foreign currency rate and saves the exact EUR breakdown', async () => {
  const repo = await seeded();
  renderAt(repo, '/orders/new');
  await screen.findByLabelText('Title');
  expect(screen.getByLabelText<HTMLInputElement>('Currency').value).toBe('USD');
  expect(screen.queryByLabelText(/USD per 1/)).toBeNull();
  enter('Title', 'EUR order');
  enter('Currency', 'EUR');
  enter('USD per 1 EUR', '1.10');
  enter('Tariff %', '15');
  addItem(1, 'Coffee', '100', '50');
  await waitFor(() =>
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  const costs = await screen.findByRole('table', { name: 'Item costs' });
  expect(
    within(costs)
      .getAllByRole('cell')
      .map((cell) => cell.textContent),
  ).toEqual(['$55.00', '$8.25', '$63.25']);
});

it('requires a fresh rate when switching away from USD', async () => {
  const repo = await seeded();
  renderAt(repo, '/orders/new');
  await screen.findByLabelText('Title');
  enter('Title', 'Coffee order');
  addItem(1, 'Coffee', '100', '50');
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save' });
  expect(save.disabled).toBe(false);

  enter('Currency', 'EUR');
  expect(screen.getByLabelText<HTMLInputElement>('USD per 1 EUR').value).toBe('');
  expect(screen.getByRole('alert').textContent).toBe('Enter the exchange rate (USD per 1 EUR)');
  expect(save.disabled).toBe(true);
  enter('USD per 1 EUR', '1.10');
  expect(save.disabled).toBe(false);

  enter('Currency', 'USD');
  expect(save.disabled).toBe(false);
  enter('Currency', 'EUR');
  expect(screen.getByLabelText<HTMLInputElement>('USD per 1 EUR').value).toBe('');
  expect(save.disabled).toBe(true);
});
