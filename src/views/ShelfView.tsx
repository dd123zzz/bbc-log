import { useMemo, useState } from 'react';
import { Card, LargeTitle, ListGroup } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useBags } from '../hooks/useBags.ts';
import { useToday } from '../hooks/useToday.ts';
import { groupBags } from '../lib/shelf/index.ts';
import { BagRow } from './BagRow.tsx';
import { LogBrewSheet } from './sheets/LogBrewSheet.tsx';
import './views.css';

export default function ShelfView() {
  const { bags, loading } = useBags();
  const today = useToday();
  const { active, finished } = useMemo(() => groupBags(bags), [bags]);
  const [logging, setLogging] = useState(false);
  const [showFinished, setShowFinished] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <>
      <LargeTitle
        title="Shelf"
        action={{ label: 'Log brew', icon: <PlusIcon />, onClick: () => setLogging(true) }}
      />
      {error && (
        <p role="alert" className="banner">
          {error}
        </p>
      )}
      {!loading && bags.length === 0 && (
        <p className="empty">No bags yet. Import your inventory from Settings.</p>
      )}
      {active.length > 0 && (
        <Card>
          <ListGroup aria-label="Active bags">
            {active.map((b) => (
              <BagRow key={b.id} bag={b} today={today} />
            ))}
          </ListGroup>
        </Card>
      )}
      {finished.length > 0 && (
        <section className="finished">
          <button
            type="button"
            className="finished__toggle"
            aria-expanded={showFinished}
            onClick={() => setShowFinished((v) => !v)}
          >
            Finished ({finished.length})
          </button>
          {showFinished && (
            <Card>
              <ListGroup aria-label="Finished bags">
                {finished.map((b) => (
                  <BagRow key={b.id} bag={b} today={today} />
                ))}
              </ListGroup>
            </Card>
          )}
        </section>
      )}
      <div className="fab-clearance" aria-hidden="true" />
      {logging && (
        <LogBrewSheet bags={active} onClose={() => setLogging(false)} onAsyncError={setError} />
      )}
    </>
  );
}
