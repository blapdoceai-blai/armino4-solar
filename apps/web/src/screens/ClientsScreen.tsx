import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient, listClients, type ClientRow } from '../cloud/api';
import { loadCompanyAfterSales, type CompanyAfterSales } from '../cloud/aftersales';
import { companyAlerts, isoDate, type Alert } from '../aftersales';
import { loadCompanyClaims } from '../cloud/claims';
import { claimAlerts, type ClaimRecord } from '../claims';
import { PriceAlertsCard } from './PriceAlertsCard';
import { getTrialClients, trialClientsText, type TrialClients } from '../cloud/billing';

export function ClientsScreen({
  db,
  currentId,
  open,
  canEdit,
  goto,
}: {
  db: SupabaseClient;
  currentId?: string;
  open: (id: string) => void;
  canEdit: boolean;
  goto?: (tab: 'billing') => void;
}) {
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [q, setQ] = useState('');
  const [after, setAfter] = useState<CompanyAfterSales | null>(null);
  const [claims, setClaims] = useState<(ClaimRecord & { clientId: string })[] | null>(null);
  // Free trial: 3 clients (migration 88); null on a paid plan or before the migration.
  const [trial, setTrial] = useState<TrialClients | null>(null);

  useEffect(() => {
    listClients(db).then(setRows).catch((e: Error) => setErr(e.message));
    // After-sales alerts are a bonus: missing tables (migration 29 not run) just hide the card.
    loadCompanyAfterSales(db).then(setAfter).catch(() => setAfter(null));
    // Warranty claim follow-ups (migration 46); hidden when the table is not there yet.
    loadCompanyClaims(db).then(setClaims).catch(() => setClaims(null));
    getTrialClients(db).then(setTrial).catch(() => setTrial(null));
  }, [db]);
  const due = rows ? mergeClaimAlerts(after ? companyAlerts(after.clients, new Date()) : [], claims ?? []).filter((x) => rows.some((r) => r.id === x.clientId)) : [];
  const nameOf = (id: string) => rows?.find((r) => r.id === id)?.name ?? 'Client';

  const shown = (rows ?? []).filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="stack">
      {canEdit && (
        <section className="card">
          <h2>New client</h2>
          {trial && trial.room > 0 && <p className="small muted">{trialClientsText(trial)}</p>}
          {trial && trial.room <= 0 && (
            <div className="banner warn">
              {trialClientsText(trial)}{' '}
              {goto && (
                <button className="link" onClick={() => goto('billing')}>
                  Open Plan &amp; billing
                </button>
              )}
            </div>
          )}
          <div className="add-line">
            <input placeholder="Client name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Client name" />
            <input placeholder="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Address" />
            <button
              className="primary"
              disabled={name.trim().length < 2 || (trial != null && trial.room <= 0)}
              onClick={() =>
                createClient(db, name.trim(), address.trim())
                  .then(open)
                  .catch((e: Error) => setErr(e.message))
              }
            >
              Create and open
            </button>
          </div>
        </section>
      )}
      <PriceAlertsCard db={db} open={open} canEdit={canEdit} />
      {due.length > 0 && (
        <section className="card">
          <h2>After-sales due</h2>
          <ul className="client-list">
            {due.map((d) => (
              <li key={d.clientId}>
                <button className="ghost client" onClick={() => open(d.clientId)}>
                  <strong>{nameOf(d.clientId)}</strong>
                  <ul className="aftersales-alerts">
                    {d.alerts.map((a, i) => (
                      <li key={i} className={a.level}>
                        {a.text}
                      </li>
                    ))}
                  </ul>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="card">
        <div className="row-between">
          <h2>Clients</h2>
          <input placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search clients" />
        </div>
        {err && <div className="banner fail">{err}</div>}
        {rows === null && !err && <p className="muted">Loading…</p>}
        {rows?.length === 0 && <p className="muted">No clients yet.</p>}
        <ul className="client-list">
          {shown.map((r) => (
            <li key={r.id}>
              <button className={`ghost client${r.id === currentId ? ' current' : ''}`} onClick={() => open(r.id)}>
                <strong>{r.name}</strong>
                <small>
                  {r.address ?? 'No address'} · {r.supply_phase === 'single' ? 'single-phase' : 'three-phase'} · updated {r.updated_at.slice(0, 10)}
                </small>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Adds each client's warranty-claim follow-ups to its after-sales alerts; clients with a red alert first. */
function mergeClaimAlerts(base: { clientId: string; alerts: Alert[] }[], claims: (ClaimRecord & { clientId: string })[]) {
  const today = isoDate(new Date());
  const out = new Map(base.map((x) => [x.clientId, [...x.alerts]]));
  const byClient = new Map<string, ClaimRecord[]>();
  for (const c of claims) byClient.set(c.clientId, [...(byClient.get(c.clientId) ?? []), c]);
  for (const [id, cs] of byClient) {
    const al = claimAlerts(cs, today).map((a): Alert => ({ ...a, kind: 'claim' }));
    if (al.length) out.set(id, [...(out.get(id) ?? []), ...al]);
  }
  const fails = (a: Alert[]) => a.filter((x) => x.level === 'fail').length;
  return [...out].map(([clientId, alerts]) => ({ clientId, alerts })).sort((a, b) => fails(b.alerts) - fails(a.alerts) || b.alerts.length - a.alerts.length);
}
