import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient, listClients, type ClientRow } from '../cloud/api';
import { loadCompanyAfterSales, type CompanyAfterSales } from '../cloud/aftersales';
import { companyAlerts } from '../aftersales';
import { PriceAlertsCard } from './PriceAlertsCard';

export function ClientsScreen({ db, currentId, open, canEdit }: { db: SupabaseClient; currentId?: string; open: (id: string) => void; canEdit: boolean }) {
  const [rows, setRows] = useState<ClientRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [q, setQ] = useState('');
  const [after, setAfter] = useState<CompanyAfterSales | null>(null);

  useEffect(() => {
    listClients(db).then(setRows).catch((e: Error) => setErr(e.message));
    // After-sales alerts are a bonus: missing tables (migration 29 not run) just hide the card.
    loadCompanyAfterSales(db).then(setAfter).catch(() => setAfter(null));
  }, [db]);
  const due = after && rows ? companyAlerts(after.clients, new Date()).filter((x) => rows.some((r) => r.id === x.clientId)) : [];
  const nameOf = (id: string) => rows?.find((r) => r.id === id)?.name ?? 'Client';

  const shown = (rows ?? []).filter((r) => r.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="stack">
      {canEdit && (
        <section className="card">
          <h2>New client</h2>
          <div className="add-line">
            <input placeholder="Client name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Client name" />
            <input placeholder="Address (optional)" value={address} onChange={(e) => setAddress(e.target.value)} aria-label="Address" />
            <button
              className="primary"
              disabled={name.trim().length < 2}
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
