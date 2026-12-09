import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, LargeTitle, ListGroup, ListRow, RoastAgeChip } from '../components/index.ts';
import { FROM_FREEZER } from '../components/navOrigin.ts';
import { useBags } from '../hooks/useBags.ts';
import { useToday } from '../hooks/useToday.ts';
import { formatGrams, formatRoastDate } from '../lib/format/index.ts';
import { activePortions, portionAgeDays } from '../lib/inventory/index.ts';
import type { Bag, Portion } from '../types.ts';
import { LogBrewSheet } from './sheets/LogBrewSheet.tsx';
import { bagLabel } from './sheets/helpers.ts';
import './views.css';

interface Item {
  bag: Bag;
  id: string;
  portion: Portion;
}

export default function FreezerView() {
  const { bags, loading } = useBags();
  const today = useToday();
  const [error, setError] = useState<string | null>(null);
  const [pick, setPick] = useState<Item | null>(null);
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const bag of bags) {
      if (bag.archived) continue;
      for (const [id, portion] of activePortions(bag)) out.push({ bag, id, portion });
    }
    return out.sort(
      (a, b) =>
        a.portion.frozenOn.localeCompare(b.portion.frozenOn) ||
        bagLabel(a.bag).localeCompare(bagLabel(b.bag)) ||
        a.id.localeCompare(b.id),
    );
  }, [bags]);

  return (
    <>
      <LargeTitle title="Freezer" />
      {error && (
        <p role="alert" className="banner">
          {error}
        </p>
      )}
      {!loading && items.length === 0 && (
        <p className="empty">Nothing in the freezer. Freeze coffee from a bag.</p>
      )}
      {items.length > 0 && (
        <Card>
          <ListGroup aria-label="Frozen portions">
            {items.map((it) => (
              <ListRow
                key={`${it.bag.id}/${it.id}`}
                title={bagLabel(it.bag)}
                detail={
                  <span className="bag-row__meta">
                    <span className="bag-row__frozen">
                      Frozen {formatRoastDate(it.portion.frozenOn, today)}
                    </span>
                    <RoastAgeChip
                      days={portionAgeDays(it.bag, it.portion)}
                      variant="frozen"
                      peakWindow={it.bag}
                    />
                  </span>
                }
                trailing={formatGrams(
                  Math.round((it.portion.grams - it.portion.consumedG) * 10) / 10,
                )}
                onClick={() => setPick(it)}
                actions={
                  <Link
                    className="list-row__link"
                    to={`/bag/${it.bag.id}`}
                    state={FROM_FREEZER}
                    aria-label={`View bag ${bagLabel(it.bag)}`}
                  >
                    Bag
                  </Link>
                }
              />
            ))}
          </ListGroup>
        </Card>
      )}
      {pick && (
        <LogBrewSheet
          bags={[pick.bag]}
          initialBagId={pick.bag.id}
          initialPortionId={pick.id}
          onClose={() => setPick(null)}
          onAsyncError={setError}
        />
      )}
    </>
  );
}
