import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import {
  Button,
  Card,
  GramsBar,
  LargeTitle,
  ListGroup,
  ListRow,
  RoastAgeChip,
  Sheet,
} from '../components/index.ts';
import { openedFromFreezer, openedFromOrders } from '../components/navOrigin.ts';
import { useBags, useLogs } from '../hooks/useBags.ts';
import { useOrder } from '../hooks/useOrders.ts';
import { useUsage } from '../hooks/useUsage.ts';
import { formatCents, formatGrams, formatPerGram, formatRoastDate } from '../lib/format/index.ts';
import {
  activePortions,
  costPerGramCents,
  currentG,
  frozenG,
  roastAgeDays,
  shelfG,
} from '../lib/inventory/index.ts';
import { dateKeyInZone } from '../lib/shelf/index.ts';
import { deleteEntry } from '../lib/writes/usage.ts';
import type { LogEntry } from '../types.ts';
import { CorrectSheet } from './sheets/CorrectSheet.tsx';
import { EditBagSheet } from './sheets/EditBagSheet.tsx';
import { FreezeSheet } from './sheets/FreezeSheet.tsx';
import { LogBrewSheet } from './sheets/LogBrewSheet.tsx';
import { bagLabel } from './sheets/helpers.ts';
import './views.css';

function describe(e: LogEntry): string {
  const where = e.portionId !== undefined ? 'frozen' : 'shelf';
  if (e.kind === 'brew') return `Brew ${formatGrams(e.grams)} from ${where}`;
  if (e.kind === 'freeze') return `Froze ${formatGrams(e.grams)}`;
  const sign = e.grams > 0 ? '+' : '';
  return `Corrected ${sign}${formatGrams(e.grams)} used on ${where}`;
}

export default function BagView() {
  const { id = '' } = useParams();
  const { state } = useLocation();
  const { bags, loading } = useBags();
  const { months, loading: logsLoading } = useLogs();
  const { today, apply } = useUsage({ append: false });
  const bag = bags.find((b) => b.id === id);
  // A bag still on the way isn't on the Shelf, so its way back is the order it belongs to.
  const orderId = bag?.orderRef?.orderId;
  const back =
    orderId !== undefined && (bag?.inTransit === true || openedFromOrders(state))
      ? { to: '/orders/' + orderId, label: '‹ Order' }
      : openedFromFreezer(state)
        ? { to: '/freezer', label: '‹ Freezer' }
        : { to: '/shelf', label: '‹ Shelf' };
  const { data: order } = useOrder(bag?.orderRef?.orderId);
  const [sheet, setSheet] = useState<'brew' | 'correct' | 'freeze' | 'edit' | 'roastDate' | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ entry: LogEntry; month: string } | null>(null);
  const roastedRef = useRef<HTMLDivElement>(null);
  const roastRowRef = useRef<HTMLDivElement>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());

  const history = useMemo(() => {
    const out: { entry: LogEntry; month: string }[] = [];
    for (const [month, doc] of Object.entries(months)) {
      for (const entry of doc.entries ?? []) if (entry.bagId === id) out.push({ entry, month });
    }
    return out.sort((a, b) => b.entry.at.localeCompare(a.entry.at));
  }, [months, id]);

  // When a sheet closes and its opener is gone (the "Add roast date" button unmounts once the date
  // is saved), focus would fall to <body>. Park it on the roast summary instead.
  const sheetOpen = sheet !== null;
  const hadSheet = useRef(false);
  useEffect(() => {
    if (sheetOpen) {
      hadSheet.current = true;
      return;
    }
    if (!hadSheet.current) return;
    hadSheet.current = false;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    (roastedRef.current ?? roastRowRef.current)?.focus({ preventScroll: true });
  }, [sheetOpen]);

  if (!bag) {
    return (
      <>
        <Link to={back.to} className="back-link">
          {back.label}
        </Link>
        <LargeTitle title="Bag" />
        <p className="empty">{loading ? 'Loading…' : 'Bag not found.'}</p>
      </>
    );
  }

  const left = currentG(bag);
  const portions = activePortions(bag);
  const remove = (entry: LogEntry, month: string) => {
    if (pendingIds.has(entry.id)) return;
    const latest = Object.values(months).flatMap((m) => m.entries ?? []);
    const setPending = (on: boolean) =>
      setPendingIds((prev) => {
        const next = new Set(prev);
        if (on) next.add(entry.id);
        else next.delete(entry.id);
        return next;
      });
    const err = apply(
      (ctx) => deleteEntry(ctx, bag, entry, month, latest),
      setError,
      () => setPending(false),
    );
    if (!err) setPending(true);
    setError(err);
  };

  return (
    <>
      <Link to={back.to} className="back-link">
        {back.label}
      </Link>
      <LargeTitle title={bagLabel(bag)}>
        <Button variant="secondary" onClick={() => setSheet('edit')}>
          Edit
        </Button>
      </LargeTitle>
      {error && (
        <p role="alert" className="banner">
          {error}
        </p>
      )}
      <Card className="bag-summary">
        {bag.orderRef && (
          <Link className="bag-summary__order" to={'/orders/' + bag.orderRef.orderId}>
            From order: {order?.title ?? (bag.distributor || 'Order')}
          </Link>
        )}
        <GramsBar value={left} total={bag.grams} label="Grams left" />
        <dl className="stats">
          <div>
            <dt>Left</dt>
            <dd>{formatGrams(left)}</dd>
          </div>
          {bag.inTransit ? (
            <div>
              <dt>Status</dt>
              <dd>On the way</dd>
            </div>
          ) : (
            <>
              <div>
                <dt>Shelf</dt>
                <dd>{formatGrams(shelfG(bag))}</dd>
              </div>
              <div>
                <dt>Frozen</dt>
                <dd>{formatGrams(frozenG(bag))}</dd>
              </div>
            </>
          )}
          <div>
            <dt>Cost</dt>
            <dd>
              {formatCents(bag.costCents)} · {formatPerGram(costPerGramCents(bag))}
            </dd>
          </div>
          {bag.roastDate && (
            <div ref={roastedRef} tabIndex={-1} className="stats__roasted">
              <dt>Roasted</dt>
              <dd>
                <time dateTime={bag.roastDate}>{formatRoastDate(bag.roastDate, today)}</time>
              </dd>
            </div>
          )}
        </dl>
        {bag.note && <p className="bag-summary__note">{bag.note}</p>}
        <div ref={roastRowRef} tabIndex={-1} className="roast-row">
          <RoastAgeChip days={roastAgeDays(bag, today)} peakWindow={bag} />
          {bag.roastDate === null && (
            <>
              <span className="roast-row__date">Roast date: not set</span>
              <Button variant="secondary" onClick={() => setSheet('roastDate')}>
                Add roast date
              </Button>
            </>
          )}
        </div>
        {!bag.inTransit && (
          <div className="actions">
            <Button onClick={() => setSheet('brew')}>Log brew</Button>
            <Button variant="secondary" onClick={() => setSheet('correct')}>
              Correct
            </Button>
            <Button variant="secondary" onClick={() => setSheet('freeze')}>
              Freeze
            </Button>
          </div>
        )}
      </Card>

      {portions.length > 0 && (
        <>
          <h2 className="section-title">Frozen portions</h2>
          <Card>
            <ListGroup aria-label="Frozen portions">
              {portions.map(([pid, p]) => (
                <ListRow
                  key={pid}
                  title={`Frozen ${p.frozenOn}`}
                  trailing={formatGrams(Math.round((p.grams - p.consumedG) * 10) / 10)}
                />
              ))}
            </ListGroup>
          </Card>
        </>
      )}

      <h2 className="section-title">Log</h2>
      {logsLoading ? (
        <p className="empty">Loading…</p>
      ) : history.length === 0 ? (
        <p className="empty">No entries yet.</p>
      ) : (
        <Card>
          <ListGroup aria-label="Log history">
            {history.map(({ entry, month }) => (
              <ListRow
                key={entry.id}
                title={describe(entry)}
                detail={dateKeyInZone(new Date(entry.at), 'America/Los_Angeles')}
                actions={
                  <button
                    type="button"
                    className="list-row__link list-row__link--danger"
                    aria-label={`Delete entry: ${describe(entry)}`}
                    disabled={pendingIds.has(entry.id)}
                    onClick={() => setConfirm({ entry, month })}
                  >
                    Delete
                  </button>
                }
              />
            ))}
          </ListGroup>
        </Card>
      )}

      {confirm && (
        <Sheet open onClose={() => setConfirm(null)} title="Delete entry">
          <p>
            {confirm.entry.kind === 'brew'
              ? `Delete this brew? This puts ${formatGrams(confirm.entry.grams)} back.`
              : confirm.entry.kind === 'freeze'
                ? 'Delete this freeze? The portions go back on the shelf.'
                : 'Delete this correction?'}
          </p>
          <Button
            className="btn--danger"
            onClick={() => {
              const c = confirm;
              setConfirm(null);
              remove(c.entry, c.month);
            }}
          >
            Delete
          </Button>
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
        </Sheet>
      )}

      {(sheet === 'edit' || sheet === 'roastDate') && (
        <EditBagSheet
          bag={bag}
          focus={sheet === 'roastDate' ? 'roastDate' : undefined}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'brew' && (
        <LogBrewSheet
          bags={[bag]}
          initialBagId={bag.id}
          onClose={() => setSheet(null)}
          onAsyncError={setError}
        />
      )}
      {sheet === 'correct' && (
        <CorrectSheet bag={bag} onClose={() => setSheet(null)} onAsyncError={setError} />
      )}
      {sheet === 'freeze' && (
        <FreezeSheet bag={bag} onClose={() => setSheet(null)} onAsyncError={setError} />
      )}
    </>
  );
}
