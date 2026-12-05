import { describe, expect, it } from 'vitest';
import type { Bag } from '../../types.ts';
import {
  clamp0,
  costPerGramCents,
  currentG,
  frozenG,
  isActive,
  portionAgeDays,
  roastAgeDays,
  shelfG,
} from './index.ts';

const bag = (o: Partial<Bag> = {}): Bag => ({
  id: 'b',
  roaster: 'r',
  name: 'n',
  distributor: 'd',
  roastDate: '2026-11-01',
  purchased: '2026-11',
  grams: 100,
  costCents: 1000,
  consumedG: 20,
  portions: {},
  note: '',
  archived: false,
  ...o,
});

describe('inventory', () => {
  it('shelf/frozen/current', () => {
    const b = bag({
      portions: {
        a: { grams: 30, consumedG: 10, frozenOn: '2026-11-10' },
        c: { grams: 0.1, consumedG: 0, frozenOn: '2026-11-10' },
      },
    });
    expect(frozenG(b)).toBe(20.1);
    expect(shelfG(b)).toBe(49.9);
    expect(currentG(b)).toBe(70);
    expect(currentG(bag())).toBe(80);
  });
  it('costPerGramCents', () => {
    expect(costPerGramCents(bag())).toBe(10);
    expect(costPerGramCents(bag({ grams: 0 }))).toBe(0);
  });
  it('roast age', () => {
    expect(roastAgeDays(bag(), '2026-11-11')).toBe(10);
    expect(roastAgeDays(bag({ roastDate: null }), '2026-11-11')).toBeNull();
    expect(roastAgeDays(bag({ consumedG: 100 }), '2026-11-11')).toBeNull();
  });
  it('roast age is null when shelf is empty even with frozen portions', () => {
    const b = bag({
      consumedG: 0,
      portions: { a: { grams: 100, consumedG: 0, frozenOn: '2026-11-05' } },
    });
    expect(shelfG(b)).toBe(0);
    expect(currentG(b)).toBe(100);
    expect(roastAgeDays(b, '2026-11-11')).toBeNull();
  });
  it('clamp0', () => {
    expect(clamp0(-3)).toBe(0);
    expect(clamp0(2.5)).toBe(2.5);
  });
  it('portion age stops at frozenOn', () => {
    const p = { grams: 10, consumedG: 0, frozenOn: '2026-11-05' };
    expect(portionAgeDays(bag(), p)).toBe(4);
    expect(portionAgeDays(bag({ roastDate: null }), p)).toBeNull();
  });
  it('isActive', () => {
    expect(isActive(bag())).toBe(true);
    expect(isActive(bag({ archived: true }))).toBe(false);
    expect(isActive(bag({ consumedG: 100 }))).toBe(false);
    const frozenOnly = bag({
      consumedG: 0,
      portions: { a: { grams: 100, consumedG: 40, frozenOn: '2026-11-02' } },
    });
    expect(isActive(frozenOnly)).toBe(true);
    frozenOnly.portions.a.consumedG = 100;
    expect(isActive(frozenOnly)).toBe(false);
  });
});
