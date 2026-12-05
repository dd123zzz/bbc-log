// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import App from '../App.tsx';
import { AuthProvider } from '../auth/AuthProvider.tsx';
import { RepoProvider } from '../data/RepoProvider.tsx';
import { createMemoryRepo } from '../data/memoryRepo.ts';
import { paidOrder } from '../lib/settle/settleFixtures.ts';
import { savePeopleOps } from '../lib/writes/settings.ts';

afterEach(cleanup);

it('shows names in the inline overpayment error and commits nothing', async () => {
  const me = crypto.randomUUID();
  const c = crypto.randomUUID();
  const repo = createMemoryRepo({ storage: null });
  await repo.commit([
    ...savePeopleOps(
      'demo',
      [
        { id: me, name: 'Owner', initials: 'O' },
        { id: c, name: 'C', initials: 'C' },
      ],
      me,
    ),
    ...['2026-11-10', '2026-11-20'].map((date) => ({
      kind: 'set' as const,
      path: 'orders/' + date,
      data: { ...paidOrder(date, date, [me, c], 20, [[me, 2000]]) },
    })),
  ]);
  const commit = vi.spyOn(repo, 'commit');
  window.history.replaceState(null, '', '#/balances');
  render(
    <AuthProvider demo>
      <RepoProvider repo={repo}>
        <App />
      </RepoProvider>
    </AuthProvider>,
  );

  const row = await screen.findByText('C pays Me $20.00 · 2 orders');
  fireEvent.click(within(row.closest('li')!).getByRole('button'));
  const form = within(screen.getByRole('dialog', { name: 'Record payment' }));
  fireEvent.change(form.getByLabelText('Amount ($)'), { target: { value: '25' } });
  fireEvent.click(form.getByRole('button', { name: 'Save' }));
  const error = (await form.findByRole('alert')).textContent;
  expect(error).toBe('C can pay Me at most $20.00 across open orders');
  expect(error).not.toContain(me);
  expect(error).not.toContain(c);
  expect(commit).not.toHaveBeenCalled();
});
