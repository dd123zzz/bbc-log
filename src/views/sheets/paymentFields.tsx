import { Field } from './fields.tsx';

export function AmountField({
  value,
  onChange,
  readOnly,
  disabled,
  description,
}: {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
  description?: string;
}) {
  return (
    <Field label="Amount ($)">
      {(id) => (
        <>
          <input
            id={id}
            className="field__input tabular"
            value={value}
            type="number"
            min="0.01"
            step="0.01"
            inputMode="decimal"
            aria-describedby={description ? id + '-description' : undefined}
            required
            readOnly={readOnly}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
          {description && (
            <p className="hint" id={id + '-description'}>
              {description}
            </p>
          )}
        </>
      )}
    </Field>
  );
}
