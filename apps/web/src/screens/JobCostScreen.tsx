import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  BASIS_TEXT,
  CHARGE_CATEGORIES,
  COST_CATEGORIES,
  categoryName,
  jobSummary,
  marginText,
  unrecordedLines,
  type Baseline,
  type CostEntry,
  type EntryKind,
} from '../job-costing';
import {
  addEntries,
  deleteEntry,
  loadJobCosting,
  manilaToday,
  startJobCosting,
  updateEntry,
  updateJob,
  type ClientQuote,
  type EntryInput,
} from '../cloud/job-costing';
import { peso } from '../format';
import { More } from '../More';
import { Select } from '../Select';

const pctText = (x: number | null) => (x == null ? '–' : `${Math.round(x * 1000) / 10}%`);
const diff = (x: number | null) => (x == null ? '–' : x === 0 ? '₱0' : `${x > 0 ? '+' : '−'}${peso(Math.abs(x))}`);
const diffClass = (x: number | null) => (x == null || x === 0 ? '' : x > 0 ? 'over' : 'under');

const blank = (): EntryInput => ({
  kind: 'cost',
  category: 'materials',
  description: '',
  quoteLine: null,
  qty: null,
  amountPhp: 0,
  spentOn: manilaToday(),
  paidTo: null,
  note: null,
});

/**
 * Job costing tab (owner, engineer, sales): actual costs against the quoted costs, and the real
 * margin. Crew and clients never see it (the tab is hidden and the database refuses them).
 */
export function JobCostScreen({ db, clientId, clientName }: { db: SupabaseClient; clientId: string; clientName: string }) {
  const [baseline, setBaseline] = useState<Baseline | null>(null);
  const [entries, setEntries] = useState<CostEntry[]>([]);
  const [quotes, setQuotes] = useState<ClientQuote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<EntryInput>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [notes, setNotes] = useState('');

  const load = useCallback(() => {
    loadJobCosting(db, clientId)
      .then((x) => {
        setBaseline(x.baseline);
        setEntries(x.entries);
        setQuotes(x.quotes);
        setNotes(x.baseline?.notes ?? '');
        setErr(null);
      })
      .catch((e: Error) => setErr(e.message))
      .finally(() => setLoaded(true));
  }, [db, clientId]);
  useEffect(load, [load]);

  const s = useMemo(() => (baseline ? jobSummary(baseline, entries) : null), [baseline, entries]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const start = (quoteId?: string) =>
    run(async () => {
      if (baseline && !window.confirm('Compare this job with another quote? Costs already recorded stay; the quoted figures change.')) return;
      const b = await startJobCosting(db, clientId, quoteId);
      setBaseline(b);
      // Materials tied to lines past the new list were unlinked on the server.
      setEntries((xs) => xs.map((x) => (x.quoteLine != null && x.quoteLine >= b.lines.length ? { ...x, quoteLine: null } : x)));
    });

  const save = () =>
    run(async () => {
      if (!form.description.trim()) throw new Error('Describe the cost, e.g. "Panels from Prime Tech" or "Crew, 4 days".');
      if (!(form.amountPhp >= 0)) throw new Error('Enter the amount in pesos.');
      if (editing) {
        const x = await updateEntry(db, clientId, editing, form);
        setEntries((xs) => xs.map((e) => (e.id === editing ? x : e)));
      } else {
        const [x] = await addEntries(db, clientId, [form]);
        if (x) setEntries((xs) => [x, ...xs]);
      }
      setEditing(null);
      setForm((f) => ({ ...blank(), kind: f.kind, category: f.category, spentOn: f.spentOn }));
    });

  const recordRest = () =>
    run(async () => {
      if (!s) return;
      const rest = unrecordedLines(s);
      if (!rest.length) return;
      if (!window.confirm(`Record ${rest.length} quoted item${rest.length === 1 ? '' : 's'} as bought at the quoted price? Change any that cost more or less afterwards.`)) return;
      const added = await addEntries(
        db,
        clientId,
        rest.map((l) => ({
          kind: 'cost',
          category: 'materials',
          description: l.description,
          quoteLine: l.index,
          qty: l.qty,
          amountPhp: l.quotedPhp ?? 0,
          spentOn: manilaToday(),
          paidTo: l.supplier,
          note: null,
        })),
      );
      setEntries((xs) => [...added, ...xs]);
    });

  const edit = (e: CostEntry) => {
    setEditing(e.id);
    setForm({ kind: e.kind, category: e.category, description: e.description, quoteLine: e.quoteLine, qty: e.qty, amountPhp: e.amountPhp, spentOn: e.spentOn, paidTo: e.paidTo, note: e.note });
    document.getElementById('job-cost-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  const buyLine = (i: number) => {
    const l = baseline!.lines[i]!;
    setEditing(null);
    setForm({ ...blank(), description: l.description, quoteLine: i, qty: l.qty, amountPhp: l.unitPricePhp != null ? Math.round(l.unitPricePhp * l.qty * 100) / 100 : 0, paidTo: l.supplier });
    document.getElementById('job-cost-form')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  if (!loaded) return <p className="muted">Loading…</p>;

  if (!baseline || !s) {
    return (
      <div className="stack sales job-cost">
        <section className="card">
          <h2>Job costing</h2>
          <More>
            Record what this job really costs (materials bought, labour, permits, transport, extras) and see it against the quoted cost and the real margin. Only the owner,
            engineers and sales see this tab; crew and the client never do.
          </More>
          {err && <div className="banner fail">{err}</div>}
          {quotes.length === 0 ? (
            <p className="muted">Make a quote for {clientName || 'this client'} first: the quoted costs are the budget to compare with.</p>
          ) : (
            <button className="primary" disabled={busy} onClick={() => void start()}>
              Start job costing
            </button>
          )}
          <More>The budget comes from the signed option if the client signed online, else the quote marked Approved, else the latest quote sent. You can pick another quote later.</More>
        </section>
      </div>
    );
  }

  const closed = !!baseline.closedOn;
  const rest = unrecordedLines(s);
  const isCharge = form.kind === 'charge';

  return (
    <div className="stack sales job-cost">
      <section className="card">
        <div className="row-between">
          <div>
            <h2>Job costing</h2>
            <span className="muted">
              Internal: owner, engineers and sales only. Compared with {baseline.quoteNo ? `quote ${baseline.quoteNo}` : 'the signed price'}
              {baseline.option ? ` (${baseline.option})` : ''}, {BASIS_TEXT[baseline.basis]}.
            </span>
          </div>
          <div className="row">
            <Select aria-label="Compare with quote" value="" disabled={busy} onChange={(e) => e.target.value && void start(e.target.value)}>
              <option value="">Compare with another quote…</option>
              {quotes.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.quoteNo} · {q.option} · {q.status}
                  {q.draft ? ' (DRAFT)' : ''} · {peso(q.totalPhp)}
                </option>
              ))}
            </Select>
            <button className="ghost small" disabled={busy} title="Pick the budget again: signed, Approved or latest sent quote" onClick={() => void start()}>
              Refresh budget
            </button>
          </div>
        </div>
        {err && <div className="banner fail">{err}</div>}
        {!baseline.quoted && (
          <div className="banner warn">
            The client signed the {baseline.option} option, but no quote holds its cost breakdown. Make a quote for {baseline.option} on the Quote tab, then press Refresh budget.
          </div>
        )}
        <div className="kpis">
          <Kpi
            label="Contract price"
            value={peso(s.contractPhp)}
            note={s.extrasPhp || s.discountsPhp ? `${peso(s.pricePhp)} signed${s.extrasPhp ? ` + ${peso(s.extrasPhp)} extras` : ''}${s.discountsPhp ? ` − ${peso(s.discountsPhp)} discount` : ''}` : 'As signed'}
          />
          <Kpi label="Quoted cost" value={s.quotedCostPhp == null ? '–' : peso(s.quotedCostPhp)} note="Equipment at supplier cost + labour + permits" />
          <Kpi label={closed ? 'Actual cost' : 'Actual cost so far'} value={peso(s.actualCostPhp)} note={`${s.costEntries} cost${s.costEntries === 1 ? '' : 's'} recorded`} />
          <Kpi
            label="Margin"
            value={`${peso(s.actualMarginPhp)} · ${pctText(s.actualMarginPct)}`}
            note={s.quotedMarginPhp == null ? 'No quoted margin to compare' : `Quoted ${peso(s.quotedMarginPhp)} · ${pctText(s.quotedMarginPct)}`}
          />
        </div>
        <p className={`job-cost-verdict ${diffClass(s.overPhp)}`}>{marginText(s, closed)}</p>
        <div className="table-wrap">
          <table className="sales-table job-cost-table">
            <thead>
              <tr>
                <th>Cost</th>
                <th className="num">Quoted</th>
                <th className="num">Actual</th>
                <th className="num">Difference</th>
              </tr>
            </thead>
            <tbody>
              {s.categories.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td className="num">{c.quotedPhp == null ? '–' : peso(c.quotedPhp)}</td>
                  <td className="num">{peso(c.actualPhp)}</td>
                  <td className={`num ${diffClass(c.overPhp)}`}>{diff(c.overPhp)}</td>
                </tr>
              ))}
              <tr className="total">
                <td>Total cost</td>
                <td className="num">{s.quotedCostPhp == null ? '–' : peso(s.quotedCostPhp)}</td>
                <td className="num">{peso(s.actualCostPhp)}</td>
                <td className={`num ${diffClass(s.overPhp)}`}>{diff(s.overPhp)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        {baseline.quoted && (
          <More>
            Quoted margin = markup {peso(baseline.quoted.markupPhp)} + contingency {peso(baseline.quoted.contingencyPhp)}. Contingency is set aside for surprises, so costs outside the
            quote (transport, rentals) come out of it first. Plus means over the quote.
          </More>
        )}
      </section>

      {baseline.lines.length > 0 && (
        <section className="card">
          <div className="row-between">
            <h2>Materials: quoted vs bought</h2>
            {rest.length > 0 && (
              <button className="ghost small" disabled={busy || closed} onClick={() => void recordRest()}>
                Record the other {rest.length} as quoted
              </button>
            )}
          </div>
          <More>From the purchasing list of quote {baseline.quoteNo}. Press Bought to record what an item really cost; several purchases for one item add up.</More>
          <div className="table-wrap">
            <table className="sales-table job-lines">
              <thead>
                <tr>
                  <th>Item</th>
                  <th className="num">Qty</th>
                  <th>Quoted supplier</th>
                  <th className="num">Quoted</th>
                  <th className="num">Bought for</th>
                  <th className="num">Difference</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {s.lines.map((l) => (
                  <tr key={l.index}>
                    <td>{l.description}</td>
                    <td className="num">{l.qty}</td>
                    <td>{l.supplier ?? <span className="muted">buy locally</span>}</td>
                    <td className="num">{l.quotedPhp == null ? <span className="muted">not priced</span> : peso(l.quotedPhp)}</td>
                    <td className="num">{l.actualPhp == null ? <span className="muted">–</span> : peso(l.actualPhp)}</td>
                    <td className={`num ${diffClass(l.overPhp)}`}>{diff(l.overPhp)}</td>
                    <td>
                      <button className="ghost small" disabled={closed} onClick={() => buyLine(l.index)}>
                        Bought
                      </button>
                    </td>
                  </tr>
                ))}
                {s.otherMaterialsPhp > 0 && (
                  <tr>
                    <td colSpan={4}>Other materials not on the quoted list</td>
                    <td className="num">{peso(s.otherMaterialsPhp)}</td>
                    <td className="num over">+{peso(s.otherMaterialsPhp)}</td>
                    <td />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="card" id="job-cost-form">
        <h2>{editing ? 'Change entry' : 'Record a cost or charge'}</h2>
        {closed && !editing && <p className="muted">This job is closed. Reopen it below to record more.</p>}
        <div className="seg" role="group" aria-label="Kind">
          {(['cost', 'charge'] as EntryKind[]).map((k) => (
            <button
              key={k}
              className={form.kind === k ? 'active' : ''}
              aria-pressed={form.kind === k}
              onClick={() => setForm((f) => ({ ...f, kind: k, category: k === 'cost' ? 'materials' : 'extra', quoteLine: k === 'cost' ? f.quoteLine : null }))}
            >
              {k === 'cost' ? 'Cost we paid' : 'Charge to the client'}
            </button>
          ))}
        </div>
        <div className="job-cost-fields">
          <label>
            Category
            <Select
              value={form.category}
              onChange={(e) => setForm((f) => ({ ...f, category: e.target.value as EntryInput['category'], quoteLine: e.target.value === 'materials' ? f.quoteLine : null }))}
            >
              {(isCharge ? CHARGE_CATEGORIES : COST_CATEGORIES).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="wide">
            Description
            <input
              value={form.description}
              maxLength={300}
              placeholder={isCharge ? 'e.g. Extra 20 m conduit to the carport' : 'e.g. Panels from Prime Tech, receipt 1234'}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </label>
          {form.category === 'materials' && baseline.lines.length > 0 && (
            <label>
              For quoted item
              <Select value={form.quoteLine ?? ''} onChange={(e) => setForm((f) => ({ ...f, quoteLine: e.target.value === '' ? null : Number(e.target.value) }))}>
                <option value="">Not on the quoted list</option>
                {baseline.lines.map((l, i) => (
                  <option key={i} value={i}>
                    {l.description}
                  </option>
                ))}
              </Select>
            </label>
          )}
          {!isCharge && (
            <label>
              Qty
              <input type="number" min={0} step="any" value={form.qty ?? ''} onChange={(e) => setForm((f) => ({ ...f, qty: e.target.value === '' ? null : Number(e.target.value) }))} />
            </label>
          )}
          <label>
            Amount (₱)
            <input type="number" min={0} step="any" value={form.amountPhp || ''} onChange={(e) => setForm((f) => ({ ...f, amountPhp: Number(e.target.value) }))} />
          </label>
          <label>
            Date
            <input type="date" value={form.spentOn} onChange={(e) => setForm((f) => ({ ...f, spentOn: e.target.value }))} />
          </label>
          {!isCharge && (
            <label>
              Paid to
              <input value={form.paidTo ?? ''} maxLength={160} placeholder="Supplier, crew lead, LGU…" onChange={(e) => setForm((f) => ({ ...f, paidTo: e.target.value }))} />
            </label>
          )}
          <label className="wide">
            Note
            <input value={form.note ?? ''} maxLength={1000} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
          </label>
        </div>
        <div className="row">
          <button className="primary" disabled={busy || (closed && !editing)} onClick={() => void save()}>
            {editing ? 'Save change' : 'Add'}
          </button>
          {editing && (
            <button
              className="ghost"
              onClick={() => {
                setEditing(null);
                setForm(blank());
              }}
            >
              Cancel
            </button>
          )}
        </div>
      </section>

      <section className="card">
        <h2>Recorded</h2>
        {entries.length === 0 ? (
          <p className="muted">Nothing recorded yet.</p>
        ) : (
          <div className="table-wrap">
            <table className="sales-table job-entries">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Category</th>
                  <th>Description</th>
                  <th>Paid to</th>
                  <th className="num">Amount</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className={e.kind === 'charge' ? 'charge' : ''}>
                    <td>{e.spentOn}</td>
                    <td>{categoryName(e.category)}</td>
                    <td>
                      {e.description}
                      {e.qty != null && <small className="muted"> · qty {e.qty}</small>}
                      {e.note && <small className="muted"> · {e.note}</small>}
                    </td>
                    <td>{e.paidTo ?? ''}</td>
                    <td className="num">
                      {e.kind === 'charge' ? (e.category === 'discount' ? `−${peso(e.amountPhp)}` : `+${peso(e.amountPhp)}`) : peso(e.amountPhp)}
                    </td>
                    <td className="actions">
                      <button className="ghost small" disabled={busy} onClick={() => edit(e)}>
                        Edit
                      </button>
                      <button
                        className="ghost small danger"
                        disabled={busy}
                        onClick={() =>
                          window.confirm(`Delete "${e.description}" (${peso(e.amountPhp)})?`) &&
                          void run(async () => {
                            await deleteEntry(db, e.id);
                            setEntries((xs) => xs.filter((x) => x.id !== e.id));
                          })
                        }
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card">
        <h2>Close the job</h2>
        <p className="muted">Close it when every bill is in. The Sales tab then counts its margin as final.</p>
        <label className="wide">
          Notes
          <textarea
            rows={2}
            value={notes}
            maxLength={4000}
            placeholder="What went over or under, and why (for the next quote)"
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => notes !== (baseline.notes ?? '') && void run(async () => {
              await updateJob(db, clientId, { notes: notes.trim() || null });
              setBaseline((b) => (b ? { ...b, notes: notes.trim() || null } : b));
            })}
          />
        </label>
        <div className="row">
          {closed ? (
            <>
              <span>Closed on {baseline.closedOn}.</span>
              <button
                className="ghost small"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    await updateJob(db, clientId, { closed_on: null });
                    setBaseline((b) => (b ? { ...b, closedOn: null } : b));
                  })
                }
              >
                Reopen
              </button>
            </>
          ) : (
            <button
              className="primary"
              disabled={busy || s.costEntries === 0}
              onClick={() =>
                void run(async () => {
                  const d = manilaToday();
                  await updateJob(db, clientId, { closed_on: d });
                  setBaseline((b) => (b ? { ...b, closedOn: d } : b));
                })
              }
            >
              All costs are in: close job
            </button>
          )}
        </div>
      </section>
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
