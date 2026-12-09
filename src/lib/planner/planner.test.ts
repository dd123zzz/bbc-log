import { describe, expect, it } from 'vitest';
import { personShares, validateOrder } from '../splits/index.ts';
import { planCoffee, planToOrder, planTotals, type Plan, type PlanCoffee } from './index.ts';

const coffee = (
  id: string,
  bagGrams: number,
  bagPriceCents: number,
  desiredPerPersonG: number,
): PlanCoffee => ({
  id,
  roaster: 'Test Roaster',
  name: `Coffee ${id}`,
  bagGrams,
  bagPriceCents,
  desiredPerPersonG,
});
const p = coffee('P', 125, 4000, 50);
const q = coffee('Q', 250, 3000, 50);
const r = coffee('R', 100, 1800, 0);
const plan: Plan = { coffees: [p, q, r], people: 5 };

describe('planner', () => {
  it('matches the per-coffee proof for five people', () => {
    expect(planCoffee(p, plan.people)).toEqual({
      bags: 2,
      totalCents: 8000,
      perPersonCents: 1600,
      actualPerPersonG: 50,
      nextLowestG: 25,
    });
    expect(planCoffee(q, plan.people)).toEqual({
      bags: 1,
      totalCents: 3000,
      perPersonCents: 600,
      actualPerPersonG: 50,
      nextLowestG: 0,
    });
    expect(planCoffee(r, plan.people)).toEqual({
      bags: 0,
      totalCents: 0,
      perPersonCents: 0,
      actualPerPersonG: 0,
      nextLowestG: null,
    });
  });

  it('matches the plan totals and rounds per-person cost after summing', () => {
    expect(planTotals(plan)).toEqual({
      desiredPerPersonG: 100,
      totalCents: 11000,
      perPersonCents: 2200,
    });
    expect(
      planTotals({
        coffees: [coffee('S', 1, 1, 0.1), coffee('T', 1, 1, 0.2)],
        people: 3,
      }),
    ).toEqual({ desiredPerPersonG: 0.3, totalCents: 2, perPersonCents: 1 });
  });

  it('rounds grams to tenths and buys the minimum number of whole bags', () => {
    expect(planCoffee(coffee('S', 0.3, 101, 0.1), 3)).toEqual({
      bags: 1,
      totalCents: 101,
      perPersonCents: 34,
      actualPerPersonG: 0.1,
      nextLowestG: 0,
    });
    expect(planCoffee(coffee('T', 100, 2000, 40), 3)).toEqual({
      bags: 2,
      totalCents: 4000,
      perPersonCents: 1333,
      actualPerPersonG: 66.7,
      nextLowestG: 33.3,
    });
  });

  it('converts the plan to a USD order with the proven shares', () => {
    const participants = ['A', 'B', 'C', 'D', 'E'];
    const order = planToOrder(plan, {
      id: 'planned',
      title: 'Planned order',
      date: '2026-12-04',
      ownerUid: 'u',
      participants,
      newItemId: (id) => `item-${id}`,
    });
    expect(order).toEqual({
      id: 'planned',
      title: 'Planned order',
      status: 'ordered',
      date: '2026-12-04',
      ownerUid: 'u',
      viewerUids: [],
      currency: 'USD',
      fxRate: 1,
      tariffPct: 0,
      participants,
      items: [
        { id: 'item-P', roaster: p.roaster, name: p.name, bagGrams: 125, qty: 2, unitPrice: 40 },
        { id: 'item-Q', roaster: q.roaster, name: q.name, bagGrams: 250, qty: 1, unitPrice: 30 },
      ],
      alloc: {
        'item-P': { A: 50, B: 50, C: 50, D: 50, E: 50 },
        'item-Q': { A: 50, B: 50, C: 50, D: 50, E: 50 },
      },
      extras: [],
      payments: [],
      v: 1,
    });
    validateOrder(order);
    const shares = personShares(order);
    for (const person of participants) {
      expect(shares[person]).toEqual({
        grams: 100,
        coffeeCents: 2200,
        extrasCents: 0,
        totalCents: 2200,
        items: {
          'item-P': { grams: 50, cents: 1600 },
          'item-Q': { grams: 50, cents: 600 },
        },
      });
    }
  });
});

describe('invalid plans', () => {
  it.each([
    ['negative desired grams', { desiredPerPersonG: -0.01 }],
    ['negative price', { bagPriceCents: -1 }],
    ['fractional cents', { bagPriceCents: 1.5 }],
  ])('rejects %s', (_label, fields) => {
    expect(() => planCoffee({ ...p, ...fields }, plan.people)).toThrow(RangeError);
  });

  it('rejects a participant count that differs from the plan', () => {
    expect(() =>
      planToOrder(plan, {
        id: 'planned',
        title: 'Planned order',
        date: '2026-12-04',
        ownerUid: 'u',
        participants: ['A'],
        newItemId: (id) => id,
      }),
    ).toThrow(/Participant count/);
  });
});
