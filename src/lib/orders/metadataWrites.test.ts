import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type Bag, type Person } from '../../types.ts';
import { ensureSelf, savePeopleOps } from '../writes/settings.ts';
import { deleteField } from '../writes/ops.ts';
import { editBag, UsageError } from '../writes/usage.ts';

const me: Person = { id: 'A', name: 'Me', initials: 'ME' };
const friend: Person = { id: 'B', name: 'Bee', initials: 'BE', email: 'bee@example.com' };

describe('people writes', () => {
  it('merges the people and self ID in one settings write', () => {
    expect(savePeopleOps('demo', [me, friend], me.id)).toEqual([
      {
        kind: 'set',
        path: 'users/demo',
        merge: true,
        data: { directory: { people: [me, friend], selfId: 'A', accessRevision: 0 }, v: 1 },
      },
    ]);
  });

  it.each([
    ['a blank name', [{ ...me, name: ' ' }], /name/],
    ['duplicate IDs', [me, { ...friend, id: me.id }], /Duplicate/],
    ['a malformed email', [{ ...me, email: 'invalid@' }], /email/],
  ] satisfies [string, Person[], RegExp][])('rejects %s', (_label, people, message) => {
    expect(() => savePeopleOps('demo', people, me.id)).toThrow(message);
  });

  it('adds Me once and preserves the existing settings', () => {
    const settings = { ...DEFAULT_SETTINGS, people: [friend], rollingMonths: 6 };
    const newId = vi.fn(() => me.id);
    const withMe = ensureSelf(settings, newId);
    expect(withMe).toEqual({ ...settings, selfId: me.id, people: [friend, me] });
    expect(settings.people).toEqual([friend]);
    expect(ensureSelf(withMe, newId)).toEqual(withMe);
    expect(newId).toHaveBeenCalledTimes(1);
  });
});

describe('bag metadata writes', () => {
  const ctx = {
    uid: 'demo',
    today: '2026-12-04',
    nowIso: '2026-12-04T12:00:00Z',
    newId: () => 'unused',
  };
  const bag: Bag = {
    id: 'bag',
    roaster: 'Test Roaster',
    name: 'Coffee',
    distributor: 'Order',
    roastDate: null,
    purchased: '2026-12',
    grams: 25,
    costCents: 1100,
    consumedG: 0,
    portions: {},
    note: '',
    archived: false,
  };

  it('updates only the bag without a log entry', () => {
    expect(editBag(ctx, bag, { roastDate: '2026-11-20', note: 'Good' })).toEqual([
      {
        kind: 'update',
        path: 'users/demo/bags/bag',
        fields: { roastDate: '2026-11-20', note: 'Good' },
      },
    ]);
    expect(editBag(ctx, bag, { roastDate: null })).toEqual([
      { kind: 'update', path: 'users/demo/bags/bag', fields: { roastDate: null } },
    ]);
  });

  it('sets and removes the peak window, validating the resulting pair', () => {
    expect(editBag(ctx, bag, { peakFromDays: 5, pastPeakFromDays: 20 })).toEqual([
      {
        kind: 'update',
        path: 'users/demo/bags/bag',
        fields: { peakFromDays: 5, pastPeakFromDays: 20 },
      },
    ]);
    expect(editBag(ctx, bag, { peakFromDays: null, pastPeakFromDays: null })).toEqual([
      {
        kind: 'update',
        path: 'users/demo/bags/bag',
        fields: { peakFromDays: deleteField(), pastPeakFromDays: deleteField() },
      },
    ]);
    const windowed = { ...bag, peakFromDays: 5, pastPeakFromDays: 20 };
    expect(() => editBag(ctx, windowed, { peakFromDays: 20 })).toThrow(UsageError);
    expect(() => editBag(ctx, windowed, { pastPeakFromDays: 5 })).toThrow(UsageError);
    expect(() => editBag(ctx, windowed, { pastPeakFromDays: null })).not.toThrow();
  });

  it('writes -0 peak days as 0, since Firestore would store -0 as a double', () => {
    const [op] = editBag(ctx, bag, { peakFromDays: -0, pastPeakFromDays: 7 });
    const fields = (op as { fields: Record<string, number> }).fields;
    expect(Object.is(fields.peakFromDays, 0)).toBe(true);
    expect(() => editBag(ctx, bag, { peakFromDays: -0, pastPeakFromDays: -0 })).toThrow(UsageError);
  });

  it.each([2.5, -1, Number.NaN])('rejects bad peak days %s', (days) => {
    expect(() => editBag(ctx, bag, { peakFromDays: days })).toThrow(UsageError);
    expect(() => editBag(ctx, bag, { pastPeakFromDays: days })).toThrow(UsageError);
  });

  it.each(['11/20/2026', '2026-02-30'])('rejects bad roast date %s', (roastDate) => {
    expect(() => editBag(ctx, bag, { roastDate })).toThrow(UsageError);
  });
});
