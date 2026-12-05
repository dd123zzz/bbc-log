import { Field } from './fields.tsx';

export function AmountField({
  value,
  onChange,
  readOnly,
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  disabled?: boolean;
}) {
  return (
    <Field label="Amount ($)">
      {(id) => (
        <input
          id={id}
          className="field__input tabular"
          value={value}
          type="number"
          min="0.01"
          step="0.01"
          inputMode="decimal"
          required
          readOnly={readOnly}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}
