// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { o2 } from '../lib/settle/settleFixtures.ts';
import { personShares } from '../lib/splits/index.ts';
import { OrderSharesTable } from './OrderSharesTable.tsx';

afterEach(cleanup);

it('marks the Total header, participant totals, and order total as sticky', () => {
  render(<OrderSharesTable shares={personShares(o2)} participants={o2.participants} people={[]} />);
  const table = within(screen.getByRole('table', { name: 'Per-person shares' }));
  expect(
    table.getByRole('columnheader', { name: 'Total' }).classList.contains('order-shares__total'),
  ).toBe(true);
  for (const row of table.getAllByRole('row').slice(1)) {
    const cells = within(row).getAllByRole('cell');
    expect(cells.at(-1)?.classList.contains('order-shares__total')).toBe(true);
    expect(cells.slice(0, -1).some((cell) => cell.classList.contains('order-shares__total'))).toBe(
      false,
    );
  }
});
