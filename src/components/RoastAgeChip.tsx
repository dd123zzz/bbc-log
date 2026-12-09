import { ageBand, ageChipLabel, LEGACY_PEAK_WINDOW, type PeakWindow } from '../lib/shelf/index.ts';
import './RoastAgeChip.css';

/**
 * Band dot plus text, e.g. "Peak · 44 days off roast". Use `variant="frozen"` when `days` is the age
 * at freezing ("Peak · frozen at 12 days"), since that age no longer grows.
 */
export function RoastAgeChip({
  days,
  variant = 'roast',
  peakWindow = LEGACY_PEAK_WINDOW,
}: {
  days: number | null;
  variant?: 'roast' | 'frozen';
  /** The bag's own peak window. Defaults to the old fixed window until call sites pass it. */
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
