import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatPerGram } from '../../src/lib/format/index.ts';
import { importInventoryCsv } from '../../src/lib/import/index.ts';
import { costPerGramCents, currentG, roastAgeDays } from '../../src/lib/inventory/index.ts';
import {
  avgPerPurchaseMonthCents,
  rollingAverageCents,
  spendByMonth,
  spendByRoaster,
  totalSpendCents,
} from '../../src/lib/stats/index.ts';

const path = resolve(__dirname, '../fixtures/private/dd-inventory.csv');
const exists = existsSync(path);
if (!exists)
  console.info(
    'Private fixture tests/fixtures/private/dd-inventory.csv is missing; skipping golden inventory test.',
  );

const AS_OF = '2026-12-04';
const r1 = (x: number): number => Math.round(x * 10) / 10;

describe.skipIf(!exists)('inventory golden (private fixture)', () => {
  const { bags, warnings, sheet, sheetDate } = importInventoryCsv(
    exists ? readFileSync(path, 'utf8') : '',
    {
      asOf: AS_OF,
    },
  );
  const bySeq = new Map(bags.map((b) => [b.seq, b]));

  it('imports 46 bags with no warnings', () => {
    expect(bags).toHaveLength(46);
    expect(warnings).toEqual([]);
  });
  it('auto-detects the sheet date', () => {
    expect(sheetDate).toBe('2026-12-04');
  });
  it('totals', () => {
    expect(r1(bags.reduce((a, b) => a + b.grams, 0))).toBe(5072.1);
    expect(r1(bags.reduce((a, b) => a + currentG(b), 0))).toBe(3350.8);
    expect(totalSpendCents(bags)).toBe(66870);
  });
  it('spend by month and averages', () => {
    expect(spendByMonth(bags)).toEqual({
      '2026-07': 2175,
      '2026-08': 14240,
      '2026-09': 6856,
      '2026-10': 9640,
      '2026-11': 16694,
      '2026-12': 17265,
    });
    expect(avgPerPurchaseMonthCents(bags)).toBe(11145);
    expect(rollingAverageCents(bags, AS_OF, 3)).toBe(14533);
  });
  it('spend by roaster', () => {
    const s = spendByRoaster(bags);
    expect(s[0]).toMatchObject({ name: 'TPC', cents: 16157, bags: 3 });
    expect(s.find((e) => e.key === 'datura')).toMatchObject({ bags: 6, cents: 6656 });
    expect(s.find((e) => e.key === 'moonwake')).toMatchObject({ bags: 2, cents: 10600 });
    expect(s.filter((e) => e.key === 'special guests')).toHaveLength(1);
  });
  it('every row matches the sheet', () => {
    expect(sheet).toHaveLength(46);
    for (const row of sheet) {
      const b = bySeq.get(row.seq)!;
      expect(row.current, `sheet current #${row.seq}`).not.toBeNull();
      expect(currentG(b), `current #${row.seq}`).toBe(r1(row.current as number));
      expect(formatPerGram(costPerGramCents(b)), `$/g #${row.seq}`).toBe(`${row.perGram}/g`);
      expect(roastAgeDays(b, AS_OF), `days #${row.seq}`).toBe(row.daysOfRoast);
    }
  });
  it('spot checks', () => {
    expect(roastAgeDays(bySeq.get(8)!, AS_OF)).toBe(142);
    expect(roastAgeDays(bySeq.get(42)!, AS_OF)).toBe(9);
    expect(roastAgeDays(bySeq.get(38)!, AS_OF)).toBe(125);
    expect(roastAgeDays(bySeq.get(43)!, AS_OF)).toBeNull();
  });
});
