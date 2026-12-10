import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { closedTotals, marginRow, type MarginRow } from '../job-costing';
import { loadJobMargins } from '../cloud/job-costing';
import { peso } from '../format';
import { More } from '../More';

const pctText = (x: number | null) => (x == null ? '–' : `${Math.round(x * 1000) / 10}%`);

/**
 * Sales tab: real margin per job (Job costing tab, migration 42) next to the quoted margin.
 * Closed jobs are final; open jobs show costs so far. Hidden until migration 42 is run.
 */
export function JobMarginsCard({
  db,
  months,
  includeTest,
  tick,
  open,
}: {
  db: SupabaseClient;
  months: number;
  includeTest: boolean;
  tick: number;
  open: (clientId: string) => void;
}) {
  const [rows, setRows] = useState<MarginRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadJobMargins(db, months, includeTest)
      .then((x) => live && (setRows(x), setErr(null)))
      .catch((e: Error) => live && (setRows(null), setErr(e.message)));
    return () => {
      live = false;
    };
  }, [db, months, includeTest, tick]);

  if (err) {
    return (
      <section className="card">
        <h2>Job margins</h2>
        <p className="muted">{err}</p>
      </section>
    );
  }
  if (!rows) return null;
  const t = closedTotals(rows);

  return (
    <section className="card job-cost">
      <h2>Job margins: quoted vs actual</h2>
      <More>
        From the Job costing tab of each client. Closed jobs are final; open jobs show the costs recorded so far. Margin = contract price (with extras and discounts) minus what the
        job really cost.
      </More>
      {rows.length === 0 ? (
        <p className="muted">No jobs tracked yet. Open a signed client and use the Job costing tab to record what the job costs.</p>
      ) : (
        <>
          {t.jobs > 0 && (
            <div className="kpis">
              <Kpi label="Closed jobs" value={String(t.jobs)} note={t.overBudget ? `${t.overBudget} went over the quoted cost` : 'None over the quoted cost'} />
              <Kpi label="Real margin" value={pctText(t.marginPct)} note={`${peso(t.marginPhp)} on ${peso(t.contractPhp)}`} />
              <Kpi label="Quoted margin" value={pctText(t.quotedMarginPct)} note="Same jobs, as quoted" />
            </div>
          )}
          <div className="table-wrap">
            <table className="sales-table clickable job-margins">
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Status</th>
                  <th className="num">Contract</th>
                  <th className="num">Quoted cost</th>
                  <th className="num">Actual cost</th>
                  <th className="num">Quoted margin</th>
                  <th className="num">Real margin</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const m = marginRow(r);
                  const cls = m.overPhp == null || m.overPhp === 0 ? '' : m.overPhp > 0 ? 'over' : 'under';
                  return (
                    <tr key={r.clientId} tabIndex={0} onClick={() => open(r.clientId)} onKeyDown={(e) => e.key === 'Enter' && open(r.clientId)}>
                      <td>
                        {r.name}
                        <small className="muted">
                          {r.option ?? ''}
                          {r.quoteNo ? ` · ${r.quoteNo}` : ''}
                        </small>
                      </td>
                      <td>{r.closedOn ? `Closed ${r.closedOn}` : r.costEntries ? 'Open' : 'No costs yet'}</td>
                      <td className="num">{peso(m.contractPhp)}</td>
                      <td className="num">{r.hasQuotedCosts ? peso(r.quotedCostPhp) : '–'}</td>
                      <td className={`num ${cls}`}>{peso(r.actualCostPhp)}</td>
                      <td className="num">{m.quotedMarginPhp == null ? '–' : `${peso(m.quotedMarginPhp)} · ${pctText(m.quotedMarginPct)}`}</td>
                      <td className={`num ${cls}`}>{`${peso(m.actualMarginPhp)} · ${pctText(m.actualMarginPct)}`}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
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
