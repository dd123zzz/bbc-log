import { ageChipLabel, roastAgeBand } from '../lib/shelf/index.ts';
import './RoastAgeChip.css';

export function RoastAgeChip({ days }: { days: number | null }) {
  if (days === null) return null;
  const band = roastAgeBand(days);
  return (
    <span className="age-chip">
      <span className={`age-chip__dot age-chip__dot--${band}`} aria-hidden="true" />
      {ageChipLabel(days)}
    </span>
  );
}
