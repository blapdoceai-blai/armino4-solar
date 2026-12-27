import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { peso } from '../format';
import { listInstallers, setCompanyTest } from '../cloud/installers';
import { followUps, installerTotals, planState, planText, regionText, sortInstallers, type InstallerRow } from '../installers';
import { More } from '../More';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' });
const joined = (iso: string) =>
  new Date(iso).toLocaleString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' });
const lastUse = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-PH', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Manila' }) : 'Never';

/**
 * ARMINO4 team only (platform admins; the server refuses everyone else): one row per installer company
 * with counts only. No client names, bills, addresses or prices: the installers own that data.
 */
export function InstallersScreen({ db }: { db: SupabaseClient }) {
  const [rows, setRows] = useState<InstallerRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [includeTest, setIncludeTest] = useState(false);
  const [onlyFollowUp, setOnlyFollowUp] = useState(false);
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    setErr(null);
    listInstallers(db, includeTest)
      .then(setRows)
      .catch((e: Error) => setErr(e.message));
  }, [db, includeTest, tick]);

  const now = useMemo(() => new Date(), [rows]);
  const sorted = useMemo(() => (rows ? sortInstallers(rows) : []), [rows, now]);
  const shown = onlyFollowUp ? sorted.filter((r) => followUps(r, now).length > 0) : sorted;
  const t = rows ? installerTotals(rows.filter((r) => !r.isTest), now) : null;

  const toggleTest = async (r: InstallerRow) => {
    setBusy(r.companyId);
    try {
      await setCompanyTest(db, r.companyId, !r.isTest);
      setTick((x) => x + 1);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack sales">
      <section className="card">
        <div className="row-between">
          <div>
            <h2>Installers</h2>
            <More>
              Every installer company on ARMINO4 Solar: plan, quotes, users, when they last used the app, and payments. Counts only. Their clients' names, bills and prices stay private to
              them.
            </More>
          </div>
          <div className="row">
            <label className="row">
              <input type="checkbox" checked={onlyFollowUp} onChange={(e) => setOnlyFollowUp(e.target.checked)} />
              Only those to follow up
            </label>
            <label className="row">
              <input type="checkbox" checked={includeTest} onChange={(e) => setIncludeTest(e.target.checked)} />
              Show test companies
            </label>
            <button className="ghost small" onClick={() => setTick((x) => x + 1)}>
              Refresh
            </button>
          </div>
        </div>
        {err && <div className="banner fail">{err}</div>}
        {!rows && !err && <p className="muted">Loading…</p>}
        {t && (
          <div className="kpis">
            <Kpi label="Installer companies" value={String(t.companies)} note={`${t.paying} on a paid plan, ${t.onTrial} on the free trial`} />
            <Kpi label="To follow up" value={String(t.needFollowUp)} note="Trial or plan ending, quotes used up, quiet or payment waiting" />
            <Kpi label="Quotes this month" value={String(t.quotesThisMonth)} note="All installers, test clients left out" />
            <Kpi label="Paid to ARMINO4" value={peso(t.paidPhp)} note="All confirmed plan and quote payments" />
          </div>
        )}
      </section>

      {rows && (
        <section className="card">
          {shown.length === 0 ? (
            <p className="muted">{onlyFollowUp ? 'Nobody needs a follow-up right now.' : 'No installer companies yet.'}</p>
          ) : (
            <div className="table-wrap">
              <table className="sales-table">
                <thead>
                  <tr>
                    <th>Company</th>
                    <th>Region</th>
                    <th>Plan</th>
                    <th className="num">Quotes this month</th>
                    <th className="num">Quotes total</th>
                    <th className="num">Prepaid quotes left</th>
                    <th className="num">Users</th>
                    <th>Last active</th>
                    <th className="num">Clients</th>
                    <th className="num">Paid</th>
                    <th>Follow up</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const flags = followUps(r, now);
                    const state = planState(r, now);
                    return (
                      <tr key={r.companyId}>
                        <td>
                          <strong>{r.companyName}</strong>
                          {r.isTest && <span className="pill"> Test</span>}
                          <br />
                          <small className="muted">
                            {r.ownerEmail ?? 'no owner'} · joined {joined(r.createdAt)}
                          </small>
                        </td>
                        <td className={r.region ? undefined : 'muted'}>{regionText(r.region)}</td>
                        <td>
                          {planText(r, now)}
                          {state === 'trial' && (
                            <>
                              <br />
                              <small className="muted">{r.trialQuotesLeft} free quotes left</small>
                            </>
                          )}
                          {(state === 'paid' || state === 'paid-ended') && r.planUntil && (
                            <>
                              <br />
                              <small className="muted">
                                {state === 'paid' ? 'until' : 'ended'} {day(r.planUntil)}
                              </small>
                            </>
                          )}
                        </td>
                        <td className="num">{r.quotesThisMonth}</td>
                        <td className="num">{r.quotesTotal}</td>
                        <td className="num">{r.quoteCredits}</td>
                        <td className="num">
                          {r.users}
                          {r.maxUsers != null ? ` of ${r.maxUsers}` : ''}
                        </td>
                        <td>{lastUse(r.lastActive)}</td>
                        <td className="num">{r.clients}</td>
                        <td className="num">
                          {peso(r.paidPhp)}
                          <br />
                          <small className="muted">
                            {r.payments} payment{r.payments === 1 ? '' : 's'}
                            {r.lastPaidAt ? `, last ${day(r.lastPaidAt)}` : ''}
                          </small>
                        </td>
                        <td>
                          {flags.length === 0 ? (
                            <span className="pill pass">OK</span>
                          ) : (
                            flags.map((f) => (
                              <div key={f}>
                                <span className="pill warn">{f}</span>
                              </div>
                            ))
                          )}
                        </td>
                        <td>
                          <button className="ghost small" disabled={busy === r.companyId} onClick={() => void toggleTest(r)}>
                            {r.isTest ? 'Not a test' : 'Mark as test'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="kpi">
      <span className="muted">{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </div>
  );
}
