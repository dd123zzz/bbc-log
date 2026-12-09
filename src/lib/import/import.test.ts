import { describe, expect, it } from 'vitest';
import { importInventoryCsv, parseCsv } from './index.ts';

describe('parseCsv', () => {
  it('handles quotes, commas, doubled quotes', () => {
    expect(parseCsv('a,"b,c","say ""hi"""\n1,2,3\n')).toEqual([
      ['a', 'b,c', 'say "hi"'],
      ['1', '2', '3'],
    ]);
  });
  it('handles CRLF, no trailing newline, embedded newline, empty fields', () => {
    expect(parseCsv('a,,c\r\n"x\ny",2')).toEqual([
      ['a', '', 'c'],
      ['x\ny', '2'],
    ]);
  });
});

describe('parseCsv mid-field quotes', () => {
  it('treats mid-field quotes as literal', () => {
    expect(parseCsv('a,12oz "Holiday" blend,c\n')).toEqual([['a', '12oz "Holiday" blend', 'c']]);
  });
  it('unbalanced 5" bag does not swallow later rows', () => {
    expect(parseCsv('1,5" bag,x\n2,y,z\n')).toEqual([
      ['1', '5" bag', 'x'],
      ['2', 'y', 'z'],
    ]);
  });
});

const HEADER =
  'id,roaster,description,distributor,roast,amount,consumed,current,cost,pur. month,comment,$/g,days of roast';
const csv = (...lines: string[]): string =>
  ['junk,,,,', ',,,,,,,3.0,$1.00', HEADER, ...lines].join('\n') + '\n';
const csvDated = (...lines: string[]): string =>
  ['junk,,,,', ',,,,,,,3.0,$1.00,,,,12/4/2026', HEADER, ...lines].join('\n') + '\n';
const opts = { asOf: '2026-12-04' };

describe('importInventoryCsv', () => {
  it('detects header below junk and maps fields', () => {
    const r = importInventoryCsv(
      csvDated('1,Sey,"eth, x",direct,11/20,100,40,60,"$12.50",nov,"a, b",$0.125,14'),
      opts,
    );
    expect(r.warnings).toEqual([]);
    expect(r.sheetDate).toBe('2026-12-04');
    expect(r.bags[0]).toMatchObject({
      id: 'import-1',
      seq: 1,
      roaster: 'Sey',
      name: 'eth, x',
      distributor: 'direct',
      roastDate: '2026-11-20',
      purchased: '2026-11',
      grams: 100,
      consumedG: 40,
      costCents: 1250,
      note: 'a, b',
      archived: false,
      portions: {},
    });
    expect(r.sheet).toEqual([{ seq: 1, current: 60, perGram: '$0.125', daysOfRoast: 14 }]);
  });
  it('walks purchase years backward by seq (Dec->Jan rollover)', () => {
    const r = importInventoryCsv(
      csv(
        '1,a,b,c,11/20,10,0,10,$5,nov,,$0.5,N/A',
        '2,a,b,c,12/28,10,0,10,$5,dec,,$0.5,N/A',
        '3,a,b,c,1/2,10,0,10,$5,Jan,,$0.5,N/A',
        '4,a,b,c,,10,0,10,$0,jan,,$0.0,N/A',
      ),
      { asOf: '2027-01-10' },
    );
    expect(r.bags.map((b) => b.purchased)).toEqual(['2026-11', '2026-12', '2027-01', '2027-01']);
    expect(r.bags[1].roastDate).toBe('2026-12-28');
    expect(r.bags[2].roastDate).toBe('2027-01-02');
    expect(r.bags[3].roastDate).toBeNull();
    expect(r.bags[3].costCents).toBe(0);
  });
  it('last row after asOf month goes to the prior year; earlier months stay in that year', () => {
    const r = importInventoryCsv(
      csv('1,a,b,c,,10,0,10,$5,mar,,x,N/A', '2,a,b,c,,10,0,10,$5,dec,,x,N/A'),
      { asOf: '2026-03-01' },
    );
    expect(r.bags.map((b) => b.purchased)).toEqual(['2025-03', '2025-12']);
  });
  it('roast year is nearest the 15th of the purchase month, not after asOf', () => {
    const r = importInventoryCsv(
      csv(
        '1,a,b,c,12/2,10,0,10,$5,nov,,x,N/A',
        '2,a,b,c,12/28,10,0,10,$5,dec,,x,N/A',
        '3,a,b,c,12/28,10,0,10,$5,jan,,x,N/A',
      ),
      { asOf: '2027-01-10' },
    );
    expect(r.bags[0].roastDate).toBe('2026-12-02');
    expect(r.bags[1].roastDate).toBe('2026-12-28');
    expect(r.bags[2].roastDate).toBe('2026-12-28');
  });
  it('roast date formats and validation', () => {
    const r = importInventoryCsv(
      csv(
        '1,a,b,c,11/20/2026,10,0,10,$5,nov,,x,N/A',
        '2,a,b,c,2026-11-21,10,0,10,$5,nov,,x,N/A',
        '3,a,b,c,2/31,10,0,10,$5,nov,,x,N/A',
        '4,a,b,c,hello,10,0,10,$5,nov,,x,N/A',
      ),
      opts,
    );
    expect(r.bags.map((b) => b.roastDate)).toEqual(['2026-11-20', '2026-11-21', null, null]);
    expect(r.bags).toHaveLength(4);
    expect(r.warnings.map((w) => [w.seq, w.field])).toEqual([
      [3, 'roast'],
      [4, 'roast'],
    ]);
    expect(r.warnings[0].message).toContain('2/31');
  });
  it('warns on mismatches naming field and value; custom idFor', () => {
    const r = importInventoryCsv(csvDated('7,a,b,c,11/20,100,40,50,$5,nov,,$0.05,99'), {
      ...opts,
      idFor: (s) => `x${s}`,
    });
    expect(r.bags[0].id).toBe('x7');
    expect(r.warnings.map((w) => [w.seq, w.field])).toEqual([
      [7, 'current'],
      [7, 'days of roast'],
    ]);
    expect(r.warnings[1].message).toContain('99');
  });
  it('sheetDate drives the days-of-roast check; skipped when none', () => {
    const line = '1,a,b,c,11/20,10,0,10,$5,nov,,x,14';
    expect(importInventoryCsv(csv(line), opts).warnings).toEqual([]);
    expect(importInventoryCsv(csv(line), opts).sheetDate).toBeNull();
    // asOf Dec 4 would be 14 days; override sheetDate makes it mismatch
    const r = importInventoryCsv(csv(line), { ...opts, sheetDate: '2026-12-10' });
    expect(r.sheetDate).toBe('2026-12-10');
    expect(r.warnings).toHaveLength(1);
    expect(importInventoryCsv(csvDated(line), opts).warnings).toEqual([]);
  });
  it('blank current is null in sheet rows', () => {
    const r = importInventoryCsv(csv('1,a,b,c,,10,0,,$5,nov,,x,N/A'), opts);
    expect(r.sheet[0].current).toBeNull();
    expect(r.warnings).toEqual([]);
  });
  it('skips blank-id rows and bad rows naming field and value', () => {
    const r = importInventoryCsv(
      csv(',,,,,,,,,,,,', '2,a,b,c,,abc,0,0,$5,nov,,x,N/A', '3,a,b,c,,10,,10,$5,nov,,$0.5,N/A'),
      opts,
    );
    expect(r.bags.map((b) => b.seq)).toEqual([3]);
    expect(r.bags[0].consumedG).toBe(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ seq: 2, field: 'amount' });
    expect(r.warnings[0].message).toContain('abc');
  });
  it('skips later duplicate seq', () => {
    const r = importInventoryCsv(
      csv('1,first,b,c,,10,0,10,$5,nov,,x,N/A', '1,second,b,c,,10,0,10,$5,nov,,x,N/A'),
      opts,
    );
    expect(r.bags.map((b) => b.roaster)).toEqual(['first']);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatchObject({ seq: 1, field: 'id' });
  });
  it('missing headers: zero bags and ONE warning naming them', () => {
    const r = importInventoryCsv('id,roaster,description\n1,a,b\n2,c,d\n', opts);
    expect(r.bags).toEqual([]);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0].message).toContain('amount');
    expect(r.warnings[0].message).toContain('pur. month');
  });
});

describe('TSV paste', () => {
  it('gives the same bags as the CSV equivalent', () => {
    const lines = [
      '1,Sey,"eth, x",direct,11/20,100,40,60,$12.50,nov,note,$0.125,14',
      '2,Onyx,geisha,direct,11/25,200,0,200,$30.00,nov,,$0.15,9',
    ];
    const tsv = [
      'junk\t\t\t',
      HEADER.replaceAll(',', '\t'),
      '1\tSey\teth, x\tdirect\t11/20\t100\t40\t60\t$12.50\tnov\tnote\t$0.125\t14',
      '2\tOnyx\tgeisha\tdirect\t11/25\t200\t0\t200\t$30.00\tnov\t\t$0.15\t9',
    ].join('\n');
    const a = importInventoryCsv(csv(...lines), opts);
    const b = importInventoryCsv(tsv, opts);
    expect(b.bags).toHaveLength(2);
    expect(b.bags).toEqual(a.bags);
  });
});

describe('spreadsheet re-formatted dates', () => {
  const row = (roast: string): string => `1,R,Name,D,${roast},50,26,24,$27.00,aug,,0.54,`;
  const roastOf = (roast: string, o = opts) => {
    const r = importInventoryCsv(csv(row(roast)), o);
    return { date: r.bags[0]?.roastDate ?? null, warnings: r.warnings };
  };
  const cases: Array<[string, string]> = [
    ['7/7', '2026-07-07'],
    ['7/15/26', '2026-07-15'],
    ['7/15/2026', '2026-07-15'],
    ['2026-07-15', '2026-07-15'],
    ['15-Jul', '2026-07-15'],
    ['25-Nov', '2026-11-25'],
    ['7-Jul', '2026-07-07'],
    ['Jul-7', '2026-07-07'],
    ['15 Jul', '2026-07-15'],
    ['Jul 7', '2026-07-07'],
    ['JUL 7', '2026-07-07'],
    ['7-Sept', '2026-09-07'],
    ['15-Jul-26', '2026-07-15'],
    ['15-Jul-2026', '2026-07-15'],
    ['"Jul 15, 2026"', '2026-07-15'],
    ['  15-Jul  ', '2026-07-15'],
  ];
  for (const [input, expected] of cases) {
    it(`parses "${input}"`, () => {
      const r = roastOf(input);
      expect(r.date).toBe(expected);
      expect(r.warnings.filter((w) => w.field === 'roast')).toEqual([]);
    });
  }

  it('still warns on invalid dates in new formats', () => {
    const r = roastOf('31-Feb');
    expect(r.date).toBeNull();
    expect(r.warnings.some((w) => w.field === 'roast')).toBe(true);
    expect(roastOf('"Feb 30, 2026"').date).toBeNull();
  });

  const numbers = (days: string): string =>
    [
      'Coffee log,,,,,,,,,,,,',
      ',,,,,,,3.0,$1.00,,,,12/4/26',
      HEADER,
      `8,Datura,gv oma 26 washed,re ca phe,15-Jul,50,26,24,$27.00 ,aug,,$0.54 ,${days}`,
    ].join('\n') + '\n';

  it('imports a Numbers-style sheet with zero warnings', () => {
    const r = importInventoryCsv(numbers('142'), opts);
    expect(r.sheetDate).toBe('2026-12-04');
    expect(r.bags[0].roastDate).toBe('2026-07-15');
    expect(r.warnings).toEqual([]);
  });

  it('runs the days-of-roast cross-check on Numbers-style sheets', () => {
    const r = importInventoryCsv(numbers('100'), opts);
    expect(r.warnings.map((w) => w.field)).toEqual(['days of roast']);
  });

  it('detects other date formats for the sheet date', () => {
    const text = csvDated('1,R,N,D,15-Jul,50,26,24,$27.00,aug,,0.54,').replace(
      '12/4/2026',
      '4-Dec-2026',
    );
    expect(importInventoryCsv(text, opts).sheetDate).toBe('2026-12-04');
  });
});

describe('date parsing hardening', () => {
  const one = (roast: string, o = opts) =>
    importInventoryCsv(csv(`1,R,N,D,${roast},50,26,24,$27.00,aug,,0.54,`), o);
  it('rejects non-month words that share a 3-letter prefix', () => {
    for (const w of ['Decaf 12', 'Market 5', 'Janitor 3', '7-Marble']) {
      const r = one(w);
      expect(r.bags[0].roastDate ?? null).toBeNull();
      expect(r.warnings.some((x) => x.field === 'roast')).toBe(true);
    }
  });
  it('accepts full month names and trailing dot', () => {
    expect(one('7 July').bags[0].roastDate).toBe('2026-07-07');
    expect(one('Sept. 7').bags[0].roastDate).toBe('2026-09-07');
  });
  it('warns on explicit years after asOf', () => {
    const o = { asOf: '2026-12-09' };
    for (const w of ['7/15/99', '12/31/27']) {
      const r = one(w, o);
      expect(r.bags[0].roastDate ?? null).toBeNull();
      expect(r.warnings.some((x) => x.field === 'roast')).toBe(true);
    }
    expect(one('12/9/26', o).bags[0].roastDate).toBe('2026-12-09');
  });
  it('sheet date prefers numeric, last cell, ignoring distractors', () => {
    const text =
      ['x,,', 'Batch,Mar 5 2025,Decaf 3 26,12/4/26', 'a,b,3/1/2026,12/4/26', HEADER].join('\n') +
      '\n';
    expect(importInventoryCsv(text, opts).sheetDate).toBe('2026-12-04');
    const text2 = ['Batch,Mar 5 2025,Decaf 3 26', HEADER].join('\n') + '\n';
    expect(importInventoryCsv(text2, opts).sheetDate).toBe('2025-03-05');
  });
});
