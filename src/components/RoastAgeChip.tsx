import { ageChipLabel, roastAgeBand } from '../lib/shelf/index.ts';
import './RoastAgeChip.css';

/**
 * Band dot plus text, e.g. "Peak · 44 days off roast". Use `variant="frozen"` when `days` is the age
 * at freezing ("Peak · frozen at 12 days"), since that age no longer grows.
 */
export function RoastAgeChip({
  days,
  variant = 'roast',
}: {
  days: number | null;
  variant?: 'roast' | 'frozen';
}) {
  if (days === null) return null;
  const band = roastAgeBand(days);
  return (
    <span className="age-chip">
      <span className={`age-chip__dot age-chip__dot--${band}`} aria-hidden="true" />
      <span className="age-chip__label">{ageChipLabel(days, variant)}</span>
    </span>
  );
}
