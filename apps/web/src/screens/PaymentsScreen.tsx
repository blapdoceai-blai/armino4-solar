import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { peso } from '../format';
import { confirmManualPayment, listManualPayments, methodName, planName, rejectManualPayment, type ManualPaymentRow } from '../cloud/billing';
import { paymentReference } from '../plan-payments';
import { More } from '../More';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' });

/** What the company has now, so the team sees the effect of a confirmation. */
function currentPlan(r: ManualPaymentRow): string {
  const plan = r.plan && r.plan !== 'trial' && (!r.planUntil || new Date(r.planUntil) > new Date())
    ? `${planName(r.plan)}${r.planUntil ? ` until ${day(r.planUntil)}` : ''}`
    : 'No paid plan';
  return `${plan} · ${r.credits ?? 0} prepaid quotes`;
}

/**
 * ARMINO4 team only (platform admins; the server refuses everyone else): GCash and bank payments that
 * installers reported with "I've paid". Confirm received turns the plan on / adds the quotes at once.
 */
export function PaymentsScreen({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<ManualPaymentRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [showDone, setShowDone] = useState(false);

  const refresh = useCallback(() => {
    listManualPayments(db)
      .then(setRows)
      .catch((e: Error) => setErr(e.message));
  }, [db]);
  useEffect(refresh, [refresh]);

  const act = async (id: string, f: () => Promise<void>) => {
    setErr(null);
    setBusy(id);
    try {
      await f();
      setRejecting(null);
      setNote('');
      refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const waiting = rows?.filter((r) => r.status === 'pending') ?? [];
  const done = rows?.filter((r) => r.status !== 'pending') ?? [];

  return (
    <div className="stack">
      {err && <div className="banner fail">{err}</div>}
      <section className="card">
        <h2>Payments to confirm</h2>
        <More>
          Installers who paid by GCash or bank transfer and pressed I've paid. Find the reference number in your GCash or bank history, check the amount, then
          press Confirm received. The plan or quotes turn on right away.
        </More>
        {!rows ? (
          <p className="muted">Loading…</p>
        ) : waiting.length === 0 ? (
          <p className="muted">Nothing waiting.</p>
        ) : (
          <div className="stack">
            {waiting.map((r) => (
              <div key={r.id} className="offer">
                <strong>
                  {r.companyName} · {r.productName} · {peso(r.amountPhp)}
                </strong>
                <small>
                  {methodName(r.method)} reference <strong>{r.payerRef}</strong>
                  {r.payerName ? ` from ${r.payerName}` : ''} · sent {when(r.createdAt)}
                </small>
                <small className="muted">
                  {r.ownerEmail ?? 'owner email unknown'} · code {paymentReference(r.companyId)} · now: {currentPlan(r)}
                </small>
                {rejecting === r.id ? (
                  <div className="row">
                    <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason shown to the installer" maxLength={200} />
                    <button className="small" disabled={busy === r.id} onClick={() => void act(r.id, () => rejectManualPayment(db, r.id, note))}>
                      Mark not received
                    </button>
                    <button className="ghost small" onClick={() => setRejecting(null)}>
                      Back
                    </button>
                  </div>
                ) : (
                  <div className="row">
                    <button className="primary small" disabled={busy === r.id} onClick={() => void act(r.id, () => confirmManualPayment(db, r.id))}>
                      {busy === r.id ? 'Saving…' : `Confirm received ${peso(r.amountPhp)}`}
                    </button>
                    <button className="ghost small" disabled={busy === r.id} onClick={() => (setRejecting(r.id), setNote(''))}>
                      Not received
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="card">
          <div className="row-between">
            <h2>Checked</h2>
            <button className="ghost small" onClick={() => setShowDone((v) => !v)}>
              {showDone ? 'Hide' : `Show ${done.length}`}
            </button>
          </div>
          {showDone && (
            <div className="table-wrap">
              <table className="quotes">
                <thead>
                  <tr>
                    <th>Sent</th>
                    <th>Company</th>
                    <th>For</th>
                    <th>Reference</th>
                    <th className="num">Amount</th>
                    <th>Result</th>
                  </tr>
                </thead>
                <tbody>
                  {done.map((r) => (
                    <tr key={r.id}>
                      <td>{when(r.createdAt)}</td>
                      <td>{r.companyName}</td>
                      <td>{r.productName}</td>
                      <td>
                        {methodName(r.method)} {r.payerRef}
                      </td>
                      <td className="num">{peso(r.amountPhp)}</td>
                      <td>
                        <span className={`pill ${r.status === 'paid' ? 'pass' : 'fail'}`}>{r.status === 'paid' ? 'Confirmed' : 'Not received'}</span>
                        {r.status === 'failed' && r.reviewNote && <small className="muted"> {r.reviewNote}</small>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
