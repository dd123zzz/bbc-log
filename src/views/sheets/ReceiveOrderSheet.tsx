import { useRef, useState, type FormEvent } from 'react';
import { Button, Sheet } from '../../components/index.ts';
import { useRepo } from '../../data/RepoProvider.tsx';
import { useUid } from '../../hooks/useBags.ts';
import { useToday } from '../../hooks/useToday.ts';
import { receiveOrderOps, type ReceiveBagInput } from '../../lib/writes/receive.ts';
import type { Bag, Order, Settings } from '../../types.ts';
import { ErrorText, Field } from './fields.tsx';
import { bagLabel } from './helpers.ts';
import '../orders.css';

interface BagFields {
  roastDate: string;
  peak: string;
  past: string;
  /** A half-typed number ("5e") reads as '' but isn't blank, so it must not clear a saved value. */
  peakBad?: boolean;
  pastBad?: boolean;
}

/** A bag's own values, which fill its fields until they are edited. */
const prefilled = (bag: Bag): BagFields => ({
  roastDate: bag.roastDate ?? '',
  peak: bag.peakFromDays === undefined ? '' : String(bag.peakFromDays),
  past: bag.pastPeakFromDays === undefined ? '' : String(bag.pastPeakFromDays),
});

/**
 * A number sets the field. A blank one removes a value the bag already had (`null`) and otherwise
 * stays untouched (`undefined`).
 */
const days = (value: string, current: number | undefined): number | null | undefined => {
  if (value.trim() !== '') return Number(value);
  return current === undefined ? undefined : null;
};

export function ReceiveOrderSheet({
  order,
  bags,
  access,
  onClose,
}: {
  order: Order;
  /** Every bag the user owns. The sheet and the builder pick out this order's. */
  bags: readonly Bag[];
  access: Pick<Settings, 'accessRevision'>;
  onClose: () => void;
}) {
  const uid = useUid();
  const repo = useRepo();
  const today = useToday();
  const mine = bags.filter((bag) => bag.orderRef?.orderId === order.id);
  const [receivedOn, setReceivedOn] = useState<string>(today);
  const [fields, setFields] = useState<Record<string, BagFields>>(() =>
    Object.fromEntries(mine.map((bag) => [bag.id, prefilled(bag)])),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  // A bag that arrives while the sheet is open has no entry yet, so it shows its own values.
  function edit(bag: Bag, change: Partial<BagFields>) {
    setError(null);
    setFields((current) => ({
      ...current,
      [bag.id]: { ...(current[bag.id] ?? prefilled(bag)), ...change },
    }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    setError(null);
    let ops;
    try {
      const details: Record<string, ReceiveBagInput> = {};
      for (const bag of mine) {
        const { roastDate, peak, past, peakBad, pastBad } = fields[bag.id] ?? prefilled(bag);
        if (peakBad || pastBad) throw new Error('Enter a whole number of days');
        const detail: ReceiveBagInput = {};
        if (roastDate) detail.roastDate = roastDate;
        else if (bag.roastDate) detail.roastDate = null;
        const peakChange = days(peak, bag.peakFromDays);
        if (peakChange !== undefined) detail.peakFromDays = peakChange;
        const pastChange = days(past, bag.pastPeakFromDays);
        if (pastChange !== undefined) detail.pastPeakFromDays = pastChange;
        if (Object.keys(detail).length > 0) details[bag.id] = detail;
      }
      ops = receiveOrderOps(uid, order, bags, { receivedOn, bags: details }, { access });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not mark this order received');
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      await repo.commit(ops);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not mark this order received');
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <Sheet
      open
      title="Mark received"
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <form className="sheet-form" onSubmit={(event) => void save(event)}>
        <Field label="Received date">
          {(id) => (
            <input
              id={id}
              type="date"
              className="field__input"
              value={receivedOn}
              onChange={(event) => {
                setError(null);
                setReceivedOn(event.target.value);
              }}
            />
          )}
        </Field>
        {mine.map((bag) => {
          const name = bagLabel(bag);
          const value = fields[bag.id] ?? prefilled(bag);
          return (
            <fieldset key={bag.id} className="receive-bag">
              <legend>{name}</legend>
              <Field label="Roast date">
                {(id) => (
                  <input
                    id={id}
                    type="date"
                    aria-label={'Roast date for ' + name}
                    className="field__input"
                    value={value.roastDate}
                    onChange={(event) => edit(bag, { roastDate: event.target.value })}
                  />
                )}
              </Field>
              <Field label="Peak starts on day">
                {(id) => (
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    aria-label={'Peak starts on day for ' + name}
                    className="field__input tabular"
                    value={value.peak}
                    onChange={(event) =>
                      edit(bag, {
                        peak: event.target.value,
                        peakBad: event.target.validity.badInput,
                      })
                    }
                  />
                )}
              </Field>
              <Field label="Past peak starts on day">
                {(id) => (
                  <input
                    id={id}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    aria-label={'Past peak starts on day for ' + name}
                    className="field__input tabular"
                    value={value.past}
                    onChange={(event) =>
                      edit(bag, {
                        past: event.target.value,
                        pastBad: event.target.validity.badInput,
                      })
                    }
                  />
                )}
              </Field>
            </fieldset>
          );
        })}
        <ErrorText message={error} />
        <div className="actions">
          <Button type="submit" disabled={pending}>
            Save received
          </Button>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
