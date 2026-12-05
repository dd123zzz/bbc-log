import { useRef, useState } from 'react';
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
  const [pending, setPending] = useState(false);
  const busy = useRef(false);

  const save = () => {
    if (busy.current) return;
    const err = apply(
      (ctx) =>
        correctWeight(ctx, bag, {
          measuredG: parseGrams(measured),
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
    <Sheet open onClose={onClose} title="Correct weight">
      <SourceSelect
        bag={bag}
        value={portionId}
        onChange={(v) => {
          setPortionId(v);
          setError(null);
        }}
      />
      <GramsInput
        label="Measured grams"
        value={measured}
        onChange={(v) => {
          setMeasured(v);
          setError(null);
        }}
      />
      <ErrorText message={error} />
      <Button disabled={pending} onClick={save}>
        Save correction
      </Button>
    </Sheet>
  );
}
