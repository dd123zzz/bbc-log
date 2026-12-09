import { ageBand, ageChipLabel, type PeakWindow } from '../lib/shelf/index.ts';
import './RoastAgeChip.css';

/**
 * Band dot plus text, e.g. "Peak · 44 days off roast". Use `variant="frozen"` when `days` is the age
 * at freezing ("Peak · frozen at 12 days"), since that age no longer grows.
 */
export function RoastAgeChip({
  days,
  variant = 'roast',
  peakWindow = {},
}: {
  days: number | null;
  variant?: 'roast' | 'frozen';
  /** The bag's own peak window (pass the bag). Without one, only the age shows, with no dot. */
  peakWindow?: PeakWindow;
}) {
  if (days === null) return null;
  const band = ageBand(days, peakWindow);
  return (
    <span className="age-chip">
      {band !== null && (
        <span className={`age-chip__dot age-chip__dot--${band}`} aria-hidden="true" />
      )}
      <span className="age-chip__label">{ageChipLabel(days, variant, peakWindow)}</span>
    </span>
  );
}
