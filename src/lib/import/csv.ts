export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let touched = false;
  let fieldStarted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '' && !fieldStarted) {
      inQuotes = true;
      fieldStarted = true;
      touched = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
      fieldStarted = false;
      touched = true;
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
      fieldStarted = false;
      touched = false;
    } else {
      field += ch;
      fieldStarted = true;
      touched = true;
    }
  }
  if (touched || field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

/** Parses pasted sheet text: TSV (Google Sheets copy) or CSV, auto-detected. TSV is a plain tab split with no quoting. */
export function parseDelimited(text: string): string[][] {
  const lines = text.split(/\r\n|\r|\n/);
  const header = lines.find((l) => /^id[\t,]/i.test(l.trim()));
  let tsv: boolean;
  if (header !== undefined) tsv = /^id\t/i.test(header.trim());
  else {
    const first = lines.filter((l) => l.trim() !== '').slice(0, 5);
    const count = (c: string): number => first.reduce((n, l) => n + l.split(c).length - 1, 0);
    tsv = count('\t') > count(',');
  }
  if (!tsv) return parseCsv(text);
  return lines.filter((l) => l !== '').map((l) => l.split('\t'));
}
