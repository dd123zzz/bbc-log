export type Cents = number;
export type Grams = number;
export type DateKey = string;
export type MonthKey = string;

export interface Person {
  id: string;
  name: string;
  initials: string;
  email?: string;
}

export interface Portion {
  grams: Grams;
  consumedG: Grams;
  frozenOn: DateKey;
}

export interface Bag {
  id: string;
  seq?: number;
  roaster: string;
  name: string;
  distributor: string;
  roastDate: DateKey | null;
  purchased: MonthKey;
  grams: Grams;
  costCents: Cents;
  consumedG: Grams;
  portions: Record<string, Portion>;
  note: string;
  orderRef?: { orderId: string; itemId: string };
  archived: boolean;
}
