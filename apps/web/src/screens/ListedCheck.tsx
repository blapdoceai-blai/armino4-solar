/**
 * "Is it already listed?" (migration 86): asked before a panel, inverter or battery datasheet is uploaded, by
 * suppliers and the ARMINO4 team. Yes = the matching products, no upload needed. No = the upload opens.
 */
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkListed } from '../cloud/suppliers';
import { LISTED_STATE_TEXT, listedAnswer, listedNext, listedQueryTokens, listedState, type ListedProduct } from '../listed-check';
import { peso } from '../format';

const TYPE_NAME = {
  panel: 'Panel',
  inverter: 'Inverter',
  battery: 'Battery',
} as const;
const STATE_PILL = {
  shown: 'pass',
  needs_datasheet: 'warn',
  needs_price: 'warn',
  pending: 'warn',
} as const;

export function ListedCheck({
  db,
  team,
  uploadOpen,
  onUpload,
  onAddPrice,
}: {
  db: SupabaseClient;
  team: boolean;
  /** The upload below is already open (the question was answered no, or the user chose to upload). */
  uploadOpen: boolean;
  onUpload: () => void;
  /** Supplier: open the price list at this product. */
  onAddPrice?: (name: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<ListedProduct[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ready = listedQueryTokens(query).length > 0;

  const ask = async () => {
    if (!ready) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await checkListed(db, query);
      setRows(r);
      if (!r.length) onUpload();
    } catch (e) {
      setErr((e as Error).message);
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  const answer = rows ? listedAnswer(rows) : null;

  return (
    <div className="listed-check">
      <label htmlFor="listed-q">
        <strong>Step 1. Is it already listed?</strong> Type the brand and model before you upload.
      </label>
      <form
        className="listed-ask"
        onSubmit={(e) => {
          e.preventDefault();
          void ask();
        }}
      >
        <input
          id="listed-q"
          value={query}
          maxLength={80}
          placeholder="e.g. Deye 12K SG06 or Jinko 590"
          enterKeyHint="search"
          onChange={(e) => {
            setQuery(e.target.value);
            setRows(null);
          }}
        />
        <button className="primary" type="submit" disabled={busy || !ready}>
          {busy ? 'Checking…' : 'Check'}
        </button>
      </form>
      {err && <div className="banner fail small">{err}</div>}
      {answer && <div className={`banner ${answer.listed ? 'warn' : 'pass'} small`}>{answer.text}</div>}
      {rows && rows.length > 0 && (
        <ul className="listed-list">
          {rows.map((r) => {
            const s = listedState(r);
            return (
              <li key={r.id}>
                <div className="listed-name">{r.name}</div>
                <div className="listed-facts small">
                  <span className="pill">{TYPE_NAME[r.type]}</span>
                  <span className={`pill ${STATE_PILL[s]}`}>{LISTED_STATE_TEXT[s]}</span>
                  <span className={`pill ${r.hasDatasheet ? 'pass' : 'warn'}`}>{r.hasDatasheet ? 'Datasheet: yes' : 'Datasheet: none'}</span>
                  <span className={`pill ${r.priced ? 'pass' : 'warn'}`}>
                    {team
                      ? r.pricePhp != null
                        ? `Price: ${peso(r.pricePhp)}${r.priceSupplier ? ` · ${r.priceSupplier}` : ''}`
                        : 'Price: none yet'
                      : r.pricePhp != null
                        ? `Your price: ${peso(r.pricePhp)}`
                        : r.priced
                          ? 'Priced by other suppliers'
                          : 'Price: none yet'}
                  </span>
                </div>
                <p className="listed-next small">{listedNext(r, team)}</p>
                {s === 'needs_datasheet' && !uploadOpen && (
                  <button className="primary small" onClick={onUpload}>
                    Upload its datasheet
                  </button>
                )}
                {!team && onAddPrice && s !== 'needs_datasheet' && s !== 'pending' && (
                  <button className="ghost small" onClick={() => onAddPrice(r.name)}>
                    {r.pricePhp != null ? 'Open it in my price list' : 'Add my price to it'}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {rows && rows.length > 0 && !uploadOpen && (
        <p className="small muted">
          None of these is yours?{' '}
          <button className="link" onClick={onUpload}>
            Upload its datasheet anyway
          </button>
        </p>
      )}
    </div>
  );
}
