import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Button,
  Card,
  GramsBar,
  LargeTitle,
  ListGroup,
  ListRow,
  RoastAgeChip,
} from '../components/index.ts';
import { useBags, useLogs } from '../hooks/useBags.ts';
import { useUsage } from '../hooks/useUsage.ts';
import { formatCents, formatGrams, formatPerGram } from '../lib/format/index.ts';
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
  const { bags, loading } = useBags();
  const { months } = useLogs();
  const { today, apply } = useUsage();
  const bag = bags.find((b) => b.id === id);
  const [sheet, setSheet] = useState<'brew' | 'correct' | 'freeze' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const history = useMemo(() => {
    const out: { entry: LogEntry; month: string }[] = [];
    for (const [month, doc] of Object.entries(months)) {
      for (const entry of doc.entries ?? []) if (entry.bagId === id) out.push({ entry, month });
    }
    return out.sort((a, b) => b.entry.at.localeCompare(a.entry.at));
  }, [months, id]);

  if (!bag) {
    return (
      <>
        <Link to="/shelf" className="back-link">
          ‹ Shelf
        </Link>
        <LargeTitle title="Bag" />
        <p className="empty">{loading ? 'Loading…' : 'Bag not found.'}</p>
      </>
    );
  }

  const left = currentG(bag);
  const portions = activePortions(bag);
  const remove = (entry: LogEntry, month: string) => {
    const err = apply((ctx) => deleteEntry(ctx, bag, entry, month), setError);
    setError(err);
  };

  return (
    <>
      <Link to="/shelf" className="back-link">
        ‹ Shelf
      </Link>
      <LargeTitle title={bagLabel(bag)} />
      {error && (
        <p role="alert" className="banner">
          {error}
        </p>
      )}
      <Card className="bag-summary">
        <GramsBar value={left} total={bag.grams} label="Grams left" />
        <dl className="stats">
          <div>
            <dt>Left</dt>
            <dd>{formatGrams(left)}</dd>
          </div>
          <div>
            <dt>Shelf</dt>
            <dd>{formatGrams(shelfG(bag))}</dd>
          </div>
          <div>
            <dt>Frozen</dt>
            <dd>{formatGrams(frozenG(bag))}</dd>
          </div>
          <div>
            <dt>Cost</dt>
            <dd>
              {formatCents(bag.costCents)} · {formatPerGram(costPerGramCents(bag))}
            </dd>
          </div>
        </dl>
        <RoastAgeChip days={roastAgeDays(bag, today)} />
        <div className="actions">
          <Button onClick={() => setSheet('brew')}>Log brew</Button>
          <Button variant="secondary" onClick={() => setSheet('correct')}>
            Correct
          </Button>
          <Button variant="secondary" onClick={() => setSheet('freeze')}>
            Freeze
          </Button>
        </div>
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
      {history.length === 0 ? (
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
                    onClick={() => remove(entry, month)}
                  >
                    Delete
                  </button>
                }
              />
            ))}
          </ListGroup>
        </Card>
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
