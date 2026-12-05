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

const HEADER =
  'id,roaster,description,distributor,roast,amount,consumed,current,cost,pur. month,comment,$/g,days of roast';
const csv = (...lines: string[]): string =>
  ['junk,,,,', ',,,,,,,3.0,$1.00', HEADER, ...lines].join('\n') + '\n';
const opts = { asOf: '2026-12-04' };

describe('importInventoryCsv', () => {
  it('detects header below junk and maps fields', () => {
    const r = importInventoryCsv(
      csv('1,Sey,"eth, x",direct,11/20,100,40,60,"$12.50",nov,"a, b",$0.125,14'),
      opts,
    );
    expect(r.warnings).toEqual([]);
    expect(r.bags).toHaveLength(1);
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
  it('infers years incl. Dec->Jan rollover', () => {
    const r = importInventoryCsv(
      csv(
        '1,a,b,c,12/28,10,0,10,$5,dec,,$0.5,N/A',
        '2,a,b,c,1/2,10,0,10,$5,Jan,,$0.5,N/A',
        '3,a,b,c,12/30,10,0,10,$5,january,,$0.5,N/A',
        '4,a,b,c,,10,0,10,$0,sept,,$0.0,N/A',
      ),
      { asOf: '2027-01-10' },
    );
    expect(r.bags[0].purchased).toBe('2026-12');
    expect(r.bags[0].roastDate).toBe('2026-12-28');
    expect(r.bags[1].purchased).toBe('2027-01');
    expect(r.bags[1].roastDate).toBe('2027-01-02');
    expect(r.bags[2].roastDate).toBe('2026-12-30');
    expect(r.bags[3].purchased).toBe('2026-09');
    expect(r.bags[3].roastDate).toBeNull();
    expect(r.bags[3].costCents).toBe(0);
    expect(r.sheet[0].daysOfRoast).toBeNull();
  });
  it('purchase month after asOf month goes to the prior year', () => {
    const r = importInventoryCsv(csv('1,a,b,c,12/28,10,0,10,$5,dec,,$0.5,N/A'), {
      asOf: '2026-03-01',
    });
    expect(r.bags[0].purchased).toBe('2025-12');
    expect(r.bags[0].roastDate).toBe('2025-12-28');
  });
  it('warns on mismatches and custom idFor', () => {
    const r = importInventoryCsv(csv('7,a,b,c,11/20,100,40,50,$5,nov,,$0.05,99'), {
      ...opts,
      idFor: (s) => `x${s}`,
    });
    expect(r.bags[0].id).toBe('x7');
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings.every((w) => w.includes('7'))).toBe(true);
  });
  it('skips blank-id rows and bad rows without throwing', () => {
    const r = importInventoryCsv(
      csv(',,,,,,,,,,,,', '2,a,b,c,,abc,0,0,$5,nov,,x,N/A', '3,a,b,c,,10,,10,$5,nov,,$0.5,N/A'),
      opts,
    );
    expect(r.bags.map((b) => b.seq)).toEqual([3]);
    expect(r.bags[0].consumedG).toBe(0);
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toContain('2');
  });
});
