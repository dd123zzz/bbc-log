import type { Cents, DateKey, Grams } from '../../types.ts';

export interface OrderItem {
  id: string;
  roaster: string;
  name: string;
  bagGrams: Grams;
  qty: number;
  /** Price per bag in the order currency. */
  unitPrice: number;
}

export interface OrderExtra {
  id: string;
  label: string;
  amountCents: Cents;
}

export interface Payment {
  id: string;
  from: string;
  to: 'seller' | string;
  amountCents: Cents;
  at: DateKey;
}

export interface Order {
  id: string;
  ownerUid: string;
  viewerEmails: string[];
  title: string;
  date: DateKey;
  currency: string;
  /** USD per unit of the order currency. */
  fxRate: number;
  tariffPct: number;
  items: OrderItem[];
  extras: OrderExtra[];
  /** Person IDs in display order. */
  participants: string[];
  /** Grams by item ID and then person ID. */
  alloc: Record<string, Record<string, Grams>>;
  payments: Payment[];
  v: 1;
}
