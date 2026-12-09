import type { Bag, DateKey, ImportWarning, MonthKey } from '../../types.ts';
import { daysBetween } from '../dates/index.ts';
import { parseDelimited } from './csv.ts';

export { parseCsv, parseDelimited } from './csv.ts';

export interface SheetRow {
  seq: number;
  /** The sheet's own current cell; null when blank. */
  current: number | null;
  perGram: string;
  daysOfRoast: number | null;
}

export interface ImportOptions {
  asOf: DateKey;
  /** Used only for the days-of-roast cross-check; auto-detected above the header if omitted. */
  sheetDate?: DateKey;
  idFor?: (seq: number) => string;
}

export interface ImportResult {
  bags: Bag[];
  warnings: ImportWarning[];
  sheet: SheetRow[];
  sheetDate: DateKey | null;
}

const REQUIRED = [
  'id',
  'roaster',
  'description',
  'distributor',
  'roast',
  'amount',
  'consumed',
  'current',
  'cost',
  'pur. month',
];

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function monthNumber(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (t.length < 3) return null;
  const i = MONTHS.indexOf(t.slice(0, 3));
  return i >= 0 ? i + 1 : null;
}

const MONTH_NAME =
  /^(jan|january|feb|february|mar|march|apr|april|may|jun|june|jul|july|aug|august|sep|sept|september|oct|october|nov|november|dec|december)\.?$/i;

/** Strict: only real month names/abbreviations (for date cells, not the loose `pur. month` column). */
function strictMonth(text: string): number | null {
  return MONTH_NAME.test(text) ? monthNumber(text) : null;
}

const pad = (n: number): string => String(n).padStart(2, '0');
const dateKey = (y: number, m: number, d: number): string =>
  `${String(y).padStart(4, '0')}-${pad(m)}-${pad(d)}`;

function validDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function parseNum(s: string): number | null {
  const t = s.trim().replace(/[$,]/g, '');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

type RoastSpec = { y: number | null; m: number; d: number };

function expandYear(text: string): number {
  const y = Number(text);
  return text.length <= 2 ? 2000 + y : y;
}

function parseRoast(raw: string): RoastSpec | null {
  const cell = raw.trim();
  let m = /^(\d{1,2})\/(\d{1,2})$/.exec(cell);
  if (m) return { y: null, m: Number(m[1]), d: Number(m[2]) };
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/.exec(cell);
  if (m) return { y: expandYear(m[3]), m: Number(m[1]), d: Number(m[2]) };
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(cell);
  if (m) return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  // D-MMM, D MMM, D-MMM-YY(YY), D MMM YYYY
  m = /^(\d{1,2})[-\s]+([A-Za-z]{3,})\.?(?:[-\s,]+(\d{2}|\d{4}))?$/.exec(cell);
  if (m) {
    const mo = strictMonth(m[2]);
    if (mo !== null) return { y: m[3] ? expandYear(m[3]) : null, m: mo, d: Number(m[1]) };
  }
  // MMM-D, MMM D, MMM D, YYYY, MMM-D-YY
  m = /^([A-Za-z]{3,})\.?[-\s]+(\d{1,2})(?:[-\s,]+(\d{2}|\d{4}))?$/.exec(cell);
  if (m) {
    const mo = strictMonth(m[1]);
    if (mo !== null) return { y: m[3] ? expandYear(m[3]) : null, m: mo, d: Number(m[2]) };
  }
  return null;
}

interface Parsed {
  seq: number;
  roaster: string;
  name: string;
  distributor: string;
  roast: string;
  amount: number;
  consumed: number;
  current: number | null;
  costCents: number;
  month: number;
  note: string;
  perGram: string;
  daysNum: number | null;
}

export function importInventoryCsv(text: string, opts: ImportOptions): ImportResult {
  const rows = parseDelimited(text);
  const bags: Bag[] = [];
  const warnings: ImportWarning[] = [];
  const sheet: SheetRow[] = [];
  const warn = (seq: number | null, field: string, message: string): void => {
    warnings.push({ seq, field, message });
  };
  const empty = (sd: DateKey | null): ImportResult => ({
    bags: [],
    warnings,
    sheet: [],
    sheetDate: sd,
  });

  const headerIdx = rows.findIndex((r) => (r[0] ?? '').trim().toLowerCase() === 'id');
  if (headerIdx < 0) {
    warn(null, 'header', 'Header row (first cell "id") not found');
    return empty(null);
  }

  let sheetDate: DateKey | null = opts.sheetDate ?? null;
  if (sheetDate === null) {
    // Prefer numeric forms over written-month forms; among equals, the last cell wins.
    let numeric: DateKey | null = null;
    let written: DateKey | null = null;
    for (const r of rows.slice(0, headerIdx)) {
      for (const cell of r) {
        const spec = parseRoast(cell);
        if (!spec || spec.y === null || !validDate(spec.y, spec.m, spec.d)) continue;
        const key = dateKey(spec.y, spec.m, spec.d);
        if (/^\s*(\d{1,2}\/|\d{4}-)/.test(cell)) numeric = key;
        else written = key;
      }
    }
    sheetDate = numeric ?? written;
  }

  const col: Record<string, number> = {};
  rows[headerIdx].forEach((h, i) => {
    const k = h.trim().toLowerCase();
    if (!(k in col)) col[k] = i;
  });
  const missing = REQUIRED.filter((h) => !(h in col));
  if (missing.length > 0) {
    warn(null, 'header', `Missing required columns: ${missing.join(', ')}`);
    return empty(sheetDate);
  }
  const get = (r: string[], name: string): string => {
    const i = col[name];
    return i === undefined ? '' : (r[i] ?? '').trim();
  };

  const parsed: Parsed[] = [];
  const seen = new Set<number>();
  for (const r of rows.slice(headerIdx + 1)) {
    const idCell = get(r, 'id');
    if (idCell === '') continue;
    const seq = Number(idCell);
    if (!Number.isInteger(seq)) {
      warn(null, 'id', `Invalid id "${idCell}"; row skipped`);
      continue;
    }
    if (seen.has(seq)) {
      warn(seq, 'id', `Duplicate id "${idCell}"; later row skipped`);
      continue;
    }
    const amountCell = get(r, 'amount');
    const consumedCell = get(r, 'consumed');
    const costCell = get(r, 'cost');
    const monthCell = get(r, 'pur. month');
    const amount = parseNum(amountCell);
    const consumed = consumedCell === '' ? 0 : parseNum(consumedCell);
    const cost = parseNum(costCell);
    const month = monthNumber(monthCell);
    const bad: [string, string][] = [];
    if (amount === null) bad.push(['amount', amountCell]);
    if (consumed === null) bad.push(['consumed', consumedCell]);
    if (cost === null) bad.push(['cost', costCell]);
    if (month === null) bad.push(['pur. month', monthCell]);
    if (bad.length > 0) {
      for (const [f, v] of bad) warn(seq, f, `Unparseable ${f} "${v}"; row skipped`);
      continue;
    }
    seen.add(seq);
    const currentCell = get(r, 'current');
    const current = currentCell === '' ? null : parseNum(currentCell);
    if (currentCell !== '' && current === null)
      warn(seq, 'current', `Unparseable current "${currentCell}"`);
    const daysCell = get(r, 'days of roast');
    parsed.push({
      seq,
      roaster: get(r, 'roaster'),
      name: get(r, 'description'),
      distributor: get(r, 'distributor'),
      roast: get(r, 'roast'),
      amount: amount as number,
      consumed: consumed as number,
      current,
      costCents: Math.round((cost as number) * 100),
      month: month as number,
      note: get(r, 'comment'),
      perGram: get(r, '$/g'),
      daysNum: /^-?\d+(\.\d+)?$/.test(daysCell) ? Number(daysCell) : null,
    });
  }

  // Purchase-year walk: rows are chronological by seq; walk backward from the last row.
  const asOfYear = Number(opts.asOf.slice(0, 4));
  const asOfMonth = Number(opts.asOf.slice(5, 7));
  const bySeq = [...parsed].sort((a, b) => a.seq - b.seq);
  const years = new Map<number, number>();
  for (let i = bySeq.length - 1; i >= 0; i--) {
    const row = bySeq[i];
    if (i === bySeq.length - 1) {
      years.set(row.seq, row.month <= asOfMonth ? asOfYear : asOfYear - 1);
    } else {
      const next = bySeq[i + 1];
      const ny = years.get(next.seq) as number;
      years.set(row.seq, row.month > next.month ? ny - 1 : ny);
    }
  }

  for (const p of parsed) {
    const purYear = years.get(p.seq) as number;
    const purchased: MonthKey = `${purYear}-${pad(p.month)}`;

    let roastDate: DateKey | null = null;
    if (p.roast !== '') {
      const spec = parseRoast(p.roast);
      if (
        !spec ||
        !validDate(spec.y ?? 2000, spec.m, spec.d) ||
        (spec.y !== null && !validDate(spec.y, spec.m, spec.d))
      ) {
        warn(p.seq, 'roast', `Invalid roast date "${p.roast}"; imported with no roast date`);
      } else if (spec.y !== null) {
        const key = dateKey(spec.y, spec.m, spec.d);
        if (key > opts.asOf) {
          warn(
            p.seq,
            'roast',
            `Roast date "${p.roast}" is after ${opts.asOf}; imported with no roast date`,
          );
        } else roastDate = key;
      } else {
        const target = dateKey(purYear, p.month, 15);
        let best: { key: string; dist: number } | null = null;
        for (const y of [purYear - 1, purYear, purYear + 1]) {
          if (!validDate(y, spec.m, spec.d)) continue;
          const key = dateKey(y, spec.m, spec.d);
          if (key > opts.asOf) continue;
          const dist = Math.abs(daysBetween(target, key));
          if (best === null || dist < best.dist) best = { key, dist };
        }
        if (best) roastDate = best.key;
        else
          warn(
            p.seq,
            'roast',
            `Roast date "${p.roast}" has no valid year on or before ${opts.asOf}; imported with no roast date`,
          );
      }
    }

    const roundedCurrent = Math.round((p.amount - p.consumed) * 10) / 10;
    if (p.current !== null && Math.round(p.current * 10) / 10 !== roundedCurrent) {
      warn(
        p.seq,
        'current',
        `amount - consumed (${roundedCurrent}) differs from sheet current "${p.current}"`,
      );
    }

    if (sheetDate !== null && p.daysNum !== null && roastDate !== null) {
      const mine = daysBetween(roastDate, sheetDate);
      if (mine !== p.daysNum) {
        warn(
          p.seq,
          'days of roast',
          `sheet days of roast "${p.daysNum}" differs from computed ${mine}`,
        );
      }
    }

    bags.push({
      id: opts.idFor?.(p.seq) ?? `import-${p.seq}`,
      seq: p.seq,
      roaster: p.roaster,
      name: p.name,
      distributor: p.distributor,
      roastDate,
      purchased,
      grams: p.amount,
      costCents: p.costCents,
      consumedG: p.consumed,
      portions: {},
      note: p.note,
      archived: false,
    });
    sheet.push({ seq: p.seq, current: p.current, perGram: p.perGram, daysOfRoast: p.daysNum });
  }
  return { bags, warnings, sheet, sheetDate };
}
