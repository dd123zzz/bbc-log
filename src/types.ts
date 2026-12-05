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
  lastDoseG?: Grams;
}

export type LogKind = 'brew' | 'correct' | 'freeze';
/** brew: grams consumed (>0), from the shelf or from portionId. correct: grams = change to consumed (positive means more consumed), on the shelf or portionId. freeze: grams = total moved off the shelf; portionIds = ids created. */
export interface LogEntry {
  id: string;
  at: string;
  bagId: string;
  kind: LogKind;
  grams: Grams;
  portionId?: string;
  portionIds?: string[];
  note?: string;
}
export interface MonthLog {
  entries: LogEntry[];
  v: 1;
}
export type ThemePref = 'system' | 'light' | 'dark';
export interface Settings {
  people: Person[];
  rollingMonths: number;
  theme: ThemePref;
  v: 1;
}
export const DEFAULT_SETTINGS: Settings = { people: [], rollingMonths: 3, theme: 'system', v: 1 };
export interface ImportWarning {
  seq: number | null;
  field: string;
  message: string;
}
