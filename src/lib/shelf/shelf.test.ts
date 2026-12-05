import { describe, expect, it } from 'vitest';
import type { Bag } from '../../types.ts';
import { ageChipLabel, dateKeyInZone, groupBags, roastAgeBand } from './index.ts';

const bag = (id: string, o: Partial<Bag> = {}): Bag => ({
  id,
  roaster: 'R',
  name: id,
  distributor: '',
  roastDate: '2026-11-01',
  purchased: '2026-11',
  grams: 100,
  costCents: 1000,
  consumedG: 0,
  portions: {},
  note: '',
  archived: false,
  ...o,
});

describe('roastAgeBand', () => {
  it('maps day boundaries', () => {
    expect(roastAgeBand(0)).toBe('rest');
    expect(roastAgeBand(7)).toBe('rest');
    expect(roastAgeBand(8)).toBe('peak');
    expect(roastAgeBand(45)).toBe('peak');
    expect(roastAgeBand(46)).toBe('past');
    expect(ageChipLabel(20)).toBe('Peak · 20d');
  });
});

describe('groupBags', () => {
  it('splits active/finished and sorts by roast date', () => {
    const g = groupBags([
      bag('old', { roastDate: '2026-09-01' }),
      bag('none', { roastDate: null }),
      bag('new', { roastDate: '2026-12-01' }),
      bag('done', { consumedG: 100 }),
      bag('frozen', {
        consumedG: 0,
        portions: { p: { grams: 100, consumedG: 40, frozenOn: '2026-11-05' } },
        roastDate: '2026-10-01',
      }),
      bag('arch', { archived: true }),
    ]);
    expect(g.active.map((b) => b.id)).toEqual(['new', 'frozen', 'old', 'none']);
    expect(g.finished.map((b) => b.id).sort()).toEqual(['arch', 'done']);
  });
});

describe('dateKeyInZone', () => {
  it('uses the Los Angeles calendar day', () => {
    expect(dateKeyInZone(new Date('2026-12-05T03:00:00Z'), 'America/Los_Angeles')).toBe(
      '2026-12-04',
    );
    expect(dateKeyInZone(new Date('2026-12-05T09:00:00Z'), 'America/Los_Angeles')).toBe(
      '2026-12-05',
    );
  });
});
