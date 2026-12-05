import { useMemo, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, LargeTitle } from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useUid } from '../hooks/useBags.ts';
import { useToday } from '../hooks/useToday.ts';
import { formatCents, formatGrams } from '../lib/format/index.ts';
import { importInventoryCsv, type ImportResult } from '../lib/import/index.ts';
import { currentG } from '../lib/inventory/index.ts';
import { importBatches } from '../lib/writes/importBatches.ts';
import './views.css';

export default function ImportView() {
  const repo = useRepo();
  const uid = useUid();
  const today = useToday();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const result = useMemo<ImportResult | null>(
    () => (text.trim() === '' ? null : importInventoryCsv(text, { asOf: today })),
    [text, today],
  );

  const totals = useMemo(() => {
    if (!result) return null;
    let grams = 0;
    let current = 0;
    let cents = 0;
    for (const b of result.bags) {
      grams += b.grams;
      current += currentG(b);
      cents += b.costCents;
    }
    return { grams, current, cents };
  }, [result]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setText(await file.text());
    setStatus(null);
  };

  const commit = async () => {
    if (!result || result.bags.length === 0) return;
    const batches = importBatches(uid, result.bags);
    setBusy(true);
    try {
      for (let i = 0; i < batches.length; i++) {
        setStatus(`Importing batch ${i + 1} of ${batches.length}…`);
        await repo.commit(batches[i]);
      }
      setStatus(`Imported ${result.bags.length} bags.`);
      setText('');
    } catch (err) {
      setStatus(`Import failed: ${err instanceof Error ? err.message : 'unknown error'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Link to="/settings" className="back-link">
        ‹ Settings
      </Link>
      <LargeTitle title="Import" />
      <Card className="form-card">
        <p className="hint">
          Paste your inventory from Google Sheets (tab-separated) or choose a CSV file. Re-importing
          replaces bags that have the same id.
        </p>
        <label className="field__label" htmlFor="import-file">
          CSV file
        </label>
        <input
          id="import-file"
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          onChange={onFile}
        />
        <label className="field__label" htmlFor="import-text">
          Pasted data
        </label>
        <textarea
          id="import-text"
          className="field__input import-text"
          rows={6}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setStatus(null);
          }}
        />
      </Card>

      {result && totals && (
        <Card className="form-card">
          <h2 className="section-title">Preview</h2>
          <dl className="stats">
            <div>
              <dt>Bags</dt>
              <dd>{result.bags.length}</dd>
            </div>
            <div>
              <dt>Total bought</dt>
              <dd>{formatGrams(totals.grams)}</dd>
            </div>
            <div>
              <dt>Current</dt>
              <dd>{formatGrams(totals.current)}</dd>
            </div>
            <div>
              <dt>Spend</dt>
              <dd>{formatCents(totals.cents)}</dd>
            </div>
          </dl>
          {result.warnings.length > 0 && (
            <div>
              <h3 className="section-title">Warnings ({result.warnings.length})</h3>
              <ul className="warnings" aria-label="Import warnings">
                {result.warnings.map((w, i) => (
                  <li key={i}>
                    {w.seq !== null ? `Row ${w.seq} · ` : ''}
                    {w.field}: {w.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Button disabled={busy || result.bags.length === 0} onClick={commit}>
            Import {result.bags.length} bags
          </Button>
        </Card>
      )}
      {status && (
        <p role="status" className="banner banner--info">
          {status}
        </p>
      )}
    </>
  );
}
