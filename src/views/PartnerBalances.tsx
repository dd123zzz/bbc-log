import { Card, ListGroup, ListRow } from '../components/index.ts';
import { formatCents } from '../lib/format/index.ts';
import type { SharedBalanceGroup } from '../lib/settle/balanceSummary.ts';

export function PartnerBalances({
  groups,
  loading,
  error,
}: {
  groups: SharedBalanceGroup[];
  loading: boolean;
  error: Error | null;
}) {
  if (loading) return <p className="empty">Loading shared balances…</p>;
  return (
    <>
      {error && (
        <p role="alert" className="banner">
          {error.message}
        </p>
      )}
      {groups.length > 0 && <h2 className="section-title">Shared orders</h2>}
      {groups.map(({ uid, name, rows }) => {
        const label = 'With ' + name;
        return (
          <section key={uid} aria-label={label}>
            <h3 className="section-title">{label}</h3>
            {rows.length ? (
              <Card>
                <ListGroup>
                  {rows.map(({ key, other, amountCents }) => {
                    const amount = formatCents(Math.abs(amountCents));
                    const title =
                      amountCents < 0
                        ? `You pay ${other} ${amount}`
                        : amountCents > 0
                          ? `${other} pays you ${amount}`
                          : `You and ${other} are even`;
                    return <ListRow key={key} title={title} />;
                  })}
                </ListGroup>
              </Card>
            ) : (
              <p className="empty">No shared order debts between participants.</p>
            )}
          </section>
        );
      })}
    </>
  );
}
