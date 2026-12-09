import type { Bag, Cents, DateKey, MonthKey } from '../../types.ts';
import {
  activePortions,
  isActive,
  isOnHand,
  portionAgeDays,
  roastAgeDays,
} from '../inventory/index.ts';
import {
  avgPerPurchaseMonthCents,
  rollingAverageCents,
  spendByMonth,
  spendByRoaster,
  spendBySeller,
  stockOnHand,
  totalSpendCents,
} from './index.ts';

interface PurchaseMonth {
  month: MonthKey;
  cents: Cents;
  centsPerGram: number | null;
}

interface OpenBag {
  bag: Bag;
  ageDays: number;
  frozen: boolean;
}

function purchaseMonths(bags: Bag[]): PurchaseMonth[] {
  const gramsByMonth = new Map<MonthKey, number>();
  for (const { purchased, grams, inTransit } of bags) {
    if (inTransit === true) continue;
    gramsByMonth.set(purchased, (gramsByMonth.get(purchased) ?? 0) + grams);
  }
  return Object.entries(spendByMonth(bags))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, cents]) => {
      const grams = gramsByMonth.get(month) ?? 0;
      return { month, cents, centsPerGram: grams > 0 ? cents / grams : null };
    });
}

function oldestOpenBags(bags: Bag[], today: DateKey): OpenBag[] {
  const datedBags: OpenBag[] = [];
  for (const bag of bags) {
    if (!isOnHand(bag) || bag.roastDate === null || !isActive(bag)) continue;
    const shelfAge = roastAgeDays(bag, today);
    if (shelfAge !== null) {
      datedBags.push({ bag, ageDays: shelfAge, frozen: false });
      continue;
    }
    let oldestPortionAge: number | null = null;
    for (const [, portion] of activePortions(bag)) {
      const age = portionAgeDays(bag, portion);
      if (age !== null && (oldestPortionAge === null || age > oldestPortionAge)) {
        oldestPortionAge = age;
      }
    }
    if (oldestPortionAge !== null) {
      datedBags.push({ bag, ageDays: oldestPortionAge, frozen: true });
    }
  }
  return datedBags.sort((a, b) => b.ageDays - a.ageDays || a.bag.id.localeCompare(b.bag.id));
}

export function buildDashboard(bags: Bag[], today: DateKey, rollingMonths: number) {
  return {
    stock: stockOnHand(bags),
    totalSpendCents: totalSpendCents(bags),
    purchaseAverageCents: avgPerPurchaseMonthCents(bags),
    rollingAverageCents: rollingAverageCents(bags, today, rollingMonths),
    months: purchaseMonths(bags),
    byRoaster: spendByRoaster(bags),
    bySeller: spendBySeller(bags),
    oldestBags: oldestOpenBags(bags, today),
  };
}
