import { describe, expect, it } from 'vitest';
import type { Bag, Order } from '../../types.ts';
import { equalAlloc, saveOrderOps } from '../splits/index.ts';
import { applyOps } from './apply.ts';
import { receiveOrderOps, unreceiveOrderOps, ReceiveError } from './receive.ts';
import { UsageError, correctWeight, logBrew } from './usage.ts';

const nowIso = '2027-01-03T12:00:00Z';
const x = {
  id: 'X',
  roaster: 'Test Roaster',
  name: 'Coffee X',
  bagGrams: 100,
  qty: 1,
  unitPrice: 40,
};
const y = {
  id: 'Y',
  roaster: 'Test Roaster',
  name: 'Coffee Y',
  bagGrams: 200,
  qty: 1,
  unitPrice: 30,
};
const people = ['A', 'B', 'C', 'D'];
/** The canonical Order 1 from `splits.test.ts` (PLAN Stage 8), saved as Ordered by Roastful. */
const order1: Order = {
  id: 'order-1',
  ownerUid: 'u',
  viewerUids: [],
  title: 'Coffee order',
  seller: 'Roastful',
  status: 'ordered',
  date: '2026-12-04',
  currency: 'USD',
  fxRate: 1,
  tariffPct: 0,
  items: [x, y],
  extras: [{ id: 'shipping', label: 'Shipping', amountCents: 1200 }],
  participants: people,
  alloc: { X: equalAlloc(x, people), Y: equalAlloc(y, ['A', 'B', 'C']) },
  payments: [],
  v: 1,
};
const xPath = 'users/u/bags/bag-X';
const yPath = 'users/u/bags/bag-Y';
const newBagId = (id: string) => 'bag-' + id;

function ordered() {
  const store = applyOps(
    new Map(),
    saveOrderOps('u', order1, 'A', { newBagId, existingBags: [] }),
    nowIso,
  );
  const bags = [store.get(xPath), store.get(yPath)] as unknown as Bag[];
  return { store, bags };
}

describe('receiveOrderOps', () => {
  it('is one batch: one order update and two bag updates', () => {
    const { store, bags } = ordered();
    const ops = receiveOrderOps('u', order1, bags, { receivedOn: '2027-01-03' });
    expect(ops).toHaveLength(3);
    expect(ops.map((op) => op.kind)).toEqual(['update', 'update', 'update']);
    expect(ops.map((op) => op.path)).toEqual(['orders/order-1', xPath, yPath]);
    const after = applyOps(store, ops, nowIso);
    expect(after.get('orders/order-1')).toMatchObject({
      status: 'received',
      receivedOn: '2027-01-03',
    });
    for (const path of [xPath, yPath]) {
      expect(after.get(path)).toMatchObject({ purchased: '2027-01' });
      expect(after.get(path)).not.toHaveProperty('inTransit');
    }
  });

  it('receives Order 1 into my 2 bags at $11.00 and $12.68, purchased 2027-01', () => {
    const { store, bags } = ordered();
    expect(bags).toHaveLength(2);
    const after = applyOps(
      store,
      receiveOrderOps('u', order1, bags, { receivedOn: '2027-01-03' }),
      nowIso,
    );
    expect(after.get(xPath)).toMatchObject({ grams: 25, costCents: 1100, purchased: '2027-01' });
    expect(after.get(yPath)).toMatchObject({ grams: 66.7, costCents: 1268, purchased: '2027-01' });
  });

  it('bumps the edit revision so the rules accept the order update', () => {
    const { bags } = ordered();
    const [orderOp] = receiveOrderOps(
      'u',
      { ...order1, editRevision: 4, accessRevision: 1 },
      bags,
      { receivedOn: '2027-01-03' },
      { access: { accessRevision: 2 } },
    );
    expect(orderOp).toMatchObject({
      kind: 'update',
      fields: { editRevision: 5, accessRevision: 2, viewerGrants: [] },
    });
  });

  it('writes provided roast date and peak fields per bag', () => {
    const { store, bags } = ordered();
    const ops = receiveOrderOps('u', order1, bags, {
      receivedOn: '2027-01-03',
      bags: {
        'bag-X': { roastDate: '2026-12-28', peakFromDays: 5, pastPeakFromDays: 20 },
        'bag-Y': { peakFromDays: 3 },
      },
    });
    const after = applyOps(store, ops, nowIso);
    expect(after.get(xPath)).toMatchObject({
      roastDate: '2026-12-28',
      peakFromDays: 5,
      pastPeakFromDays: 20,
    });
    expect(after.get(yPath)).toMatchObject({ roastDate: null, peakFromDays: 3 });
    expect(after.get(yPath)).not.toHaveProperty('pastPeakFromDays');
  });

  it('writes -0 peak days as 0', () => {
    const { store, bags } = ordered();
    const ops = receiveOrderOps('u', order1, bags, {
      receivedOn: '2027-01-03',
      bags: { 'bag-X': { peakFromDays: -0, pastPeakFromDays: 9 } },
    });
    const fields = (ops[1] as { fields: Record<string, number> }).fields;
    expect(Object.is(fields.peakFromDays, 0)).toBe(true);
    expect(Object.is(applyOps(store, ops, nowIso).get(xPath)?.peakFromDays, 0)).toBe(true);
  });

  it('rejects an already received order, with no ops', () => {
    const { bags } = ordered();
    for (const status of ['received', undefined] as const) {
      expect(() =>
        receiveOrderOps('u', { ...order1, status }, bags, { receivedOn: '2027-01-03' }),
      ).toThrow(ReceiveError);
    }
  });

  it('rejects an invalid received date or an unknown bag', () => {
    const { bags } = ordered();
    expect(() => receiveOrderOps('u', order1, bags, { receivedOn: '2027-13-01' })).toThrow(
      ReceiveError,
    );
    expect(() =>
      receiveOrderOps('u', order1, bags, { receivedOn: '2027-01-03', bags: { nope: {} } }),
    ).toThrow(ReceiveError);
  });

  it('rejects invalid peak fields', () => {
    const { bags } = ordered();
    const receive = (detail: Parameters<typeof receiveOrderOps>[3]['bags']) =>
      receiveOrderOps('u', order1, bags, { receivedOn: '2027-01-03', bags: detail });
    expect(() => receive({ 'bag-X': { peakFromDays: 2.5 } })).toThrow(UsageError);
    expect(() => receive({ 'bag-X': { peakFromDays: -1 } })).toThrow(UsageError);
    expect(() => receive({ 'bag-X': { pastPeakFromDays: Number.NaN } })).toThrow(UsageError);
    expect(() => receive({ 'bag-X': { peakFromDays: 20, pastPeakFromDays: 20 } })).toThrow(
      UsageError,
    );
    expect(() => receive({ 'bag-X': { peakFromDays: 21, pastPeakFromDays: 20 } })).toThrow(
      UsageError,
    );
    expect(() => receive({ 'bag-X': { peakFromDays: 0, pastPeakFromDays: 1 } })).not.toThrow();
    expect(() => receive({ 'bag-X': { peakFromDays: 5 } })).not.toThrow();
  });
});

describe('unreceiveOrderOps', () => {
  function received() {
    const { store, bags } = ordered();
    const after = applyOps(
      store,
      receiveOrderOps('u', order1, bags, { receivedOn: '2027-01-03' }),
      nowIso,
    );
    return {
      store: after,
      order: after.get('orders/order-1') as unknown as Order,
      bags: [after.get(xPath), after.get(yPath)] as unknown as Bag[],
    };
  }

  it('puts the order and its bags back in one batch', () => {
    const { store, order, bags } = received();
    const ops = unreceiveOrderOps('u', order, bags);
    expect(ops).toHaveLength(3);
    const after = applyOps(store, ops, nowIso);
    const back = after.get('orders/order-1') as unknown as Order;
    expect(back.status).toBe('ordered');
    expect(back).not.toHaveProperty('receivedOn');
    for (const path of [xPath, yPath]) {
      expect(after.get(path)).toMatchObject({ inTransit: true, purchased: '2026-12' });
    }
  });

  it('is rejected after a brew', () => {
    const { store, order } = received();
    const ctx = { uid: 'u', today: '2027-01-04', nowIso, newId: () => 'brew' };
    const brewed = applyOps(
      store,
      logBrew(ctx, store.get(xPath) as unknown as Bag, { grams: 15 }),
      nowIso,
    );
    const bags = [brewed.get(xPath), brewed.get(yPath)] as unknown as Bag[];
    expect(() => unreceiveOrderOps('u', order, bags)).toThrow(ReceiveError);
  });

  it('is rejected when a brew was corrected back to full (consumedG 0, lastDoseG set)', () => {
    const { store, order } = received();
    const ctx = { uid: 'u', today: '2027-01-04', nowIso, newId: () => 'e' };
    const x = store.get(xPath) as unknown as Bag;
    const brewed = applyOps(store, logBrew(ctx, x, { grams: 15 }), nowIso);
    const corrected = applyOps(
      brewed,
      correctWeight(ctx, brewed.get(xPath) as unknown as Bag, { measuredG: 25 }),
      nowIso,
    );
    const after = corrected.get(xPath) as unknown as Bag;
    expect(after.consumedG).toBe(0);
    expect(after.lastDoseG).toBe(15);
    const bags = [after, corrected.get(yPath)] as unknown as Bag[];
    expect(() => unreceiveOrderOps('u', order, bags)).toThrow(ReceiveError);
  });

  it('is rejected when a bag has a negative correction', () => {
    const { order, bags } = received();
    bags[0] = { ...bags[0], consumedG: -2 };
    expect(() => unreceiveOrderOps('u', order, bags)).toThrow(ReceiveError);
  });

  it('is rejected when a bag has frozen portions', () => {
    const { order, bags } = received();
    bags[1] = { ...bags[1], portions: { p: { grams: 5, consumedG: 0, frozenOn: '2027-01-04' } } };
    expect(() => unreceiveOrderOps('u', order, bags)).toThrow(ReceiveError);
  });

  it('is rejected for an order received before receiving existed (no received date)', () => {
    const { order, bags } = received();
    const legacy: Order = { ...order };
    delete legacy.status;
    delete legacy.receivedOn;
    expect(() => unreceiveOrderOps('u', legacy, bags)).toThrow(ReceiveError);
  });

  it('is rejected for an order that is not received', () => {
    const { bags } = ordered();
    expect(() => unreceiveOrderOps('u', order1, bags)).toThrow(ReceiveError);
  });
});
