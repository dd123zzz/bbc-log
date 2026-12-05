import { useRef, useState } from 'react';
import { Button, SegmentedControl, Sheet } from '../../components/index.ts';
import { useUsage } from '../../hooks/useUsage.ts';
import { freeze } from '../../lib/writes/usage.ts';
import type { Bag } from '../../types.ts';
import { ErrorText, Field, GramsInput } from './fields.tsx';
import { parseGrams } from './helpers.ts';

export function FreezeSheet({
  bag,
  onClose,
  onAsyncError,
}: {
  bag: Bag;
  onClose: () => void;
  onAsyncError?: (message: string) => void;
}) {
  const { apply } = useUsage();
  const [mode, setMode] = useState<'bulk' | 'vials'>('bulk');
  const [bulk, setBulk] = useState('');
  const [count, setCount] = useState('2');
  const [each, setEach] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setError(null);
    };

  const save = () => {
    if (busy.current) return;
    const err = apply(
      (ctx) => {
        if (mode === 'bulk') return freeze(ctx, bag, { portions: [parseGrams(bulk)] });
        const k = Number(count);
        if (!Number.isInteger(k) || k < 1 || k > 50) throw new Error('Vials must be 1 to 50');
        return freeze(ctx, bag, { portions: Array.from({ length: k }, () => parseGrams(each)) });
      },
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
    <Sheet open onClose={onClose} title="Freeze">
      <SegmentedControl
        label="Freeze as"
        value={mode}
        onChange={edit(setMode)}
        options={[
          { value: 'bulk', label: 'Bulk' },
          { value: 'vials', label: 'Vials' },
        ]}
      />
      {mode === 'bulk' ? (
        <GramsInput label="Grams to freeze" value={bulk} onChange={edit(setBulk)} />
      ) : (
        <>
          <Field label="Number of vials">
            {(id) => (
              <input
                id={id}
                className="field__input tabular"
                type="number"
                inputMode="numeric"
                min="1"
                max="50"
                step="1"
                value={count}
                onChange={(e) => edit(setCount)(e.target.value)}
              />
            )}
          </Field>
          <GramsInput label="Grams per vial" value={each} onChange={edit(setEach)} />
        </>
      )}
      <ErrorText message={error} />
      <Button disabled={pending} onClick={save}>
        Freeze
      </Button>
    </Sheet>
  );
}
