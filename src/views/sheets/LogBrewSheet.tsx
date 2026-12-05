import { useState } from 'react';
import { Button, Sheet } from '../../components/index.ts';
import { useUsage } from '../../hooks/useUsage.ts';
import { logBrew } from '../../lib/writes/usage.ts';
import type { Bag } from '../../types.ts';
import { ErrorText, Field, GramsInput, SourceSelect } from './fields.tsx';
import { bagLabel, parseGrams } from './helpers.ts';

export function LogBrewSheet({
  bags,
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
  };

  const save = () => {
    if (!bag) return setError('Pick a bag');
    const err = apply(
      (ctx) =>
        logBrew(ctx, bag, {
          grams: parseGrams(grams),
          ...(portionId !== '' ? { portionId } : {}),
        }),
      onAsyncError,
    );
    if (err) setError(err);
    else onClose();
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
          {bag && <SourceSelect bag={bag} value={portionId} onChange={setPortionId} />}
          <GramsInput label="Grams" value={grams} onChange={setGrams} />
          <ErrorText message={error} />
          <Button onClick={save}>Save brew</Button>
        </>
      )}
    </Sheet>
  );
}
