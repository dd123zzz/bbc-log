import { useId, type ReactNode } from 'react';
import type { Bag } from '../../types.ts';
import { activePortions, shelfG } from '../../lib/inventory/index.ts';
import { formatGrams } from '../../lib/format/index.ts';

export function Field({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
    </div>
  );
}

export function GramsInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          id={id}
          className="field__input tabular"
          type="number"
          inputMode="decimal"
          min="0"
          step="0.1"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </Field>
  );
}

/** Pick the shelf or one of a bag's frozen portions. value '' means the shelf. */
export function SourceSelect({
  bag,
  value,
  onChange,
}: {
  bag: Bag;
  value: string;
  onChange: (v: string) => void;
}) {
  const portions = activePortions(bag);
  return (
    <Field label="Source">
      {(id) => (
        <select
          id={id}
          className="field__input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">Shelf · {formatGrams(shelfG(bag))}</option>
          {portions.map(([pid, p]) => (
            <option key={pid} value={pid}>
              Frozen {p.frozenOn} · {formatGrams(Math.round((p.grams - p.consumedG) * 10) / 10)}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

export function ErrorText({ message }: { message: string | null }) {
  return message ? (
    <p role="alert" className="form-error">
      {message}
    </p>
  ) : null;
}
