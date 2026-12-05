import type { Bag, DateKey, MonthKey } from '../../types.ts';
import { daysBetween } from '../dates/index.ts';
import { parseCsv } from './csv.ts';

export { parseCsv } from './csv.ts';

export interface SheetRow {
  seq: number;
  current: number;
  perGram: string;
  daysOfRoast: number | null;
}

export interface ImportOptions {
  asOf: DateKey;
  idFor?: (seq: number) => string;
}

export interface ImportResult {
  bags: Bag[];
  warnings: string[];
  sheet: SheetRow[];
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function monthNumber(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (t.length < 3) return null;
  const i = MONTHS.indexOf(t.slice(0, 3));
  return i >= 0 ? i + 1 : null;
}

const pad = (n: number): string => String(n).padStart(2, '0');

function parseNum(s: string): number | null {
  const t = s.trim().replace(/[$,]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function importInventoryCsv(text: string, opts: ImportOptions): ImportResult {
  const rows = parseCsv(text);
  const bags: Bag[] = [];
  const warnings: string[] = [];
  const sheet: SheetRow[] = [];
  const headerIdx = rows.findIndex((r) => (r[0] ?? '').trim().toLowerCase() === 'id');
  if (headerIdx < 0) {
    warnings.push('Header row (first cell "id") not found');
    return { bags, warnings, sheet };
  }
  const col: Record<string, number> = {};
  rows[headerIdx].forEach((h, i) => {
    const k = h.trim().toLowerCase();
    if (!(k in col)) col[k] = i;
  });
  const get = (r: string[], name: string): string => {
    const i = col[name];
    return i === undefined ? '' : (r[i] ?? '').trim();
  };
  const asOfYear = Number(opts.asOf.slice(0, 4));
  const asOfMonth = Number(opts.asOf.slice(5, 7));

  for (const r of rows.slice(headerIdx + 1)) {
    const idCell = get(r, 'id');
    if (idCell === '') continue;
    const seq = Number(idCell);
    if (!Number.isInteger(seq)) {
      warnings.push(`Row with id "${idCell}": invalid id, skipped`);
      continue;
    }
    const amount = parseNum(get(r, 'amount'));
    const consumedCell = get(r, 'consumed');
    const consumed = consumedCell === '' ? 0 : parseNum(consumedCell);
    const current = parseNum(get(r, 'current'));
    const costNum = parseNum(get(r, 'cost'));
    const purMonth = monthNumber(get(r, 'pur. month'));
    if (amount === null || consumed === null || costNum === null || purMonth === null) {
      warnings.push(`Row ${seq}: unparseable amount, consumed, cost, or purchase month; skipped`);
      continue;
    }
    const purYear = purMonth <= asOfMonth ? asOfYear : asOfYear - 1;
    const purchased: MonthKey = `${purYear}-${pad(purMonth)}`;

    let roastDate: DateKey | null = null;
    const roastCell = get(r, 'roast');
    if (roastCell !== '') {
      const m = /^(\d{1,2})\/(\d{1,2})$/.exec(roastCell);
      const rm = m ? Number(m[1]) : 0;
      const rd = m ? Number(m[2]) : 0;
      if (!m || rm < 1 || rm > 12 || rd < 1 || rd > 31) {
        warnings.push(`Row ${seq}: unparseable roast date "${roastCell}"; skipped`);
        continue;
      }
      const ry = rm <= purMonth ? purYear : purYear - 1;
      roastDate = `${ry}-${pad(rm)}-${pad(rd)}`;
    }

    const roundedCurrent = Math.round((amount - consumed) * 10) / 10;
    if (current !== null && Math.round(current * 10) / 10 !== roundedCurrent) {
      warnings.push(
        `Row ${seq}: amount - consumed (${roundedCurrent}) differs from sheet current (${current})`,
      );
    }

    const daysCell = get(r, 'days of roast');
    const daysNum = /^-?\d+(\.\d+)?$/.test(daysCell) ? Number(daysCell) : null;
    if (daysNum !== null && roastDate !== null) {
      const mine = daysBetween(roastDate, opts.asOf);
      if (mine !== daysNum) {
        warnings.push(
          `Row ${seq}: sheet days of roast (${daysNum}) differs from computed (${mine})`,
        );
      }
    }

    bags.push({
      id: opts.idFor?.(seq) ?? `import-${seq}`,
      seq,
      roaster: get(r, 'roaster'),
      name: get(r, 'description'),
      distributor: get(r, 'distributor'),
      roastDate,
      purchased,
      grams: amount,
      costCents: Math.round(costNum * 100),
      consumedG: consumed,
      portions: {},
      note: get(r, 'comment'),
      archived: false,
    });
    sheet.push({
      seq,
      current: current ?? roundedCurrent,
      perGram: get(r, '$/g'),
      daysOfRoast: daysNum,
    });
  }
  return { bags, warnings, sheet };
}
