import { describe, expect, it } from 'vitest';
import type { Bag } from '../../types.ts';
import { ageBand, ageChipLabel, dateKeyInZone, groupBags, roastAgeBand } from './index.ts';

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
  it('keeps the old fixed-window day boundaries until call sites use a bag window', () => {
    expect(roastAgeBand(0)).toBe('rest');
    expect(roastAgeBand(7)).toBe('rest');
    expect(roastAgeBand(8)).toBe('peak');
    expect(roastAgeBand(45)).toBe('peak');
    expect(roastAgeBand(46)).toBe('past');
  });
});

describe('ageBand', () => {
  const window = { peakFromDays: 5, pastPeakFromDays: 20 };
  it('uses the bag window', () => {
    expect(ageBand(4, window)).toBe('rest');
    expect(ageBand(-2, window)).toBe('rest');
    expect(ageBand(5, window)).toBe('peak');
    expect(ageBand(19, window)).toBe('peak');
    expect(ageBand(20, window)).toBe('past');
    expect(ageBand(90, window)).toBe('past');
  });
  it('has no band without a window', () => {
    expect(ageBand(44)).toBeNull();
    expect(ageBand(44, {})).toBeNull();
  });
  it('applies only the bands one field defines', () => {
    expect(ageBand(3, { peakFromDays: 5 })).toBe('rest');
    expect(ageBand(50, { peakFromDays: 5 })).toBe('peak');
    expect(ageBand(10, { pastPeakFromDays: 20 })).toBeNull();
    expect(ageBand(20, { pastPeakFromDays: 20 })).toBe('past');
  });
});

describe('ageChipLabel', () => {
  const window = { peakFromDays: 5, pastPeakFromDays: 20 };
  it('pairs the band with the plain phrase', () => {
    expect(ageChipLabel(4, 'roast', window)).toBe('Resting · 4 days off roast');
    expect(ageChipLabel(5, 'roast', window)).toBe('Peak · 5 days off roast');
    expect(ageChipLabel(19, 'roast', window)).toBe('Peak · 19 days off roast');
    expect(ageChipLabel(20, 'roast', window)).toBe('Past peak · 20 days off roast');
    expect(ageChipLabel(0, 'roast', window)).toBe('Resting · roasted today');
    expect(ageChipLabel(-1, 'roast', window)).toBe('Resting · roasts tomorrow');
  });
  it('is just the phrase when no band applies', () => {
    expect(ageChipLabel(44)).toBe('44 days off roast');
    expect(ageChipLabel(1)).toBe('1 day off roast');
    expect(ageChipLabel(0)).toBe('Roasted today');
    expect(ageChipLabel(-2)).toBe('Roasts in 2 days');
    expect(ageChipLabel(12, 'frozen')).toBe('Frozen at 12 days');
  });
  it('words the frozen variant as age at freezing with the bag window', () => {
    expect(ageChipLabel(12, 'frozen', window)).toBe('Peak · frozen at 12 days');
    expect(ageChipLabel(3, 'frozen', window)).toBe('Resting · frozen at 3 days');
    expect(ageChipLabel(50, 'frozen', window)).toBe('Past peak · frozen at 50 days');
  });
});

describe('groupBags', () => {
  it('splits active/finished, active oldest roast first and finished newest first', () => {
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
    expect(g.active.map((b) => b.id)).toEqual(['old', 'frozen', 'new', 'none']);
    expect(g.finished.map((b) => b.id).sort()).toEqual(['arch', 'done']);
  });

  it('lists roasts 11-01, 10-15, none, 11-20 as 10-15, 11-01, 11-20, none', () => {
    const g = groupBags([
      bag('a', { roastDate: '2026-11-01' }),
      bag('b', { roastDate: '2026-10-15' }),
      bag('c', { roastDate: null }),
      bag('d', { roastDate: '2026-11-20' }),
    ]);
    expect(g.active.map((b) => b.id)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('breaks roast-date ties by seq ascending', () => {
    const g = groupBags([
      bag('s3', { seq: 3 }),
      bag('s1', { seq: 1 }),
      bag('s2', { seq: 2 }),
      bag('n2', { roastDate: null, seq: 5 }),
      bag('n1', { roastDate: null, seq: 4 }),
    ]);
    expect(g.active.map((b) => b.id)).toEqual(['s1', 's2', 's3', 'n1', 'n2']);
  });

  it('keeps finished bags newest roast first', () => {
    const g = groupBags([
      bag('x', { roastDate: '2026-09-01', consumedG: 100 }),
      bag('y', { roastDate: '2026-11-01', consumedG: 100 }),
    ]);
    expect(g.finished.map((b) => b.id)).toEqual(['y', 'x']);
  });

  it('hides in-transit bags', () => {
    const g = groupBags([
      bag('here'),
      bag('coming', { inTransit: true }),
      bag('gone', { consumedG: 100, inTransit: true }),
    ]);
    expect(g.active.map((b) => b.id)).toEqual(['here']);
    expect(g.finished).toEqual([]);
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
