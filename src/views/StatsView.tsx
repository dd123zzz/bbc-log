import { useMemo } from 'react';
import { Card, LargeTitle, ListGroup, ListRow, RoastAgeChip } from '../components/index.ts';
import { useAccountBalances } from '../hooks/useAccountBalances.ts';
import { useBags } from '../hooks/useBags.ts';
import { useToday } from '../hooks/useToday.ts';
import { formatCents, formatGrams, formatPerGram } from '../lib/format/index.ts';
import { buildDashboard } from '../lib/stats/dashboard.ts';
import type { NameSpend } from '../lib/stats/index.ts';
import { bagLabel } from './sheets/helpers.ts';
import './dashboard.css';
import './views.css';

const monthFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

function Breakdown({ title, rows }: { title: string; rows: NameSpend[] }) {
  return (
    <div>
      <h2 className="section-title">{title}</h2>
      <Card>
        <ListGroup aria-label={title}>
          {rows.map(({ key, name, cents }) => (
            <ListRow key={key} title={name || 'Unspecified'} trailing={formatCents(cents)} />
          ))}
        </ListGroup>
      </Card>
    </div>
  );
}

function MonthlySpend({ months }: { months: ReturnType<typeof buildDashboard>['months'] }) {
  const peakPrice = months.reduce((highest, { centsPerGram }) => {
    return Math.max(highest, centsPerGram ?? 0);
  }, 0);
  return (
    <>
      <h2 className="section-title" id="monthly-spend-title">
        Monthly spend and price per gram
      </h2>
      {months.length ? (
        <Card>
          <table className="dashboard-months tabular" aria-labelledby="monthly-spend-title">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col">Spend</th>
                <th scope="col">Price per gram</th>
              </tr>
            </thead>
            <tbody>
              {months.map(({ month, cents, centsPerGram }) => (
                <tr key={month}>
                  <th scope="row">
                    <time dateTime={month}>{monthFormat.format(new Date(month + '-01'))}</time>
                  </th>
                  <td>{formatCents(cents)}</td>
                  <td>
                    {centsPerGram === null ? '—' : formatPerGram(centsPerGram)}
                    {centsPerGram !== null && peakPrice > 0 && (
                      <span className="dashboard-months__track" aria-hidden="true">
                        <span
                          style={{ width: (Math.max(0, centsPerGram) / peakPrice) * 100 + '%' }}
                        />
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      ) : (
        <p className="empty">No purchases yet.</p>
      )}
    </>
  );
}

export default function StatsView() {
  const { bags, error, loading } = useBags();
  const balances = useAccountBalances();
  const { rollingMonths } = balances.people.settings;
  const today = useToday();
  const dashboard = useMemo(
    () => buildDashboard(bags, today, rollingMonths),
    [bags, today, rollingMonths],
  );
  const { stock, oldestBags, months } = dashboard;
  const { owesCents, owedCents } = balances.amounts;
  const amountsUnavailable = balances.incomplete && owesCents === 0 && owedCents === 0;

  return (
    <>
      <LargeTitle title="Stats" />
      {error && (
        <p className="banner" role="alert">
          {error.message}
        </p>
      )}
      {loading && (
        <p className="empty" role="status">
          Loading inventory…
        </p>
      )}
      {!loading && !error && (
        <>
          <h2 className="section-title">Stock on hand</h2>
          <Card>
            <dl className="dashboard-metrics dashboard-metrics--three">
              <div>
                <dt>Total</dt>
                <dd>{formatGrams(stock.totalG)}</dd>
              </div>
              <div>
                <dt>Shelf</dt>
                <dd>{formatGrams(stock.shelfG)}</dd>
              </div>
              <div>
                <dt>Frozen</dt>
                <dd>{formatGrams(stock.frozenG)}</dd>
              </div>
            </dl>
          </Card>
          <h2 className="section-title">Spending</h2>
          <Card>
            <dl className="dashboard-metrics dashboard-metrics--three">
              <div>
                <dt>Total spent</dt>
                <dd>{formatCents(dashboard.totalSpendCents)}</dd>
              </div>
              <div>
                <dt>Average per purchase month</dt>
                <dd>{formatCents(dashboard.purchaseAverageCents)}</dd>
              </div>
              <div>
                <dt>{rollingMonths}-month rolling average</dt>
                <dd>
                  {balances.people.loading
                    ? '…'
                    : balances.people.error
                      ? 'Unavailable'
                      : formatCents(dashboard.rollingAverageCents)}
                </dd>
              </div>
            </dl>
          </Card>
        </>
      )}
      <h2 className="section-title">My open balances</h2>
      {balances.loading ? (
        <p className="empty" role="status">
          Loading balances…
        </p>
      ) : (
        <Card>
          {amountsUnavailable ? (
            <p className="dashboard-balance-note">Balances unavailable.</p>
          ) : (
            <dl className="dashboard-metrics">
              <div>
                <dt>You owe</dt>
                <dd>{formatCents(owesCents)}</dd>
              </div>
              <div>
                <dt>You&apos;re owed</dt>
                <dd>{formatCents(owedCents)}</dd>
              </div>
            </dl>
          )}
          {balances.incomplete && !amountsUnavailable && (
            <p className="dashboard-balance-note">Some balances couldn&apos;t be included.</p>
          )}
          <ListGroup>
            <ListRow title="View balances" to="/balances" />
          </ListGroup>
        </Card>
      )}
      {!loading && !error && (
        <>
          <MonthlySpend months={months} />
          {months.length > 0 && (
            <div className="dashboard-breakdowns">
              <Breakdown title="Spend by roaster" rows={dashboard.byRoaster} />
              <Breakdown title="Spend by seller" rows={dashboard.bySeller} />
            </div>
          )}
          <h2 className="section-title">Oldest open bags</h2>
          {oldestBags.length ? (
            <Card>
              <ListGroup aria-label="Oldest open bags">
                {oldestBags.slice(0, 5).map(({ bag, ageDays, frozen }) => (
                  <ListRow
                    key={bag.id}
                    to={'/bag/' + bag.id}
                    title={bagLabel(bag)}
                    detail={frozen ? 'Frozen' : 'On shelf'}
                    trailing={
                      <RoastAgeChip
                        days={ageDays}
                        variant={frozen ? 'frozen' : 'roast'}
                        peakWindow={bag}
                      />
                    }
                  />
                ))}
              </ListGroup>
            </Card>
          ) : (
            <p className="empty">No open bags with a roast date.</p>
          )}
        </>
      )}
    </>
  );
}
