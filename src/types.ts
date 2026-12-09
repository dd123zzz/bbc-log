export type Cents = number;
export type Grams = number;
export type DateKey = string;
export type MonthKey = string;

export interface Person {
  id: string;
  name: string;
  initials: string;
  email?: string;
  uid?: string;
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
  /** Set while the bag's order is Ordered. Missing means the bag is on hand. */
  inTransit?: true;
  /** Day off roast when the peak band starts. Whole days from 0. */
  peakFromDays?: number;
  /** Day off roast when the past-peak band starts. Whole days from 0, after `peakFromDays`. */
  pastPeakFromDays?: number;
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
  selfId?: string;
  directory?: { people: Person[]; selfId: string; accessRevision: number };
  grants?: Record<string, { personId: string; revision: number }>;
  accessRevision?: number;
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

export type OrderStatus = 'ordered' | 'received';

export interface Order {
  id: string;
  ownerUid: string;
  viewerUids: string[];
  /** Searchable grant revisions, scoped to ownerUid. */
  viewerGrants?: string[];
  accessRevision?: number;
  editRevision?: number;
  title: string;
  /** A shop or a method. Missing means use `title`. */
  seller?: string;
  /** Missing means received. */
  status?: OrderStatus;
  /** Set when the order is received. */
  receivedOn?: DateKey;
  date: DateKey;
  currency: string;
  /** USD per unit of the order currency. */
  fxRate: number;
  tariffPct: number;
  items: OrderItem[];
  extras: OrderExtra[];
  /** Person IDs in display order. */
  participants: string[];
  people?: Record<string, { name: string; initials: string; email?: string; uid?: string }>;
  /** Grams by item ID and then person ID. */
  alloc: Record<string, Record<string, Grams>>;
  payments: Payment[];
  v: 1;
}

export type InviteStatus = 'open' | 'claimed' | 'approved' | 'rejected' | 'revoked';

export interface Invite {
  code: string;
  ownerUid: string;
  ownerName: string;
  personId: string;
  personName: string;
  status: InviteStatus;
  createdAt: string;
  claimedUid?: string;
  /** Display only. */
  claimedEmail?: string;
  /** Present after a claim that matched the account email in the rules. */
  claimVersion?: number;
  approvedRevision?: number;
  v: 1;
}
