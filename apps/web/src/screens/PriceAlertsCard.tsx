import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ADVICE, lineText, manilaDate, loadPriceAlerts, markPriceAlertsSeen, quoteSummary, type QuotePriceAlert } from '../cloud/price-alerts';

/**
 * "Supplier prices changed" card. On the Clients tab it lists every flagged quote (with an Open
 * button); on the Quote tab only this client's. Hidden when nothing changed, for roles that do not
 * see costs, and before migration 38 is run.
 */
export function PriceAlertsCard({ db, clientId, open, canEdit }: { db: SupabaseClient; clientId?: string; open?: (clientId: string) => void; canEdit: boolean }) {
  const [alerts, setAlerts] = useState<QuotePriceAlert[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!canEdit) return;
    loadPriceAlerts(db, clientId)
      .then((a) => {
        setAlerts(a);
        setErr(null);
      })
      .catch(() => setAlerts([])); // a bonus card: errors (migration not run yet) just hide it
  }, [db, clientId, canEdit]);
  useEffect(load, [load]);

  if (!canEdit || alerts.length === 0) return null;

  const seen = async (q: QuotePriceAlert) => {
    setBusy(q.quoteId);
    try {
      await markPriceAlertsSeen(db, q.quoteId);
      setAlerts((xs) => xs.filter((x) => x.quoteId !== q.quoteId));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card price-alerts">
      <h2>Supplier prices changed since {alerts.length === 1 ? 'a quote was' : 'quotes were'} sent</h2>
      {err && <div className="banner fail">{err}</div>}
      <ul className="price-alert-list">
        {alerts.map((q) => (
          <li key={q.quoteId} className={q.unavailable || q.impactPhp > 0 ? 'worse' : 'better'}>
            <div className="row-between">
              <div>
                <strong>{clientId ? `Quote ${q.quoteNo}` : q.clientName}</strong>
                <small className="muted">
                  {' '}
                  {clientId ? '' : `${q.quoteNo} · `}
                  {q.option} · {q.status}
                  {q.issuedOn ? ` · issued ${q.issuedOn}` : ''}
                  {q.validUntil ? ` · valid until ${q.validUntil}` : ''}
                </small>
              </div>
              <div className="row">
                {open && (
                  <button className="ghost small" onClick={() => open(q.clientId)}>
                    Open client
                  </button>
                )}
                <button className="ghost small" disabled={busy === q.quoteId} onClick={() => void seen(q)}>
                  Mark as seen
                </button>
              </div>
            </div>
            <p className="price-alert-summary">{quoteSummary(q)}</p>
            <ul className="price-alert-lines">
              {q.lines.map((l, i) => (
                <li key={i} className={l.kind}>
                  <span>{l.description}</span>: {lineText(l)}
                  {l.changedAt && <small className="muted"> · changed {manilaDate(l.changedAt)}</small>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="muted small">{ADVICE}</p>
    </section>
  );
}
