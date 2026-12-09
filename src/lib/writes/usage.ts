import type { WriteOp } from '../../data/repo.ts';
import type { Bag, DateKey, Grams, LogEntry, MonthKey } from '../../types.ts';
import { isDateKey, monthKeyOf } from '../dates/index.ts';
import { shelfG } from '../inventory/index.ts';
import { arrayRemove, arrayUnion, deleteField, increment } from './ops.ts';
import { bagPath, logPath } from './paths.ts';

export interface UsageCtx {
  uid: string;
  today: DateKey;
  nowIso: string;
  newId: () => string;
  monthEntryCount?: number;
}

export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UsageError';
  }
}

export const MAX_MONTH_ENTRIES = 2000;

/** True once a bag has any usage: consumed or corrected grams, portions, or a remembered dose. */
export function isUsed(bag: Bag): boolean {
  return bag.consumedG !== 0 || Object.keys(bag.portions).length > 0 || bag.lastDoseG !== undefined;
}

/** Turns `-0` into `0`. Firestore stores -0 as a double, which the rules' `is int` rejects. */
export function peakDays<T extends number | null | undefined>(value: T): T {
  return (value === 0 ? 0 : value) as T;
}

function assertOnHand(bag: Bag): void {
  if (bag.inTransit === true) throw new UsageError('This bag is still on the way');
}

const r1 = (x: number): number => Math.round(x * 10) / 10;

function check(g: number, what: string): number {
  if (!Number.isFinite(g)) throw new UsageError(`${what} must be a number`);
  return r1(g);
}

function entryBase(ctx: UsageCtx, bag: Bag, kind: LogEntry['kind'], grams: Grams): LogEntry {
  return { id: ctx.newId(), at: ctx.nowIso, bagId: bag.id, kind, grams };
}

function withOptional(e: LogEntry, portionId?: string, note?: string): LogEntry {
  if (portionId !== undefined) e.portionId = portionId;
  if (note !== undefined) e.note = note;
  return e;
}

function ops(ctx: UsageCtx, bag: Bag, entry: LogEntry, fields: Record<string, unknown>): WriteOp[] {
  const month = monthKeyOf(ctx.today);
  if ((ctx.monthEntryCount ?? 0) >= MAX_MONTH_ENTRIES) {
    throw new UsageError(
      `The ${month} usage log is full (2,000 entries). Delete an entry from that month before logging more.`,
    );
  }
  return [
    {
      kind: 'set',
      path: logPath(ctx.uid, month),
      merge: true,
      data: { entries: arrayUnion(entry), v: 1 },
    },
    { kind: 'update', path: bagPath(ctx.uid, bag.id), fields },
  ];
}

function getPortion(bag: Bag, id: string): Bag['portions'][string] {
  const p = bag.portions[id];
  if (!p) throw new UsageError(`Portion ${id} not found`);
  return p;
}

const counterKey = (portionId?: string): string =>
  portionId === undefined ? 'consumedG' : `portions.${portionId}.consumedG`;

export function logBrew(
  ctx: UsageCtx,
  bag: Bag,
  input: { grams: Grams; portionId?: string; note?: string },
): WriteOp[] {
  assertOnHand(bag);
  const g = check(input.grams, 'grams');
  if (g <= 0) throw new UsageError('grams must be greater than 0');
  if (input.portionId === undefined) {
    if (g > shelfG(bag)) throw new UsageError('Not enough coffee on the shelf');
  } else {
    const p = getPortion(bag, input.portionId);
    if (g > r1(p.grams - p.consumedG)) throw new UsageError('Not enough coffee in that portion');
  }
  const entry = withOptional(entryBase(ctx, bag, 'brew', g), input.portionId, input.note);
  return ops(ctx, bag, entry, {
    [counterKey(input.portionId)]: increment(g),
    lastDoseG: g,
  });
}

export function correctWeight(
  ctx: UsageCtx,
  bag: Bag,
  input: { measuredG: Grams; portionId?: string; note?: string },
): WriteOp[] {
  assertOnHand(bag);
  const m = check(input.measuredG, 'measuredG');
  let original: number;
  let remaining: number;
  if (input.portionId === undefined) {
    let held = 0;
    for (const p of Object.values(bag.portions)) held += p.grams;
    original = r1(bag.grams - held);
    remaining = shelfG(bag);
  } else {
    const p = getPortion(bag, input.portionId);
    original = p.grams;
    remaining = r1(p.grams - p.consumedG);
  }
  if (m < 0) throw new UsageError('Measured weight cannot be negative');
  if (m > original) throw new UsageError('Measured weight exceeds what was originally there');
  const delta = r1(remaining - m);
  if (delta === 0) return [];
  const entry = withOptional(entryBase(ctx, bag, 'correct', delta), input.portionId, input.note);
  return ops(ctx, bag, entry, {
    [counterKey(input.portionId)]: increment(delta),
  });
}

export function freeze(ctx: UsageCtx, bag: Bag, input: { portions: Grams[] }): WriteOp[] {
  assertOnHand(bag);
  if (input.portions.length === 0) throw new UsageError('Add at least one portion');
  const grams = input.portions.map((g) => check(g, 'portion'));
  if (grams.some((g) => g <= 0)) throw new UsageError('Each portion must be greater than 0');
  const sum = r1(grams.reduce((a, b) => a + b, 0));
  if (sum > shelfG(bag)) throw new UsageError('Portions exceed what is on the shelf');
  const ids = grams.map(() => ctx.newId());
  const entry: LogEntry = { ...entryBase(ctx, bag, 'freeze', sum), portionIds: ids };
  const fields: Record<string, unknown> = {};
  ids.forEach((id, i) => {
    fields[`portions.${id}`] = { grams: grams[i], consumedG: 0, frozenOn: ctx.today };
  });
  return ops(ctx, bag, entry, fields);
}

/**
 * Reverse one log entry. When `currentEntries` (the latest log snapshot) is given, the entry must
 * still be in it (guards stale double-taps) and a freeze cannot be deleted while any entry
 * references one of its portions (even a correction that nets the portion back to 0).
 */
export function deleteEntry(
  ctx: UsageCtx,
  bag: Bag,
  entry: LogEntry,
  month: MonthKey,
  currentEntries?: LogEntry[],
): WriteOp[] {
  if (currentEntries !== undefined && !currentEntries.some((e) => e.id === entry.id)) {
    throw new UsageError('entry already deleted');
  }
  let fields: Record<string, unknown>;
  if (entry.kind === 'freeze') {
    fields = {};
    const ids = new Set(entry.portionIds ?? []);
    if (
      currentEntries?.some(
        (e) => e.id !== entry.id && e.portionId !== undefined && ids.has(e.portionId),
      )
    ) {
      throw new UsageError('portion already used');
    }
    for (const id of ids) {
      const p = bag.portions[id];
      if (!p || r1(p.consumedG) !== 0) throw new UsageError('portion already used');
      fields[`portions.${id}`] = deleteField();
    }
  } else {
    if (entry.portionId !== undefined) getPortion(bag, entry.portionId);
    fields = { [counterKey(entry.portionId)]: increment(-entry.grams) };
  }
  return [
    {
      kind: 'set',
      path: logPath(ctx.uid, month),
      merge: true,
      data: { entries: arrayRemove(entry), v: 1 },
    },
    { kind: 'update', path: bagPath(ctx.uid, bag.id), fields },
  ];
}

/**
 * Checks the two peak-window fields. `undefined` means "leave alone", `null` means "not set".
 * Each must be a whole number from 0, and peak must come before past peak when both are set.
 */
export function checkPeakWindow(
  peakFromDays?: number | null,
  pastPeakFromDays?: number | null,
): void {
  const whole = (value: number | null | undefined, label: string): void => {
    if (value === undefined || value === null) return;
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new UsageError(`${label} must be a whole number of days, 0 or more`);
    }
  };
  whole(peakFromDays, 'Peak starts on day');
  whole(pastPeakFromDays, 'Past peak starts on day');
  if (
    peakFromDays !== undefined &&
    peakFromDays !== null &&
    pastPeakFromDays !== undefined &&
    pastPeakFromDays !== null &&
    peakFromDays >= pastPeakFromDays
  ) {
    throw new UsageError('Peak must start before past peak');
  }
}

/**
 * `roastDate`, `note`, `peakFromDays`, and `pastPeakFromDays` are each left alone when undefined.
 * For the two peak fields, `null` removes the field.
 */
export function editBag(
  ctx: UsageCtx,
  bag: Bag,
  {
    roastDate,
    note,
    peakFromDays,
    pastPeakFromDays,
  }: {
    roastDate?: DateKey | null;
    note?: string;
    peakFromDays?: number | null;
    pastPeakFromDays?: number | null;
  },
): WriteOp[] {
  const fields: Record<string, unknown> = {};
  if (roastDate !== undefined) {
    if (roastDate !== null && !isDateKey(roastDate)) {
      throw new UsageError('Enter a valid roast date in YYYY-MM-DD format');
    }
    fields.roastDate = roastDate;
  }
  if (note !== undefined) fields.note = note;
  // Validate the resulting pair, so changing one field can't leave the bag out of order.
  const peak = peakDays(peakFromDays);
  const past = peakDays(pastPeakFromDays);
  checkPeakWindow(
    peak === undefined ? (bag.peakFromDays ?? null) : peak,
    past === undefined ? (bag.pastPeakFromDays ?? null) : past,
  );
  if (peak !== undefined) fields.peakFromDays = peak ?? deleteField();
  if (past !== undefined) fields.pastPeakFromDays = past ?? deleteField();
  return [{ kind: 'update', path: bagPath(ctx.uid, bag.id), fields }];
}
