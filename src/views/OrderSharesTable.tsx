import { Card } from '../components/index.ts';
import { formatCents, formatGrams } from '../lib/format/index.ts';
import type { personShares } from '../lib/splits/index.ts';
import type { Person } from '../types.ts';
import './orders.css';

export function OrderSharesTable({
  shares,
  participants,
  people,
}: {
  shares: ReturnType<typeof personShares>;
  participants: string[];
  people: Person[];
}) {
  const total = Object.values(shares).reduce((sum, share) => sum + share.totalCents, 0);
  const names = new Map(people.map((person) => [person.id, person.name]));
  return (
    <Card>
      <div className="order-table-scroll" role="region" aria-label="Order shares" tabIndex={0}>
        <table className="order-table order-shares tabular" aria-label="Per-person shares">
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Grams</th>
              <th scope="col">Coffee</th>
              <th scope="col">Extras</th>
              <th scope="col" className="order-shares__total">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {participants.map((id) => {
              const share = shares[id];
              return (
                <tr key={id}>
                  <th scope="row">{names.get(id) ?? 'Unknown'}</th>
                  <td>{formatGrams(share.grams)}</td>
                  <td>{formatCents(share.coffeeCents)}</td>
                  <td>{formatCents(share.extrasCents)}</td>
                  <td className="order-shares__total">{formatCents(share.totalCents)}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={4}>
                Order total
              </th>
              <td className="order-shares__total">{formatCents(total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}
