// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { RoastAgeChip } from './RoastAgeChip.tsx';

afterEach(cleanup);

const dot = () => document.querySelector('.age-chip__dot');

describe('RoastAgeChip', () => {
  it('shows the band and a dot from the bag window', () => {
    render(<RoastAgeChip days={12} peakWindow={{ peakFromDays: 5, pastPeakFromDays: 20 }} />);
    expect(screen.getByText('Peak · 12 days off roast')).toBeTruthy();
    expect(dot()?.classList.contains('age-chip__dot--peak')).toBe(true);
    expect(dot()?.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows just the days, with no dot, for a bag with no peak fields', () => {
    render(<RoastAgeChip days={44} peakWindow={{}} />);
    expect(screen.getByText('44 days off roast')).toBeTruthy();
    expect(dot()).toBeNull();
  });

  it('does not default to a fixed window when none is passed', () => {
    render(<RoastAgeChip days={44} />);
    expect(screen.getByText('44 days off roast')).toBeTruthy();
    expect(dot()).toBeNull();
  });

  it('uses the age at freezing with the bag window', () => {
    render(
      <RoastAgeChip
        days={12}
        variant="frozen"
        peakWindow={{ peakFromDays: 5, pastPeakFromDays: 20 }}
      />,
    );
    expect(screen.getByText('Peak · frozen at 12 days')).toBeTruthy();
  });

  it('renders nothing without a roast date', () => {
    const { container } = render(<RoastAgeChip days={null} />);
    expect(container.firstChild).toBeNull();
  });
});
