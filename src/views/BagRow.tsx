import { GramsBar, ListRow, RoastAgeChip } from '../components/index.ts';
import { formatCents, formatGrams, formatPerGram } from '../lib/format/index.ts';
import { costPerGramCents, currentG, frozenG, roastAgeDays } from '../lib/inventory/index.ts';
import type { Bag, DateKey } from '../types.ts';
import { bagLabel } from './sheets/helpers.ts';

export function BagRow({ bag, today }: { bag: Bag; today: DateKey }) {
  const left = currentG(bag);
  const frozen = frozenG(bag);
  return (
    <ListRow
      to={`/bag/${bag.id}`}
      title={bagLabel(bag)}
      trailing={formatGrams(left)}
      detail={
        <span className="bag-row__detail">
          <GramsBar value={left} total={bag.grams} label={`${bagLabel(bag)} grams left`} />
          <span className="bag-row__meta">
            {bag.roastDate === null ? (
              <span className="bag-row__muted">No roast date</span>
            ) : (
              <RoastAgeChip days={roastAgeDays(bag, today)} peakWindow={bag} />
            )}
            <span className="bag-row__price tabular">
              {bag.orderRef && (
                <>
                  <span>{formatCents(bag.costCents)}</span> ·{' '}
                </>
              )}
              <span>{formatPerGram(costPerGramCents(bag))}</span>
            </span>
            {frozen > 0 && <span className="bag-row__frozen">{formatGrams(frozen)} frozen</span>}
          </span>
        </span>
      }
    />
  );
}
