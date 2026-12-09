// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { makeUsageCtx } from '../hooks/useUsage.ts';
import type { Bag, Order, Settings } from '../types.ts';
import { savePeopleOps, saveThemeOps } from '../lib/writes/settings.ts';

afterEach(cleanup);

async function openPlanner(seedPeople = true) {
  const repo = createMemoryRepo({ storage: null });
  if (seedPeople) {
    await repo.commit(
      savePeopleOps(
        'demo',
        ['Me', 'B', 'C', 'D', 'E'].map((name) => ({
          id: name,
          name,
          initials: name,
        })),
        'Me',
      ),
    );
  } else {
    await repo.commit(saveThemeOps('demo', 'system'));
  }
  const commit = vi.spyOn(repo, 'commit');
  window.history.replaceState(null, '', '#/orders');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );
  fireEvent.click(await screen.findByRole('link', { name: 'Plan an order' }));
  await screen.findByRole('group', { name: 'Participants' });
  return { repo, commit };
}

function coffeeRow(name: string) {
  return within(screen.getByRole('group', { name }));
}

function fillProofPlan() {
  const participants = within(screen.getByRole('group', { name: 'Participants' }));
  for (const name of ['B', 'C', 'D', 'E']) {
    fireEvent.click(participants.getByRole('checkbox', { name }));
  }
  const add = screen.getByRole('button', { name: 'Add coffee' });
  fireEvent.click(add);
  fireEvent.click(add);
  const fields = ['Roaster', 'Name', 'Grams per bag', 'Bag price ($)', 'Desired grams per person'];
  const proof = [
    ['Test Roaster', 'Coffee P', '125', '40', '50'],
    ['Test Roaster', 'Coffee Q', '250', '30', '50'],
    ['Test Roaster', 'Coffee R', '200', '25', '0'],
  ];
  proof.forEach((values, index) => {
    const row = coffeeRow(`Coffee ${index + 1}`);
    values.forEach((value, field) =>
      fireEvent.change(row.getByLabelText(fields[field]), { target: { value } }),
    );
  });
}

it('shows the fixed per-coffee results, totals, and recalculates when E is removed', async () => {
  const { commit } = await openPlanner();
  const me = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Me' });
  expect(me.checked && me.disabled).toBe(true);
  fillProofPlan();

  expect(screen.getByText('5 people')).toBeTruthy();
  for (const [name, results] of [
    [
      'Coffee P',
      ['2 bags', '$80.00', '$16.00 each', '50 g each', 'Drop to 25 g each to buy 1 fewer bag'],
    ],
    ['Coffee Q', ['1 bag', '$30.00', '$6.00 each', '50 g each', "Can't buy fewer"]],
    ['Coffee R', ['0 bags', '$0.00', '—']],
  ] as const) {
    for (const result of results) expect(coffeeRow(name).getByText(result)).toBeTruthy();
  }
  expect(screen.getByText('100 g each · $110.00 total · $22.00 each')).toBeTruthy();

  fireEvent.click(screen.getByRole('checkbox', { name: 'E' }));
  expect(screen.getByText('4 people')).toBeTruthy();
  for (const result of ['2 bags', '$20.00 each', '62.5 g each']) {
    expect(coffeeRow('Coffee P').getByText(result)).toBeTruthy();
  }
  expect(commit).not.toHaveBeenCalled();
});

it('shows a planner error inline and lets the user remove an invalid row', async () => {
  await openPlanner();
  fillProofPlan();
  const row = coffeeRow('Coffee P');
  fireEvent.change(row.getByLabelText('Grams per bag'), { target: { value: '0' } });
  expect(row.getByRole('alert').textContent).toBe(
    'Bag grams must be positive for a planned purchase',
  );
  fireEvent.click(row.getByRole('button', { name: 'Remove Coffee P' }));
  expect(screen.queryByRole('group', { name: 'Coffee P' })).toBeNull();
  expect(screen.getByText('50 g each · $30.00 total · $6.00 each')).toBeTruthy();
});

it('requires a coffee name and roaster before opening the order editor', async () => {
  await openPlanner();
  fillProofPlan();
  const row = coffeeRow('Coffee P');
  const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Continue to order' });
  for (const label of ['Name', 'Roaster']) {
    const field = row.getByLabelText<HTMLInputElement>(label);
    const value = field.value;
    fireEvent.change(field, { target: { value: ' ' } });
    expect(row.getByRole('alert').textContent).toBe('Enter a roaster and coffee name.');
    expect(next.disabled).toBe(true);
    fireEvent.change(field, { target: { value } });
    expect(next.disabled).toBe(false);
  }
});

it('keeps a dirty draft when navigation is canceled and discards it when confirmed', async () => {
  const { commit } = await openPlanner();
  fireEvent.change(coffeeRow('Coffee 1').getByLabelText('Name'), { target: { value: 'Coffee P' } });
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  const confirm = within(await screen.findByRole('dialog', { name: 'Discard plan?' }));
  fireEvent.click(confirm.getByRole('button', { name: 'Keep editing' }));
  expect(coffeeRow('Coffee P').getByLabelText<HTMLInputElement>('Name').value).toBe('Coffee P');

  fireEvent.click(screen.getByRole('link', { name: '‹ Orders' }));
  const discard = within(await screen.findByRole('dialog', { name: 'Discard plan?' }));
  fireEvent.click(discard.getByRole('button', { name: 'Discard plan' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Plan an order' }));
  expect((await screen.findByLabelText<HTMLInputElement>('Name')).value).toBe('');
  expect(commit).not.toHaveBeenCalled();
});

it('prefills the existing editor, then saves the order and both Shelf bags in one batch', async () => {
  const { repo, commit } = await openPlanner();
  fillProofPlan();
  const today = makeUsageCtx('demo').today;
  fireEvent.click(screen.getByRole('button', { name: 'Continue to order' }));

  await screen.findByRole('heading', { name: 'New order' });
  const title = await screen.findByLabelText<HTMLInputElement>('Title');
  expect(title.value).toBe('Planned order ' + today);
  expect(screen.getByLabelText<HTMLInputElement>('Date').value).toBe(today);
  expect(screen.getByLabelText<HTMLInputElement>('Seller').value).toBe('');
  const items = screen.getAllByRole('group', { name: /^Item \d+$/ });
  expect(
    items.map((group) => [
      within(group).getByLabelText<HTMLInputElement>('Name').value,
      within(group).getByLabelText<HTMLInputElement>('Quantity').value,
    ]),
  ).toEqual([
    ['Coffee P', '2'],
    ['Coffee Q', '1'],
  ]);

  const participants = within(screen.getByRole('group', { name: 'Participants' }));
  expect(participants.getAllByRole('checkbox', { checked: true })).toHaveLength(5);
  const shares = within(screen.getByRole('table', { name: 'Per-person shares' }));
  for (const person of ['Me', 'B', 'C', 'D', 'E']) {
    const row = shares.getByRole('rowheader', { name: person }).closest('tr')!;
    expect(within(row).getAllByRole('cell').at(-1)?.textContent).toBe('$22.00');
  }
  const total = shares.getByRole('rowheader', { name: 'Order total' }).closest('tr')!;
  expect(within(total).getByRole('cell').textContent).toBe('$110.00');
  expect(commit).not.toHaveBeenCalled();
  expect(await repo.getCollection('orders')).toEqual({});
  expect(await repo.getCollection('users/demo/bags')).toEqual({});

  fireEvent.change(title, { target: { value: 'Edited planned order' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: 'Edited planned order' });
  const [order] = Object.values(await repo.getCollection<Order>('orders'));
  expect(order.id).toMatch(/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i);
  expect(order.participants).toEqual(['Me', 'B', 'C', 'D', 'E']);
  expect(commit).toHaveBeenCalledTimes(1);
  const ops = commit.mock.calls[0][0];
  expect(ops).toHaveLength(3);
  expect(ops[0].path).toBe('orders/' + order.id);
  expect(commit.mock.calls[0][1]).toEqual({ ifAbsent: ops[0].path });
  expect(ops.slice(1).every(({ path }) => path.startsWith('users/demo/bags/'))).toBe(true);

  // A planned order starts Ordered, so its bags are in transit and stay off the Shelf.
  expect(order.status).toBe('ordered');
  const bags = Object.values(await repo.getCollection<Bag>('users/demo/bags'));
  expect(bags.every((bag) => bag.inTransit === true)).toBe(true);
  const priced = Object.fromEntries(bags.map((bag) => [bag.name, bag.costCents]));
  expect(priced).toEqual({ 'Coffee P': 1600, 'Coffee Q': 600 });
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  expect(screen.queryByRole('list', { name: 'Active bags' })).toBeNull();

  // Marking it received moves both bags onto the Shelf at their landed cost.
  fireEvent.click(screen.getByRole('link', { name: 'Orders' }));
  fireEvent.click(await screen.findByRole('link', { name: /Edited planned order/ }));
  fireEvent.click(await screen.findByRole('button', { name: 'Mark received' }));
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Save received' }),
  );
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  const shelf = within(await screen.findByRole('list', { name: 'Active bags' }));
  for (const [name, price, perGram] of [
    ['Coffee P', '$16.00', '$0.320/g'],
    ['Coffee Q', '$6.00', '$0.120/g'],
  ]) {
    const bag = within(shelf.getByRole('link', { name: new RegExp(name) }));
    for (const text of ['50.0 g', price, perGram]) expect(bag.getByText(text)).toBeTruthy();
  }
});

it('checks a first-time plan by document ID and creates Me only in the save batch', async () => {
  const { repo, commit } = await openPlanner(false);
  const subscribeDoc = vi.spyOn(repo, 'subscribeDoc');
  const row = coffeeRow('Coffee 1');
  for (const [label, value] of [
    ['Roaster', 'Test Roaster'],
    ['Name', 'Coffee P'],
    ['Grams per bag', '125'],
    ['Bag price ($)', '40'],
    ['Desired grams per person', '50'],
  ]) {
    fireEvent.change(row.getByLabelText(label), { target: { value } });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Continue to order' }));
  expect((await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Me' })).checked).toBe(
    true,
  );
  expect(commit).not.toHaveBeenCalled();
  expect(subscribeDoc).toHaveBeenCalledWith(
    expect.stringMatching(/^orders\//),
    expect.any(Function),
    expect.any(Function),
  );
  expect(await repo.getCollection('users')).toEqual({ demo: { theme: 'system', v: 1 } });

  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('heading', { name: /^Planned order/ });
  expect(commit).toHaveBeenCalledTimes(1);
  expect(commit.mock.calls[0][0]).toHaveLength(3);
  const { demo: settings } = await repo.getCollection<Settings>('users');
  const [order] = Object.values(await repo.getCollection<Order>('orders'));
  expect(commit.mock.calls[0][1]).toEqual({ ifAbsent: `orders/${order.id}` });
  expect(settings?.directory?.people).toEqual([
    { id: order.participants[0], name: 'Me', initials: 'ME' },
  ]);
  expect(settings?.directory?.selfId).toBe(order.participants[0]);
});
