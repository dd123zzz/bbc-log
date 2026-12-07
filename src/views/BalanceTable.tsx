import { Card } from '../components/index.ts';
import { formatCents } from '../lib/format/index.ts';
import type { BalanceAmounts } from '../lib/settle/balanceSummary.ts';
import './orders.css';

export function BalanceTable({
  label,
  ids,
  names,
  nets,
}: {
  label: string;
  ids: string[];
  names: ReadonlyMap<string, string>;
  nets: Record<string, number>;
}) {
  return (
    <Card>
      <table className="order-table tabular" aria-label={label}>
        <thead>
          <tr>
            <th scope="col">Person</th>
            <th scope="col">Balance</th>
          </tr>
        </thead>
        <tbody>
          {[...new Set([...ids, ...Object.keys(nets)])].map((id) => {
            const net = Object.hasOwn(nets, id) ? nets[id] : 0;
            return (
              <tr key={id}>
                <th scope="row">{names.get(id) ?? 'Unknown'}</th>
                <td data-net={Math.sign(net)}>
                  {net > 0
                    ? '+' + formatCents(net) + ' owed'
                    : net < 0
                      ? '−' + formatCents(-net) + ' owes'
                      : 'settled'}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}

export function MyNet({ net, settled = 'All settled' }: { net: number; settled?: string }) {
  return (
    <strong data-net={Math.sign(net)} className="tabular">
      {net > 0
        ? "You're owed " + formatCents(net)
        : net < 0
          ? 'You owe ' + formatCents(-net)
          : settled}
    </strong>
  );
}

export function BalanceSummary({
  owesCents,
  owedCents,
  incomplete,
}: BalanceAmounts & { incomplete: boolean }) {
  if (owesCents && owedCents) {
    return (
      <strong className="tabular">
        You owe {formatCents(owesCents)} · You&apos;re owed {formatCents(owedCents)}
      </strong>
    );
  }
  return (
    <MyNet net={owedCents - owesCents} settled={incomplete ? 'Balances unavailable' : undefined} />
  );
}
