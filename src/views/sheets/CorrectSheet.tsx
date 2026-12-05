import { useState } from 'react';
import { Button, Sheet } from '../../components/index.ts';
import { useUsage } from '../../hooks/useUsage.ts';
import { correctWeight } from '../../lib/writes/usage.ts';
import type { Bag } from '../../types.ts';
import { ErrorText, GramsInput, SourceSelect } from './fields.tsx';
import { parseGrams } from './helpers.ts';

export function CorrectSheet({
  bag,
  onClose,
  onAsyncError,
}: {
  bag: Bag;
  onClose: () => void;
  onAsyncError?: (message: string) => void;
}) {
  const { apply } = useUsage();
  const [portionId, setPortionId] = useState('');
  const [measured, setMeasured] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const err = apply(
      (ctx) =>
        correctWeight(ctx, bag, {
          measuredG: parseGrams(measured),
          ...(portionId !== '' ? { portionId } : {}),
        }),
      onAsyncError,
    );
    if (err) setError(err);
    else onClose();
  };

  return (
    <Sheet open onClose={onClose} title="Correct weight">
      <SourceSelect bag={bag} value={portionId} onChange={setPortionId} />
      <GramsInput label="Measured grams" value={measured} onChange={setMeasured} />
      <ErrorText message={error} />
      <Button onClick={save}>Save correction</Button>
    </Sheet>
  );
}
