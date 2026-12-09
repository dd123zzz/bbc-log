import { useMemo, useState } from 'react';
import { Card, LargeTitle, ListGroup } from '../components/index.ts';
import { PlusIcon } from '../components/icons.tsx';
import { useBags } from '../hooks/useBags.ts';
import { useClaimedInvites, useOwnerInvites } from '../hooks/useInvites.ts';
import { useOrders } from '../hooks/useOrders.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { useToday } from '../hooks/useToday.ts';
import { isOnHand } from '../lib/inventory/index.ts';
import { groupBags } from '../lib/shelf/index.ts';
import { BagRow } from './BagRow.tsx';
import { LogBrewSheet } from './sheets/LogBrewSheet.tsx';
import './views.css';

export default function ShelfView() {
  const { bags, loading, error: bagsError } = useBags();
  const ownerInvites = useOwnerInvites();
  const claimedInvites = useClaimedInvites();
  const people = usePeople();
  const orders = useOrders();
  const showJoinPrompt =
    !loading &&
    !bagsError &&
    bags.length === 0 &&
    !people.loading &&
    !people.error &&
    people.settings.people.length === 0 &&
    !orders.loading &&
    !orders.error &&
    orders.orders.length === 0 &&
    [ownerInvites, claimedInvites].every(
      (invites) => !invites.loading && !invites.error && Object.keys(invites.data).length === 0,
    );
  const today = useToday();
  const { active, finished } = useMemo(() => groupBags(bags), [bags]);
  const allOnTheWay = !loading && bags.length > 0 && !bags.some(isOnHand);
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
      {allOnTheWay && <p className="empty">Your coffee is on the way.</p>}
      {showJoinPrompt && (
        <p className="hint">Joining someone&apos;s ledger? Enter an invite code in Settings.</p>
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
