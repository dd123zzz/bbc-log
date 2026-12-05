// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SegmentedControl } from './SegmentedControl.tsx';

afterEach(cleanup);

function Harness() {
  const [v, setV] = useState<'a' | 'b'>('a');
  return (
    <SegmentedControl
      label="Where"
      value={v}
      onChange={setV}
      options={[
        { value: 'a', label: 'Shelf' },
        { value: 'b', label: 'Frozen' },
      ]}
    />
  );
}

describe('SegmentedControl', () => {
  it('is a radiogroup and changes on click', () => {
    render(<Harness />);
    expect(screen.getByRole('radiogroup', { name: 'Where' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Shelf' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'Frozen' }));
    expect(screen.getByRole('radio', { name: 'Frozen' }).getAttribute('aria-checked')).toBe('true');
  });

  it('changes with arrow keys and wraps', () => {
    render(<Harness />);
    const shelf = screen.getByRole('radio', { name: 'Shelf' });
    fireEvent.keyDown(shelf, { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Frozen' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Frozen' }), { key: 'ArrowRight' });
    expect(screen.getByRole('radio', { name: 'Shelf' }).getAttribute('aria-checked')).toBe('true');
  });
});
