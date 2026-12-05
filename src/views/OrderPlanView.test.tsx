// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';

afterEach(cleanup);

async function openPlanner() {
  const repo = createMemoryRepo({ storage: null });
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

function coffeeRow(index: number) {
  return within(screen.getByRole('group', { name: 'Coffee ' + index }));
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
    const row = coffeeRow(index + 1);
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
  for (const [index, results] of [
    [1, ['2 bags', '$80.00', '$16.00 each', '50 g each', 'Drop to 25 g each to buy 1 fewer bag']],
    [2, ['1 bag', '$30.00', '$6.00 each', '50 g each', "Can't buy fewer"]],
    [3, ['0 bags', '$0.00', '—']],
  ] as const) {
    for (const result of results) expect(coffeeRow(index).getByText(result)).toBeTruthy();
  }
  expect(screen.getByText('100 g each · $110.00 total · $22.00 each')).toBeTruthy();

  fireEvent.click(screen.getByRole('checkbox', { name: 'E' }));
  expect(screen.getByText('4 people')).toBeTruthy();
  for (const result of ['2 bags', '$20.00 each', '62.5 g each']) {
    expect(coffeeRow(1).getByText(result)).toBeTruthy();
  }
  expect(commit).not.toHaveBeenCalled();
});

it('shows a planner error inline and lets the user remove an invalid row', async () => {
  await openPlanner();
  fillProofPlan();
  const row = coffeeRow(1);
  fireEvent.change(row.getByLabelText('Grams per bag'), { target: { value: '0' } });
  expect(row.getByRole('alert').textContent).toBe(
    'Bag grams must be positive for a planned purchase',
  );
  fireEvent.click(row.getByRole('button', { name: 'Remove Coffee P' }));
  expect(screen.queryByRole('group', { name: 'Coffee 3' })).toBeNull();
  expect(screen.getByText('50 g each · $30.00 total · $6.00 each')).toBeTruthy();
});

it('keeps a dirty draft when navigation is canceled and discards it when confirmed', async () => {
  const { commit } = await openPlanner();
  fireEvent.change(coffeeRow(1).getByLabelText('Name'), { target: { value: 'Coffee P' } });
  fireEvent.click(screen.getByRole('link', { name: 'Shelf' }));
  const confirm = within(await screen.findByRole('dialog', { name: 'Discard plan?' }));
  fireEvent.click(confirm.getByRole('button', { name: 'Keep editing' }));
  expect(coffeeRow(1).getByLabelText<HTMLInputElement>('Name').value).toBe('Coffee P');

  fireEvent.click(screen.getByRole('link', { name: '‹ Orders' }));
  const discard = within(await screen.findByRole('dialog', { name: 'Discard plan?' }));
  fireEvent.click(discard.getByRole('button', { name: 'Discard plan' }));
  fireEvent.click(await screen.findByRole('link', { name: 'Plan an order' }));
  expect((await screen.findByLabelText<HTMLInputElement>('Name')).value).toBe('');
  expect(commit).not.toHaveBeenCalled();
});
