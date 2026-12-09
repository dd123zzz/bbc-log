import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button, Sheet } from '../../components/index.ts';
import { useRepo } from '../../data/RepoProvider.tsx';
import { useUid } from '../../hooks/useBags.ts';
import { makeUsageCtx } from '../../hooks/useUsage.ts';
import { editBag } from '../../lib/writes/usage.ts';
import type { Bag } from '../../types.ts';
import { ErrorText, Field } from './fields.tsx';

export function EditBagSheet({
  bag,
  onClose,
  focus,
}: {
  bag: Bag;
  onClose: () => void;
  /** Field to focus when the sheet opens (otherwise the sheet itself takes focus). */
  focus?: 'roastDate';
}) {
  const uid = useUid();
  const repo = useRepo();
  const [roastDate, setRoastDate] = useState(bag.roastDate ?? '');
  const [note, setNote] = useState(bag.note);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const roastRef = useRef<HTMLInputElement>(null);

  // Runs after Sheet's own mount effect, so this focus wins over the dialog container.
  useEffect(() => {
    if (focus === 'roastDate') roastRef.current?.focus();
  }, [focus]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await repo.commit(editBag(makeUsageCtx(uid), bag, { roastDate: roastDate || null, note }));
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not edit bag');
      setPending(false);
    }
  }

  return (
    <Sheet
      open
      title="Edit bag"
      onClose={() => {
        if (!pending) onClose();
      }}
    >
      <form className="sheet-form" onSubmit={(event) => void save(event)}>
        <Field label="Roast date">
          {(id) => (
            <input
              id={id}
              ref={roastRef}
              type="date"
              className="field__input"
              value={roastDate}
              onChange={(event) => setRoastDate(event.target.value)}
            />
          )}
        </Field>
        <Field label="Note">
          {(id) => (
            <textarea
              id={id}
              className="field__input"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
        <ErrorText message={error} />
        <div className="actions">
          <Button type="submit" disabled={pending}>
            Save bag
          </Button>
          <Button variant="secondary" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
