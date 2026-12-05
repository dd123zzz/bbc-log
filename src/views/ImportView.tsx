import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, LargeTitle, Sheet } from '../components/index.ts';
import { useRepo } from '../data/RepoProvider.tsx';
import { useUid } from '../hooks/useBags.ts';
import { useToday } from '../hooks/useToday.ts';
import { formatCents, formatGrams } from '../lib/format/index.ts';
import { importInventoryCsv, type ImportResult } from '../lib/import/index.ts';
import { currentG } from '../lib/inventory/index.ts';
import { bagsPath } from '../lib/writes/paths.ts';
import { importBatches, planImport } from '../lib/writes/importBatches.ts';
import './views.css';

export default function ImportView() {
  const repo = useRepo();
  const uid = useUid();
  const today = useToday();
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [replace, setReplace] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [inventory, setInventory] = useState<{
    result: ImportResult;
    ids: string[] | null;
    error?: string;
  } | null>(null);

  const result = useMemo<ImportResult | null>(
    () => (text.trim() === '' ? null : importInventoryCsv(text, { asOf: today })),
    [text, today],
  );

  useEffect(() => {
    if (!result) return;
    let live = true;
    repo
      .getCollection(bagsPath(uid))
      .then((docs) => live && setInventory({ result, ids: Object.keys(docs) }))
      .catch((cause: unknown) => {
        if (live)
          setInventory({
            result,
            ids: null,
            error: cause instanceof Error ? cause.message : 'Could not check existing bags.',
          });
      });
    return () => {
      live = false;
    };
  }, [repo, uid, result]);

  const currentInventory = inventory?.result === result ? inventory : null;
  const plan =
    result && currentInventory?.ids ? planImport(result.bags, currentInventory.ids) : null;
  const overlap = plan?.skipped.length ?? 0;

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
    try {
      setText(await file.text());
      setStatus(null);
    } catch {
      setStatus(null);
      setFileError('Could not read that file. Try again or paste the data instead.');
    }
  };

  const commit = async () => {
    if (!result || !plan || busy) return;
    setConfirming(false);
    setBusy(true);
    let done = 0;
    let total = 0;
    try {
      // Re-read at commit time: usage may have been logged since the preview.
      const existing = Object.keys(await repo.getCollection(bagsPath(uid)));
      const { toWrite, skipped } = planImport(result.bags, existing, { replace });
      const batches = importBatches(uid, toWrite);
      total = batches.length;
      for (let i = 0; i < batches.length; i++) {
        setStatus(`Importing batch ${i + 1} of ${batches.length}…`);
        await repo.commit(batches[i]);
        done++;
      }
      setStatus(
        `Imported ${toWrite.length} bags` +
          (skipped.length > 0 ? `, skipped ${skipped.length} already in the app.` : '.'),
      );
      setText('');
    } catch (err) {
      setStatus(
        `Import failed: ${err instanceof Error ? err.message : 'unknown error'}` +
          (total > 0 ? ` (${done} of ${total} batches committed)` : ''),
      );
    } finally {
      setBusy(false);
    }
  };

  const newCount = plan?.toWrite.length ?? 0;
  const toImport = replace ? newCount + overlap : newCount;
  const onImportClick = () => {
    if (replace && overlap > 0) setConfirming(true);
    else void commit();
  };

  return (
    <>
      <Link to="/settings" className="back-link">
        ‹ Settings
      </Link>
      <LargeTitle title="Import" />
      <Card className="form-card">
        <p className="hint">
          Paste your inventory from Google Sheets (tab-separated) or choose a CSV file. Bags already
          in the app are skipped unless you choose to replace them.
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
            setFileError(null);
          }}
        />
        {fileError && (
          <p role="alert" className="form-error">
            {fileError}
          </p>
        )}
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
          {plan ? (
            <p className="hint">{`${newCount} new, ${overlap} already in the app (skipped)`}</p>
          ) : currentInventory?.error ? (
            <p role="alert" className="form-error">
              {currentInventory.error}
            </p>
          ) : (
            <p role="status" className="hint">
              Checking existing bags…
            </p>
          )}
          {overlap > 0 && (
            <label className="check">
              <input
                type="checkbox"
                checked={replace}
                onChange={(e) => setReplace(e.target.checked)}
              />
              <span>
                Replace existing bags (erases brews, corrections and frozen portions logged in the
                app for those bags)
              </span>
            </label>
          )}
          <Button disabled={busy || toImport === 0} onClick={onImportClick}>
            Import {toImport} bags
          </Button>
        </Card>
      )}
      {confirming && (
        <Sheet open onClose={() => setConfirming(false)} title="Replace existing bags?">
          <p>
            This overwrites {overlap} bags and erases the brews, corrections and frozen portions
            logged in the app for them. This can&apos;t be undone.
          </p>
          <Button className="btn--danger" onClick={() => void commit()}>
            Replace {overlap} bags
          </Button>
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            Cancel
          </Button>
        </Sheet>
      )}
      {status && (
        <p role="status" className="banner banner--info">
          {status}
        </p>
      )}
    </>
  );
}
