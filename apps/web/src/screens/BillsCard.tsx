import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { addBill, averageKwh, BILL_ACCEPT, confirmAll, deleteBill, latestRate, listBills, readBill, updateBill, type Bill } from '../cloud/bills';
import { num } from '../format';
import type { ProjectState } from '../state';

interface Props {
  db: SupabaseClient;
  companyId: string;
  clientId: string;
  canEdit: boolean;
  p: ProjectState;
  set: (fn: (p: ProjectState) => ProjectState) => void;
}

const monthName = (period: string) =>
  new Date(period + 'T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const parseNum = (s: string) => {
  const v = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(v) && v >= 0 ? v : null;
};

function Cell({ value, onSave, disabled, label }: { value: number | null; onSave: (v: number | null) => void; disabled: boolean; label: string }) {
  const [text, setText] = useState(value == null ? '' : String(value));
  useEffect(() => setText(value == null ? '' : String(value)), [value]);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      value={text}
      disabled={disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = text.trim() === '' ? null : parseNum(text);
        if (v !== value) onSave(v);
      }}
    />
  );
}

export function BillsCard({ db, companyId, clientId, canEdit, p, set }: Props) {
  const [bills, setBills] = useState<Bill[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [m, setM] = useState({ month: '', kwh: '', php: '' });

  const reload = useCallback(() => {
    listBills(db, clientId).then(setBills).catch((e: Error) => setErr(e.message));
  }, [db, clientId]);
  useEffect(reload, [reload]);

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const read = () =>
    run('Reading the bill…', async () => {
      setNotes([]);
      const r = await readBill(db, companyId, clientId, files);
      if (r.manual) setNotes([`${r.manual} Enter the month below by hand.`]);
      else setNotes([`Read ${r.saved} month(s) from the bill. Check each one and click Confirm.`, ...r.warnings]);
      setFiles([]);
    });

  const avg = averageKwh(bills, p.assumptions.ratePhpPerKwh);
  const rate = latestRate(bills);
  const unconfirmed = bills.filter((b) => !b.confirmed).length;
  const ro = !canEdit || !!busy;

  return (
    <section className="card">
      <div className="row-between">
        <h2>Meralco bills</h2>
        {unconfirmed > 0 && canEdit && (
          <button className="ghost small" disabled={ro} onClick={() => run('Confirming…', () => confirmAll(db, clientId))}>
            Confirm all {unconfirmed}
          </button>
        )}
      </div>
      {canEdit && (
        <div className="row bill-upload">
          <input type="file" accept={BILL_ACCEPT} multiple aria-label="Bill photos" onChange={(e) => setFiles([...(e.target.files ?? [])].slice(0, 4))} />
          <button className="primary small" disabled={ro || !files.length} onClick={read}>
            Read bill
          </button>
          <small className="muted">Up to 4 photos of one bill, or a PDF. The reader also picks up the 12-month history chart.</small>
        </div>
      )}
      {busy && <p className="muted small">{busy}</p>}
      {err && <div className="banner fail">{err}</div>}
      {notes.length > 0 && (
        <ul className="note warn bill-notes">
          {notes.filter((n) => unconfirmed > 0 || !n.includes('click Confirm')).map((n, i) => (
            <li key={i}>{n}</li>
          ))}
        </ul>
      )}

      {bills.length > 0 ? (
        <div className="table-wrap">
          <table className="quotes bills">
            <thead>
              <tr>
                <th>Month</th>
                <th className="num">kWh</th>
                <th className="num">Amount ₱</th>
                <th className="num">₱/kWh</th>
                <th>Source</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {bills.map((b) => (
                <tr key={b.id} className={b.confirmed ? '' : 'unconfirmed'}>
                  <td>{monthName(b.period)}</td>
                  <td className="num">
                    <Cell label={`kWh ${b.period}`} value={b.kwh} disabled={ro} onSave={(v) => run('Saving…', () => updateBill(db, b, { kwh: v }))} />
                  </td>
                  <td className="num">
                    <Cell label={`Amount ${b.period}`} value={b.amountPhp} disabled={ro} onSave={(v) => run('Saving…', () => updateBill(db, b, { amountPhp: v }))} />
                  </td>
                  <td className="num">{b.rate != null ? num(b.rate, 2) : ''}</td>
                  <td>
                    {b.parsedBy === 'manual' ? 'Typed in' : b.fromChart ? 'Bill chart (rounded)' : 'Bill photo'}
                    {!b.confirmed && <span className="tag">check</span>}
                  </td>
                  <td>
                    <div className="row">
                      {!b.confirmed && canEdit && (
                        <button className="ghost small" disabled={ro} onClick={() => run('Saving…', () => updateBill(db, b, { confirmed: true }))}>
                          Confirm
                        </button>
                      )}
                      {canEdit && (
                        <button className="ghost danger small" disabled={ro} onClick={() => run('Removing…', () => deleteBill(db, b.id))}>
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted small">No bills yet. Read a bill photo, or type the months in below.</p>
      )}

      {canEdit && (
        <div className="row bill-add">
          <input type="month" aria-label="Bill month" value={m.month} onChange={(e) => setM({ ...m, month: e.target.value })} />
          <input inputMode="decimal" placeholder="kWh" aria-label="New bill kWh" value={m.kwh} onChange={(e) => setM({ ...m, kwh: e.target.value })} />
          <input inputMode="decimal" placeholder="Amount ₱" aria-label="New bill amount" value={m.php} onChange={(e) => setM({ ...m, php: e.target.value })} />
          <button
            className="ghost small"
            disabled={ro}
            onClick={() =>
              run('Saving…', async () => {
                await addBill(db, clientId, m.month, m.kwh ? parseNum(m.kwh) : null, m.php ? parseNum(m.php) : null);
                setM({ month: '', kwh: '', php: '' });
              })
            }
          >
            Add month
          </button>
        </div>
      )}

      {avg && (
        <div className="row-between bill-summary">
          <span>
            Average of the last {avg.months} month(s): <strong>{num(avg.kwh, 1)} kWh</strong>
            {avg.unconfirmed > 0 && <span className="muted"> ({avg.unconfirmed} not confirmed yet)</span>}
          </span>
          <button
            className="ghost small"
            disabled={!canEdit || Math.abs(p.monthlyKwh - avg.kwh) < 0.05}
            onClick={() => set((s) => ({ ...s, monthlyKwh: avg.kwh }))}
          >
            {Math.abs(p.monthlyKwh - avg.kwh) < 0.05 ? 'Used for sizing' : 'Use for sizing'}
          </button>
        </div>
      )}
      {rate && (
        <div className="row-between bill-summary">
          <span>
            Rate on the {rate.month} bill: <strong>₱{num(rate.rate, 2)}/kWh</strong>
          </span>
          <button
            className="ghost small"
            disabled={!canEdit || (Math.abs(p.assumptions.ratePhpPerKwh - rate.rate) < 0.005 && p.assumptions.rateDate === rate.month)}
            onClick={() => set((s) => ({ ...s, assumptions: { ...s.assumptions, ratePhpPerKwh: rate.rate, rateDate: rate.month } }))}
          >
            {Math.abs(p.assumptions.ratePhpPerKwh - rate.rate) < 0.005 && p.assumptions.rateDate === rate.month ? 'Used as Meralco rate' : 'Use as Meralco rate'}
          </button>
        </div>
      )}
    </section>
  );
}
