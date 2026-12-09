import type { Order, OrderExtra, OrderItem } from '../../types.ts';
import { equalAlloc, SplitError, validateOrder } from '../splits/index.ts';

export type DraftItem = Omit<OrderItem, 'bagGrams' | 'qty' | 'unitPrice'> & {
  bagGrams: string;
  qty: string;
  unitPrice: string;
};

type DraftExtra = Omit<OrderExtra, 'amountCents'> & { amount: string };

export type OrderDraft = Omit<Order, 'items' | 'extras' | 'fxRate' | 'tariffPct'> & {
  items: DraftItem[];
  extras: DraftExtra[];
  fxRate: string;
  tariffPct: string;
};

const numberFrom = (value: string) => (value.trim() ? Number(value) : NaN);

export function orderDraft(order: Order): OrderDraft {
  return {
    ...order,
    fxRate: String(order.fxRate),
    tariffPct: String(order.tariffPct),
    items: order.items.map((item) => ({
      ...item,
      bagGrams: String(item.bagGrams),
      qty: String(item.qty),
      unitPrice: String(item.unitPrice),
    })),
    extras: order.extras.map(({ amountCents, ...extra }) => ({
      ...extra,
      amount: (amountCents / 100).toFixed(2),
    })),
  };
}

export function draftItem(item: DraftItem): OrderItem {
  return {
    ...item,
    bagGrams: Math.round(numberFrom(item.bagGrams) * 10) / 10,
    qty: numberFrom(item.qty),
    unitPrice: numberFrom(item.unitPrice),
  };
}

export function draftEqualAlloc(item: DraftItem, participants: string[]): Record<string, number> {
  const coffee = draftItem(item);
  const tenths = Math.round(coffee.bagGrams * coffee.qty * 10);
  if (
    coffee.bagGrams <= 0 ||
    coffee.qty <= 0 ||
    !Number.isInteger(coffee.qty) ||
    !Number.isSafeInteger(tenths)
  ) {
    return {};
  }
  return equalAlloc(coffee, participants);
}

export function orderFromDraft(draft: OrderDraft): Order {
  const currency = draft.currency.trim().toUpperCase();
  const { seller: rawSeller, ...rest } = draft;
  const seller = typeof rawSeller === 'string' ? rawSeller.trim() : undefined;
  return {
    ...rest,
    ...(seller ? { seller } : {}),
    title: draft.title.trim(),
    currency,
    fxRate: currency === 'USD' ? 1 : numberFrom(draft.fxRate),
    tariffPct: numberFrom(draft.tariffPct),
    items: draft.items.map((item) => ({
      ...draftItem(item),
      name: item.name.trim(),
      roaster: item.roaster.trim(),
    })),
    extras: draft.extras.map(({ amount, ...extra }) => {
      const dollars = numberFrom(amount);
      const cents = Math.round(dollars * 100);
      return {
        ...extra,
        label: extra.label.trim(),
        amountCents: cents / 100 === dollars ? cents : NaN,
      };
    }),
  };
}

export function validateDraft(order: Order): void {
  if (!order.title) throw new SplitError('Enter an order title');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(order.date) ||
    new Date(order.date + 'T00:00:00Z').toJSON()?.slice(0, 10) !== order.date
  ) {
    throw new SplitError('Enter a valid order date');
  }
  if (!/^[A-Z]{3}$/.test(order.currency))
    throw new SplitError('Enter a three-letter currency code');
  if (order.items.length === 0) throw new SplitError('Add at least one item');
  validateOrder(order);
  for (const item of order.items) {
    if (!item.name || !item.roaster) throw new SplitError('Enter a name and roaster for each item');
  }
  if (order.extras.some((extra) => !extra.label))
    throw new SplitError('Enter a label for each extra');
}
