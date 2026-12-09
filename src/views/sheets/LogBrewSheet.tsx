import { useMemo, useRef, useState } from 'react';
import { Button, Sheet } from '../../components/index.ts';
import { useUsage } from '../../hooks/useUsage.ts';
import { isOnHand } from '../../lib/inventory/index.ts';
import { logBrew } from '../../lib/writes/usage.ts';
import type { Bag } from '../../types.ts';
import { ErrorText, Field, GramsInput, SourceSelect } from './fields.tsx';
import { formatGrams } from '../../lib/format/index.ts';
import { bagLabel, parseGrams } from './helpers.ts';

export function LogBrewSheet({
  bags: allBags,
  initialBagId,
  initialPortionId = '',
  onClose,
  onAsyncError,
}: {
  bags: Bag[];
  initialBagId?: string;
  initialPortionId?: string;
  onClose: () => void;
  onAsyncError?: (message: string) => void;
}) {
  const { apply } = useUsage();
  // Coffee still on its way can't be brewed, whoever opens the sheet.
  const bags = useMemo(() => allBags.filter(isOnHand), [allBags]);
  const [bagId, setBagId] = useState(initialBagId ?? bags[0]?.id ?? '');
  const bag = bags.find((b) => b.id === bagId);
  const [portionId, setPortionId] = useState(initialPortionId);
  const [grams, setGrams] = useState(bag?.lastDoseG !== undefined ? String(bag.lastDoseG) : '');
  const [error, setError] = useState<string | null>(null);

  const pickBag = (id: string) => {
    setBagId(id);
    setPortionId('');
    const b = bags.find((x) => x.id === id);
    setGrams(b?.lastDoseG !== undefined ? String(b.lastDoseG) : '');
    setError(null);
  };

  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const save = (dose?: number) => {
    if (busy.current) return;
    if (!bag) return setError('Pick a bag');
    const err = apply(
      (ctx) =>
        logBrew(ctx, bag, {
          grams: dose ?? parseGrams(grams),
          ...(portionId !== '' ? { portionId } : {}),
        }),
      onAsyncError,
      () => setPending(false),
    );
    if (err) setError(err);
    else {
      busy.current = true;
      setPending(true);
      onClose();
    }
  };

  return (
    <Sheet open onClose={onClose} title="Log brew">
      {bags.length === 0 ? (
        <p>No bags with coffee left.</p>
      ) : (
        <>
          <Field label="Bag">
            {(id) => (
              <select
                id={id}
                className="field__input"
                value={bagId}
                onChange={(e) => pickBag(e.target.value)}
              >
                {bags.map((b) => (
                  <option key={b.id} value={b.id}>
                    {bagLabel(b)}
                  </option>
                ))}
              </select>
            )}
          </Field>
          {bag && (
            <SourceSelect
              bag={bag}
              value={portionId}
              onChange={(v) => {
                setPortionId(v);
                setError(null);
              }}
            />
          )}
          {bag?.lastDoseG !== undefined && (
            <Button variant="secondary" disabled={pending} onClick={() => save(bag.lastDoseG)}>
              Repeat {formatGrams(bag.lastDoseG).replace(/\.0 g$/, ' g')}
            </Button>
          )}
          <GramsInput
            label="Grams"
            value={grams}
            onChange={(v) => {
              setGrams(v);
              setError(null);
            }}
          />
          <ErrorText message={error} />
          <Button disabled={pending} onClick={() => save()}>
            Save brew
          </Button>
        </>
      )}
    </Sheet>
  );
}
