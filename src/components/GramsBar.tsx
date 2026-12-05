import './GramsBar.css';

export function GramsBar({ value, total, label }: { value: number; total: number; label: string }) {
  const pct = total > 0 ? Math.max(0, Math.min(100, (value / total) * 100)) : 0;
  return (
    <div
      className="grams-bar"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={Math.max(0, Math.min(total, value))}
    >
      <div className="grams-bar__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}
