import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  STATUS_TEXT,
  assignDiscipline,
  budgetFromQuote,
  colorOf,
  cumulative,
  disciplineStatus,
  filterItems,
  forecast,
  kpis,
  monthly,
  receiptDay,
  receiptWarnings,
  round2,
  supplierName,
  supplierSummary,
  timeShare,
  toCsv,
  topItems,
  type AssignedBy,
  type Discipline,
  type ExpenseItem,
  type Receipt,
  type SummaryRow,
} from '../expenses';
import {
  deleteItem,
  deleteReceipt,
  loadExpenses,
  readReceipt,
  receiptLinks,
  saveBudgets,
  saveDiscipline,
  savePlan,
  saveReceipt,
  updateItem,
  uploadReceipt,
  type ExpenseData,
  type ItemInput,
  type ReadResult,
} from '../cloud/expenses';
import { peso, peso2 } from '../format';

type View = 'dashboard' | 'scan' | 'manual' | 'log' | 'suppliers' | 'budget' | 'disciplines';
const VIEWS: { id: View; name: string; editorOnly: boolean }[] = [
  { id: 'dashboard', name: 'Dashboard', editorOnly: true },
  { id: 'scan', name: 'Scan receipt', editorOnly: false },
  { id: 'manual', name: 'No receipt entry', editorOnly: false },
  { id: 'log', name: 'Line items', editorOnly: false },
  { id: 'suppliers', name: 'Suppliers', editorOnly: true },
  { id: 'budget', name: 'Budget', editorOnly: true },
  { id: 'disciplines', name: 'Disciplines', editorOnly: true },
];

const manilaToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
const numOr = (v: string): number | null => (v.trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const pctText = (x: number) => (x > 0 && x < 0.01 ? '<1%' : `${Math.round(x * 100)}%`);
const short = (x: number) => (Math.abs(x) >= 1e6 ? `₱${round2(x / 1e6)}M` : Math.abs(x) >= 1e3 ? `₱${Math.round(x / 100) / 10}K` : `₱${Math.round(x)}`);

/**
 * Solar Construction Expenses Tracker (doc 09 Rev C): each project has its own budget per discipline;
 * every scanned receipt item is deducted from its discipline's budget. Only the company owner sees the
 * budget, dashboard, suppliers and everyone's receipts (migration 75); engineers, sales and crew scan and
 * see only the receipts they entered. `canEdit` = the user is the owner.
 */
export function ExpensesScreen({
  db,
  companyId,
  clientId,
  clientName,
  canEdit,
  userName,
}: {
  db: SupabaseClient;
  companyId: string;
  clientId: string;
  clientName: string;
  canEdit: boolean;
  userName: string;
}) {
  const [data, setData] = useState<ExpenseData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [view, setView] = useState<View>(canEdit ? 'dashboard' : 'scan');
  const [logSupplier, setLogSupplier] = useState<string | null>(null);

  const load = useCallback(() => {
    loadExpenses(db, clientId, canEdit)
      .then((d) => {
        setData(d);
        setErr(null);
      })
      .catch((e: Error) => setErr(e.message));
  }, [db, clientId, canEdit]);
  useEffect(load, [load]);

  if (!data) return err ? <div className="banner fail">{err}</div> : <p className="muted">Loading…</p>;

  const views = VIEWS.filter((v) => canEdit || !v.editorOnly);
  const common = { db, data, reload: load, setErr };
  return (
    <div className="stack expenses">
      <section className="card">
        <div className="row-between">
          <div>
            <h2>Expenses · {clientName || 'this project'}</h2>
            <span className="muted small">
              {canEdit
                ? "Scan receipts; each item is deducted from its discipline's budget. Each project has its own budget. Only you (the owner) see the budget."
                : 'Scan receipts for this project. You see the receipts you entered; the budget is for the owner.'}
            </span>
          </div>
        </div>
        <div className="seg exp-nav" role="tablist">
          {views.map((v) => (
            <button key={v.id} role="tab" aria-selected={view === v.id} className={view === v.id ? 'active' : ''} onClick={() => setView(v.id)}>
              {v.name}
            </button>
          ))}
        </div>
        {err && <div className="banner fail">{err}</div>}
      </section>
      {view === 'dashboard' && data.summary && <Dashboard {...common} summary={data.summary} openLog={() => setView('log')} />}
      {view === 'scan' && <ScanReceipt {...common} companyId={companyId} clientId={clientId} userName={userName} done={() => setView(canEdit ? 'dashboard' : 'log')} />}
      {view === 'manual' && <ReceiptForm {...common} clientId={clientId} userName={userName} noReceipt done={() => setView(canEdit ? 'dashboard' : 'log')} />}
      {view === 'log' && <LineItems {...common} supplier={logSupplier} setSupplier={setLogSupplier} />}
      {view === 'suppliers' && (
        <Suppliers
          {...common}
          viewItems={(s) => {
            setLogSupplier(s);
            setView('log');
          }}
        />
      )}
      {view === 'budget' && data.summary && <Budget {...common} clientId={clientId} summary={data.summary} />}
      {view === 'disciplines' && <Disciplines {...common} />}
    </div>
  );
}

interface Common {
  db: SupabaseClient;
  data: ExpenseData;
  reload: () => void;
  setErr: (e: string | null) => void;
}

const discIndex = (ds: Discipline[], id: string) => Math.max(0, ds.findIndex((d) => d.id === id));
const discName = (ds: Discipline[], id: string | null) => ds.find((d) => d.id === id)?.name ?? '–';

function Dot({ color }: { color: string }) {
  return <span className="exp-dot" style={{ background: color }} />;
}

function downloadCsv(name: string, rows: (string | number | null)[][]) {
  const blob = new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------------------------------------------------------------- dashboard
function Dashboard({ data, summary, openLog }: Common & { summary: SummaryRow[]; openLog: () => void }) {
  const today = manilaToday();
  const k = kpis(summary, data.receipts.length, data.items.length);
  const spent = k.materialsPhp + k.laborPhp;
  const f = forecast(spent, k.budgetPhp, data.plan, today);
  const share = timeShare(data.plan, today);
  const ds = data.disciplines;
  const rows = summary.filter((r) => r.budgetPhp > 0 || r.spentPhp !== 0 || ds.find((d) => d.id === r.disciplineId)?.active);

  return (
    <>
      <div className="exp-kpis">
        <Tile label="Total receipts input" value={String(k.receipts)} />
        <Tile label="Total line items" value={String(k.items)} />
        <Tile label="Total materials spend" value={peso2(k.materialsPhp)} tone="warn" />
        <Tile label="Total labor (payroll)" value={peso2(k.laborPhp)} />
        <Tile label="Total project budget" value={peso2(k.budgetPhp)} tone="pass" />
        <Tile label="Remaining project budget" value={peso2(k.remainingPhp)} tone={k.remainingPhp < 0 ? 'fail' : 'warn'} />
      </div>

      <section className="card">
        <h3 className="exp-h">Cost-to-complete forecast</h3>
        {f?.early ? (
          <p className="muted">
            {f.text} So far {peso2(f.spentPhp)} spent in {f.days} day{f.days === 1 ? '' : 's'}.
          </p>
        ) : f ? (
          <>
            <div className="row exp-forecast">
              <div>
                <small className="muted">Projected final cost</small>
                <strong>{peso2(f.projectedPhp)}</strong>
              </div>
              <div>
                <small className="muted">Projected {f.overPhp > 0 ? 'overrun' : 'underrun'}</small>
                <strong className={f.overPhp > 0 ? 'fail-text' : 'pass-text'}>{peso2(Math.abs(f.overPhp))}</strong>
              </div>
            </div>
            <p className={f.overPhp > 0 ? 'fail-text' : 'pass-text'}>{f.text}</p>
            <p className="muted small">
              Based on {peso2(f.spentPhp)} spent over {f.days} day{f.days === 1 ? '' : 's'} since the planned start. A projection, not a guarantee: treat it as an early signal.
            </p>
          </>
        ) : (
          <p className="muted">Set the planned start and finish dates on the Budget page and scan a receipt to see the forecast.</p>
        )}
      </section>

      <section className="card">
        <h3 className="exp-h">Budget vs actual</h3>
        {rows.length === 0 && <p className="muted">Enter the budget per discipline on the Budget page.</p>}
        {rows.map((r) => {
          const color = colorOf(discIndex(ds, r.disciplineId));
          const st = disciplineStatus(r.budgetPhp, r.spentPhp, share);
          const used = r.budgetPhp > 0 ? r.spentPhp / r.budgetPhp : r.spentPhp > 0 ? 1 : 0;
          const chips = topItems(data.items, r.disciplineId);
          return (
            <div key={r.disciplineId} className="exp-bva">
              <div className="row-between">
                <strong>
                  <Dot color={color} /> {r.name}
                </strong>
                <span className={`exp-badge ${st}`}>{STATUS_TEXT[st]}</span>
              </div>
              <div className="small">
                {peso2(r.spentPhp)} / <span className="warn-text">{peso2(r.budgetPhp)}</span> ({r.budgetPhp > 0 ? pctText(used) : '–'}) · Remaining{' '}
                <span className={r.budgetPhp - r.spentPhp < 0 ? 'fail-text' : ''}>{peso2(r.budgetPhp - r.spentPhp)}</span>
              </div>
              {r.spentPhp > 0 && st === 'on-track' && <div className="small pass-text">✓ On pace to finish within budget</div>}
              {st === 'watch' && <div className="small warn-text">Spending faster than the schedule</div>}
              <div className="exp-bar">
                <div style={{ width: `${Math.min(100, used * 100)}%`, background: st === 'over' ? 'var(--fail)' : color }} />
              </div>
              {chips.length > 0 && (
                <div className="exp-chips">
                  {chips.map((c) => (
                    <span key={c.text}>
                      <Dot color={color} /> {c.text} {peso2(c.amountPhp)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </section>

      <CumulativeChart data={data} />
      <MonthlyChart data={data} />
      <Donut data={data} summary={summary} budgetPhp={k.budgetPhp} />

      <section className="card">
        <div className="row-between">
          <h3 className="exp-h">Recent receipts</h3>
          <button className="ghost small" onClick={openLog}>
            Full log →
          </button>
        </div>
        <ReceiptTable data={data} limit={20} />
      </section>
    </>
  );
}

function Tile({ label, value, tone }: { label: string; value: string; tone?: 'pass' | 'warn' | 'fail' }) {
  return (
    <div className="card exp-tile">
      <small className="muted">{label}</small>
      <strong className={tone ? `${tone}-text` : ''}>{value}</strong>
    </div>
  );
}

function CumulativeChart({ data }: { data: ExpenseData }) {
  const pts = cumulative(data.receipts, data.items);
  if (pts.length === 0) return null;
  const W = 800, H = 200, P = 40;
  const max = Math.max(...pts.map((p) => p.totalPhp), 1);
  const x = (i: number) => P + (pts.length === 1 ? (W - 2 * P) / 2 : (i * (W - 2 * P)) / (pts.length - 1));
  const y = (v: number) => H - 24 - (v / max) * (H - 40);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.totalPhp)}`).join(' ');
  const last = pts[pts.length - 1]!;
  return (
    <section className="card">
      <div className="row-between">
        <h3 className="exp-h">Cumulative spend</h3>
        <strong className="accent-text">{peso2(last.totalPhp)}</strong>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="exp-chart" role="img" aria-label="Cumulative spend over time">
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={P} x2={W - P} y1={y(max * t)} y2={y(max * t)} className="exp-grid" />
            <text x={P - 4} y={y(max * t) + 4} textAnchor="end" className="exp-axis">
              {short(max * t)}
            </text>
          </g>
        ))}
        <path d={`${line} L${x(pts.length - 1)},${y(0)} L${x(0)},${y(0)} Z`} fill="var(--accent)" opacity="0.12" />
        <path d={line} fill="none" stroke="var(--accent)" strokeWidth="2" />
        {pts.map((p, i) => (
          <circle key={p.day} cx={x(i)} cy={y(p.totalPhp)} r="3" fill="var(--accent)">
            <title>
              {p.day}: {peso2(p.totalPhp)}
            </title>
          </circle>
        ))}
        <text x={x(0)} y={H - 6} className="exp-axis">
          {pts[0]!.day}
        </text>
        {pts.length > 1 && (
          <text x={x(pts.length - 1)} y={H - 6} textAnchor="end" className="exp-axis">
            {last.day}
          </text>
        )}
      </svg>
    </section>
  );
}

function MonthlyChart({ data }: { data: ExpenseData }) {
  const months = monthly(data.receipts, data.items).slice(-12);
  if (months.length === 0) return null;
  const ds = data.disciplines;
  const W = 800, H = 220, P = 40;
  const max = Math.max(...months.map((m) => m.totalPhp), 1);
  const bw = Math.min(70, ((W - 2 * P) / months.length) * 0.6);
  const cx = (i: number) => P + ((i + 0.5) * (W - 2 * P)) / months.length;
  const h = (v: number) => (Math.max(0, v) / max) * (H - 50);
  const used = ds.filter((d) => months.some((m) => m.byDiscipline.has(d.id)));
  return (
    <section className="card">
      <h3 className="exp-h">Monthly trend by discipline</h3>
      <div className="exp-legend">
        {used.map((d) => (
          <span key={d.id}>
            <Dot color={colorOf(discIndex(ds, d.id))} /> {d.name}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="exp-chart" role="img" aria-label="Monthly spend by discipline">
        <line x1={P} x2={W - P} y1={H - 24} y2={H - 24} className="exp-grid" />
        {months.map((m, i) => {
          let base = H - 24;
          return (
            <g key={m.month}>
              {ds.map((d) => {
                const v = m.byDiscipline.get(d.id) ?? 0;
                if (v <= 0) return null;
                base -= h(v);
                return (
                  <rect key={d.id} x={cx(i) - bw / 2} y={base} width={bw} height={h(v)} fill={colorOf(discIndex(ds, d.id))}>
                    <title>
                      {d.name}: {peso2(v)}
                    </title>
                  </rect>
                );
              })}
              <text x={cx(i)} y={base - 4} textAnchor="middle" className="exp-axis">
                {short(m.totalPhp)}
              </text>
              <text x={cx(i)} y={H - 8} textAnchor="middle" className="exp-axis">
                {new Date(`${m.month}-01T00:00:00Z`).toLocaleString('en-PH', { month: 'short', timeZone: 'UTC' })} {m.month.slice(2, 4)}
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

function Donut({ data, summary, budgetPhp }: { data: ExpenseData; summary: SummaryRow[]; budgetPhp: number }) {
  const ds = data.disciplines;
  const rows = summary.filter((r) => r.spentPhp > 0);
  const total = rows.reduce((s, r) => s + r.spentPhp, 0);
  if (total <= 0) return null;
  const R = 70, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <section className="card">
      <h3 className="exp-h">Spend by discipline</h3>
      <div className="exp-donut">
        <svg viewBox="0 0 200 200" width="180" height="180" role="img" aria-label="Spend by discipline">
          <circle cx="100" cy="100" r={R} fill="none" stroke="var(--line)" strokeWidth="24" />
          {rows.map((r) => {
            const len = (r.spentPhp / total) * C;
            const el = (
              <circle
                key={r.disciplineId}
                cx="100"
                cy="100"
                r={R}
                fill="none"
                stroke={colorOf(discIndex(ds, r.disciplineId))}
                strokeWidth="24"
                strokeDasharray={`${len} ${C - len}`}
                strokeDashoffset={-off}
                transform="rotate(-90 100 100)"
              />
            );
            off += len;
            return el;
          })}
          <text x="100" y="100" textAnchor="middle" className="exp-donut-big">
            {budgetPhp > 0 ? pctText(total / budgetPhp) : '–'}
          </text>
          <text x="100" y="120" textAnchor="middle" className="exp-axis">
            of budget
          </text>
        </svg>
        <div className="exp-donut-list">
          {rows.map((r) => (
            <div key={r.disciplineId} className="row-between">
              <span>
                <Dot color={colorOf(discIndex(ds, r.disciplineId))} /> {r.name}
              </span>
              <span>
                {peso(r.spentPhp)} <span className="muted">{pctText(r.spentPhp / total)}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function ReceiptPhoto({ db, path }: { db: SupabaseClient; path: string | null }) {
  if (!path) return <span className="muted">–</span>;
  return (
    <button
      className="ghost small"
      title="Open the receipt photo"
      onClick={() =>
        void receiptLinks(db, path).then((urls) => {
          for (const u of urls) window.open(u, '_blank', 'noopener');
        })
      }
    >
      📷
    </button>
  );
}

function ReceiptTable({ data, limit, db, onDelete }: { data: ExpenseData; limit?: number; db?: SupabaseClient; onDelete?: (r: Receipt) => void }) {
  const ds = data.disciplines;
  const rows = [...data.receipts].sort((a, b) => receiptDay(b).localeCompare(receiptDay(a))).slice(0, limit ?? 1e9);
  const items = (id: string) => data.items.filter((i) => i.receiptId === id);
  if (rows.length === 0) return <p className="muted">No receipts yet. Use Scan receipt.</p>;
  return (
    <div className="table-wrap">
      <table className="sales-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Supplier</th>
            <th>Discipline</th>
            <th>DR / receipt no.</th>
            <th className="num">Items</th>
            <th className="num">Total</th>
            <th>By</th>
            <th>Status</th>
            {onDelete && <th />}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const its = items(r.id);
            const sum = its.reduce((s, i) => s + i.amountPhp, 0);
            const main = [...new Set(its.map((i) => i.disciplineId))];
            return (
              <tr key={r.id}>
                <td>{receiptDay(r)}</td>
                <td>{supplierName(r)}</td>
                <td>
                  {main[0] && <Dot color={colorOf(discIndex(ds, main[0]))} />} {discName(ds, main[0] ?? null)}
                  {main.length > 1 && <span className="muted small"> +{main.length - 1}</span>}
                </td>
                <td>{r.docNo ?? '–'}</td>
                <td className="num">{its.length}</td>
                <td className="num">{peso2(sum)}</td>
                <td>{r.submittedBy ?? '–'}</td>
                <td>
                  <span className={`exp-badge ${r.noReceipt ? 'watch' : 'on-track'}`}>{r.noReceipt ? 'No receipt' : 'Logged'}</span>
                </td>
                {onDelete && db && (
                  <td className="row">
                    <ReceiptPhoto db={db} path={r.imagePath} />
                    <button className="ghost small danger" title="Delete this receipt (its amounts go back to the budget)" onClick={() => onDelete(r)}>
                      ✕
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ---------------------------------------------------------------- scan and no-receipt entry
interface DraftLine {
  key: number;
  description: string;
  disciplineId: string;
  subScope: string;
  unit: string;
  qty: string;
  unitPrice: string;
  amount: string;
  assignedBy: AssignedBy;
}
let lineKey = 1;
const blankLine = (ds: Discipline[]): DraftLine => ({
  key: lineKey++,
  description: '',
  disciplineId: ds.find((d) => d.active)?.id ?? '',
  subScope: '',
  unit: 'pcs',
  qty: '1',
  unitPrice: '',
  amount: '',
  assignedBy: 'manual',
});

function ScanReceipt(props: Common & { companyId: string; clientId: string; userName: string; done: () => void }) {
  const { db, data, setErr, companyId, clientId } = props;
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [read, setRead] = useState<{ result: ReadResult | null; paths: string[]; manual: string | null } | null>(null);

  const scan = async () => {
    setBusy(true);
    try {
      const paths = await uploadReceipt(db, companyId, clientId, files);
      const { read: result, manual } = await readReceipt(db, clientId, paths);
      setRead({ result, paths, manual });
      setErr(null);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (read) {
    return (
      <>
        {read.manual && <div className="banner warn">{read.manual} The photo is saved; enter the items below.</div>}
        {read.result?.readability_issues.length ? <div className="banner warn">Check: {read.result.readability_issues.join(' · ')}</div> : null}
        <ReceiptForm {...props} read={read.result} imagePaths={read.paths} noReceipt={false} cancel={() => setRead(null)} />
      </>
    );
  }
  return (
    <section className="card">
      <h3 className="exp-h">Scan receipt</h3>
      <p className="muted">Take a photo of the receipt (up to 4 photos or one PDF). The app reads every item and puts it under its discipline; you check, then save.</p>
      <input type="file" accept="image/*,application/pdf" capture="environment" multiple onChange={(e) => setFiles([...(e.target.files ?? [])])} />
      {files.length > 0 && <p className="small">{files.map((f) => f.name).join(', ')}</p>}
      <div className="row">
        <button className="primary" disabled={busy || files.length === 0} onClick={() => void scan()}>
          {busy ? 'Reading the receipt…' : 'Scan and read'}
        </button>
      </div>
      <p className="muted small">
        {data.disciplines.length} disciplines · items are matched by remembered items first, then keywords, then the reader's suggestion.
      </p>
    </section>
  );
}

function ReceiptForm({
  db,
  data,
  reload,
  setErr,
  clientId,
  userName,
  noReceipt,
  read,
  imagePaths,
  cancel,
  done,
}: Common & {
  clientId: string;
  userName: string;
  noReceipt: boolean;
  read?: ReadResult | null;
  imagePaths?: string[];
  cancel?: () => void;
  done: () => void;
}) {
  const ds = data.disciplines;
  const active = ds.filter((d) => d.active);
  const today = manilaToday();
  const initialLines = useMemo<DraftLine[]>(() => {
    if (!read?.items.length) return [blankLine(ds)];
    return read.items.map((l) => {
      const a = assignDiscipline(l.description, ds, data.learned, l.discipline);
      return {
        key: lineKey++,
        description: l.description,
        disciplineId: a.disciplineId ?? '',
        subScope: '',
        unit: l.unit ?? '',
        qty: l.qty == null ? '' : String(l.qty),
        unitPrice: l.unit_price_php == null ? '' : String(l.unit_price_php),
        amount: String(l.amount_php),
        assignedBy: a.by,
      };
    });
  }, [read, ds, data.learned]);
  const [lines, setLines] = useState<DraftLine[]>(initialLines);
  const [h, setH] = useState({
    supplier: read?.supplier ?? '',
    tin: read?.supplier_tin ?? '',
    docNo: read?.doc_no ?? '',
    docDate: read?.doc_date ?? today,
    vat: read?.vat_php == null ? '' : String(read.vat_php),
    total: read?.total_php == null ? '' : String(read.total_php),
    receivedOn: today,
    receivedBy: '',
    submittedBy: userName,
    note: '',
  });
  const [busy, setBusy] = useState(false);

  const amountOf = (l: DraftLine) => numOr(l.amount) ?? round2((numOr(l.qty) ?? 0) * (numOr(l.unitPrice) ?? 0));
  const subtotal = round2(lines.reduce((s, l) => s + amountOf(l), 0));
  const vat = numOr(h.vat) ?? 0;
  const total = noReceipt ? subtotal : numOr(h.total);
  const warnings = receiptWarnings({ supplier: h.supplier || null, docNo: h.docNo || null, totalPhp: total }, lines.map((l) => ({ amountPhp: amountOf(l) })), data.receipts);
  const suppliers = [...new Set(data.receipts.map(supplierName))].sort();

  const set = (key: number, patch: Partial<DraftLine>) => setLines((xs) => xs.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = async () => {
    const good = lines.filter((l) => l.description.trim() && l.disciplineId);
    if (!good.length) return setErr('Add at least one item with a description and a discipline.');
    if (noReceipt && !h.supplier.trim()) return setErr('Enter the supplier.');
    if (!h.submittedBy.trim()) return setErr('Enter who submits this.');
    setBusy(true);
    try {
      const items: ItemInput[] = good.map((l) => ({
        disciplineId: l.disciplineId,
        description: l.description,
        subScope: l.subScope || null,
        unit: l.unit || null,
        qty: numOr(l.qty),
        unitPricePhp: numOr(l.unitPrice),
        amountPhp: amountOf(l),
        assignedBy: l.assignedBy,
      }));
      await saveReceipt(
        db,
        clientId,
        {
          supplier: h.supplier.trim() || null,
          supplierTin: h.tin.trim() || null,
          docNo: h.docNo.trim() || null,
          docDate: h.docDate || null,
          totalPhp: total,
          vatPhp: numOr(h.vat),
          imagePath: imagePaths?.length ? imagePaths.join('|') : null,
          note: h.note.trim() || null,
          noReceipt,
          receivedOn: h.receivedOn || null,
          receivedBy: h.receivedBy.trim() || null,
          submittedBy: h.submittedBy.trim(),
          ocr: read ?? null,
        },
        items,
      );
      setErr(null);
      reload();
      done();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card">
      <h3 className="exp-h">{noReceipt ? 'No receipt entry' : 'Check the receipt'}</h3>
      {noReceipt && <p className="muted">Reconstruct a lost receipt or record an expense with no receipt (wages, fares).</p>}
      <div className="exp-form">
        <label>
          Supplier{noReceipt && ' *'}
          <input list="exp-suppliers" value={h.supplier} onChange={(e) => setH({ ...h, supplier: e.target.value })} placeholder="Select or type supplier" />
          <datalist id="exp-suppliers">
            {suppliers.map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </label>
        <label>
          Receipt / DR no. <span className="muted small">(optional)</span>
          <input value={h.docNo} onChange={(e) => setH({ ...h, docNo: e.target.value })} placeholder="Leave blank if none" />
        </label>
        <label>
          Purchase date *
          <input type="date" value={h.docDate} onChange={(e) => setH({ ...h, docDate: e.target.value })} />
        </label>
        <label>
          VAT amount <span className="muted small">(optional)</span>
          <input inputMode="decimal" value={h.vat} onChange={(e) => setH({ ...h, vat: e.target.value })} placeholder="0" />
        </label>
        {!noReceipt && (
          <>
            <label>
              Supplier TIN
              <input value={h.tin} onChange={(e) => setH({ ...h, tin: e.target.value })} />
            </label>
            <label>
              Receipt total
              <input inputMode="decimal" value={h.total} onChange={(e) => setH({ ...h, total: e.target.value })} />
            </label>
          </>
        )}
        <label>
          Date received
          <input type="date" value={h.receivedOn} onChange={(e) => setH({ ...h, receivedOn: e.target.value })} />
        </label>
        <label>
          Submitted by *
          <input value={h.submittedBy} onChange={(e) => setH({ ...h, submittedBy: e.target.value })} />
        </label>
        <label>
          Received by
          <input value={h.receivedBy} onChange={(e) => setH({ ...h, receivedBy: e.target.value })} placeholder="Who received on site" />
        </label>
      </div>

      <div className="row-between">
        <h4>Line items</h4>
        <button className="ghost small" onClick={() => setLines((xs) => [...xs, blankLine(ds)])}>
          + Add line
        </button>
      </div>
      <div className="table-wrap">
        <table className="sales-table exp-lines">
          <thead>
            <tr>
              <th>#</th>
              <th>Description</th>
              <th>Discipline</th>
              <th>Sub-scope</th>
              <th>Unit</th>
              <th className="num">Qty</th>
              <th className="num">Unit price</th>
              <th className="num">Total</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => {
              const d = ds.find((x) => x.id === l.disciplineId);
              return (
                <tr key={l.key}>
                  <td>{i + 1}</td>
                  <td>
                    <input value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} placeholder="Item description" />
                  </td>
                  <td>
                    <select value={l.disciplineId} onChange={(e) => set(l.key, { disciplineId: e.target.value, assignedBy: 'manual', subScope: '' })}>
                      <option value="">— pick —</option>
                      {active.map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                    {l.assignedBy !== 'manual' && <div className="muted small">{AUTO_TEXT[l.assignedBy]}</div>}
                  </td>
                  <td>
                    <input list={`exp-sub-${l.key}`} value={l.subScope} onChange={(e) => set(l.key, { subScope: e.target.value })} placeholder="Sub-scope" />
                    <datalist id={`exp-sub-${l.key}`}>
                      {(d?.subscopes ?? []).map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </td>
                  <td>
                    <input className="exp-narrow" value={l.unit} onChange={(e) => set(l.key, { unit: e.target.value })} />
                  </td>
                  <td>
                    <input className="exp-narrow num" inputMode="decimal" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value, amount: '' })} />
                  </td>
                  <td>
                    <input className="exp-narrow num" inputMode="decimal" value={l.unitPrice} onChange={(e) => set(l.key, { unitPrice: e.target.value, amount: '' })} />
                  </td>
                  <td>
                    <input className="exp-narrow num" inputMode="decimal" value={l.amount === '' ? String(amountOf(l) || '') : l.amount} onChange={(e) => set(l.key, { amount: e.target.value })} />
                  </td>
                  <td>
                    <button className="ghost small" title="Remove line" onClick={() => setLines((xs) => (xs.length > 1 ? xs.filter((x) => x.key !== l.key) : [blankLine(ds)]))}>
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="row-between exp-totals">
        <textarea value={h.note} onChange={(e) => setH({ ...h, note: e.target.value })} placeholder={noReceipt ? 'Notes (optional), e.g. why there is no receipt' : 'Notes (optional)'} rows={2} />
        <div className="totals">
          <div className="row-between">
            <span>Sub-total</span>
            <strong>{peso2(subtotal)}</strong>
          </div>
          <div className="row-between">
            <span>VAT (included)</span>
            <span>{peso2(vat)}</span>
          </div>
          <div className="row-between">
            <span>Total</span>
            <strong>{peso2(total ?? subtotal)}</strong>
          </div>
        </div>
      </div>
      {warnings.map((w) => (
        <div key={w} className="banner warn">
          {w}
        </div>
      ))}
      <div className="row">
        {cancel ? (
          <button className="ghost" disabled={busy} onClick={cancel}>
            Back
          </button>
        ) : (
          <button className="ghost" disabled={busy} onClick={() => setLines([blankLine(ds)])}>
            Clear
          </button>
        )}
        <button className="primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save receipt'}
        </button>
      </div>
    </section>
  );
}

const AUTO_TEXT: Record<AssignedBy, string> = {
  learned: 'auto: remembered item',
  keyword: 'auto: keyword',
  ai: 'auto: reader suggestion',
  fallback: 'auto: no match, check',
  manual: '',
};

// ---------------------------------------------------------------- full log
function LineItems({ db, data, reload, setErr, supplier, setSupplier }: Common & { supplier: string | null; setSupplier: (s: string | null) => void }) {
  const ds = data.disciplines;
  const [search, setSearch] = useState('');
  const [disc, setDisc] = useState<string | null>(null);
  const [range, setRange] = useState<'all' | '7' | '30' | 'month' | 'custom'>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const today = manilaToday();
  const daysAgo = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
  const f = {
    search,
    disciplineId: disc,
    supplier,
    from: range === '7' ? daysAgo(6) : range === '30' ? daysAgo(29) : range === 'month' ? `${today.slice(0, 7)}-01` : range === 'custom' ? from || null : null,
    to: range === 'custom' ? to || null : null,
  };
  const rows = filterItems(data.items, data.receipts, f);
  const shown = rows.slice(0, 300);
  const suppliers = [...new Set(data.receipts.map(supplierName))].sort();

  const run = async (fn: () => Promise<void>) => {
    try {
      await fn();
      setErr(null);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const exportCsv = () =>
    downloadCsv(`line-items-${today}.csv`, [
      ['Date', 'Discipline', 'Sub-scope', 'Supplier', 'DR / receipt no.', 'Description', 'Unit', 'Qty', 'Unit price', 'Total', 'By'],
      ...rows.map(({ item, receipt }) => [
        receiptDay(receipt),
        discName(ds, item.disciplineId),
        item.subScope,
        supplierName(receipt),
        receipt.docNo,
        item.description,
        item.unit,
        item.qty,
        item.unitPricePhp,
        item.amountPhp,
        receipt.submittedBy,
      ]),
    ]);

  return (
    <section className="card">
      <h3 className="exp-h">Full log — line items</h3>
      <p className="muted small">
        {data.items.length} items from {data.receipts.length} receipts{rows.length > 300 ? ' · showing latest 300' : ''}
      </p>
      <div className="exp-filters">
        <input placeholder="Search item, supplier, DR…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={range} onChange={(e) => setRange(e.target.value as typeof range)} aria-label="Date range">
          <option value="all">All time</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
          <option value="month">This month</option>
          <option value="custom">Custom dates</option>
        </select>
        {range === 'custom' && (
          <span className="row">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /> to <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </span>
        )}
        <select value={disc ?? ''} onChange={(e) => setDisc(e.target.value || null)} aria-label="Discipline">
          <option value="">All disciplines</option>
          {ds.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}
            </option>
          ))}
        </select>
        <select value={supplier ?? ''} onChange={(e) => setSupplier(e.target.value || null)} aria-label="Supplier">
          <option value="">All suppliers</option>
          {suppliers.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button className="primary" onClick={exportCsv}>
          Export CSV
        </button>
      </div>
      <div className="table-wrap">
        <table className="sales-table exp-lines">
          <thead>
            <tr>
              <th>Date</th>
              <th>Discipline</th>
              <th>Sub-scope</th>
              <th>Supplier</th>
              <th>DR no.</th>
              <th>Item description</th>
              <th>Unit</th>
              <th className="num">Qty</th>
              <th className="num">Unit price</th>
              <th className="num">Total</th>
              <th>By</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {shown.map(({ item, receipt }, i) => {
              const first = i === 0 || shown[i - 1]!.receipt.id !== receipt.id;
              const d = ds.find((x) => x.id === item.disciplineId);
              return (
                <tr key={item.id} className={first ? 'exp-first' : ''}>
                  <td>{receiptDay(receipt)}</td>
                  <td>
                    <Dot color={colorOf(discIndex(ds, item.disciplineId))} />{' '}
                    <select value={item.disciplineId} onChange={(e) => void run(() => updateItem(db, item.id, { disciplineId: e.target.value }))} aria-label="Discipline">
                      {ds.map((x) => (
                        <option key={x.id} value={x.id} disabled={!x.active && x.id !== item.disciplineId}>
                          {x.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select value={item.subScope ?? ''} onChange={(e) => void run(() => updateItem(db, item.id, { subScope: e.target.value || null }))} aria-label="Sub-scope">
                      <option value="">—</option>
                      {[...new Set([...(d?.subscopes ?? []), ...(item.subScope ? [item.subScope] : [])])].map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>{supplierName(receipt)}</td>
                  <td>{receipt.docNo ?? '–'}</td>
                  <td>{item.description}</td>
                  <td>{item.unit ?? ''}</td>
                  <td className="num">{item.qty ?? ''}</td>
                  <td className="num">{item.unitPricePhp == null ? '' : peso2(item.unitPricePhp)}</td>
                  <td className="num">{peso2(item.amountPhp)}</td>
                  <td>{receipt.submittedBy ?? ''}</td>
                  <td className="row">
                    {first && <ReceiptPhoto db={db} path={receipt.imagePath} />}
                    <button
                      className="ghost small danger"
                      title="Delete this item (its amount goes back to the budget)"
                      onClick={() => {
                        const only = data.items.filter((x) => x.receiptId === receipt.id).length === 1;
                        if (window.confirm(only ? 'Delete this item and its receipt?' : 'Delete this item?'))
                          void run(() => (only ? deleteReceipt(db, receipt) : deleteItem(db, item.id)));
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              );
            })}
            {shown.length === 0 && (
              <tr>
                <td colSpan={12} className="muted">
                  No items match.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <h4>Receipts</h4>
      <ReceiptTable
        data={data}
        db={db}
        onDelete={(r) => {
          if (window.confirm(`Delete the receipt from ${supplierName(r)} and all its items?`)) void run(() => deleteReceipt(db, r));
        }}
      />
    </section>
  );
}

// ---------------------------------------------------------------- suppliers
function Suppliers({ data, viewItems }: Common & { viewItems: (supplier: string) => void }) {
  const ds = data.disciplines;
  const [search, setSearch] = useState('');
  const [disc, setDisc] = useState<string | null>(null);
  const [sort, setSort] = useState<'total' | 'deliveries' | 'name' | 'last'>('total');
  const all = supplierSummary(data.items, data.receipts);
  const total = all.reduce((s, r) => s + r.totalPhp, 0);
  const q = search.trim().toLowerCase();
  const rows = all
    .filter((r) => (!disc || r.mainDisciplineId === disc) && (!q || r.supplier.toLowerCase().includes(q) || (r.lastDocNo ?? '').toLowerCase().includes(q)))
    .sort((a, b) =>
      sort === 'deliveries' ? b.deliveries - a.deliveries : sort === 'name' ? a.supplier.localeCompare(b.supplier) : sort === 'last' ? b.lastDay.localeCompare(a.lastDay) : b.totalPhp - a.totalPhp,
    );
  const top = all[0];
  return (
    <>
      <div className="exp-kpis">
        <Tile label="Suppliers" value={String(all.length)} />
        <Tile label="Total spend" value={peso2(total)} />
        <Tile label="Deliveries" value={String(data.receipts.length)} />
        <div className="card exp-tile">
          <small className="muted">Top supplier</small>
          <strong>{top?.supplier ?? '–'}</strong>
          {top && (
            <small className="muted">
              {peso2(top.totalPhp)} · {pctText(top.share)} of spend
            </small>
          )}
        </div>
      </div>
      <section className="card">
        <div className="exp-filters">
          <input placeholder="Search supplier or DR…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select value={disc ?? ''} onChange={(e) => setDisc(e.target.value || null)} aria-label="Discipline">
            <option value="">All disciplines</option>
            {ds.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort">
            <option value="total">Total spend</option>
            <option value="deliveries">Deliveries</option>
            <option value="last">Last delivery</option>
            <option value="name">Name</option>
          </select>
          <button
            className="primary"
            onClick={() =>
              downloadCsv(`suppliers-${manilaToday()}.csv`, [
                ['Supplier', 'Line items', 'Since', 'Main discipline', 'Deliveries', 'Total spend', 'Share %', 'Avg per delivery', 'Last delivery', 'Last DR no.'],
                ...rows.map((r) => [r.supplier, r.lineItems, r.since, discName(ds, r.mainDisciplineId), r.deliveries, r.totalPhp, round2(r.share * 100), r.avgPhp, r.lastDay, r.lastDocNo]),
              ])
            }
          >
            Export CSV
          </button>
        </div>
        <h3 className="exp-h">Supplier spend summary</h3>
        <div className="table-wrap">
          <table className="sales-table">
            <thead>
              <tr>
                <th>Supplier</th>
                <th>Main discipline</th>
                <th className="num">Deliveries</th>
                <th className="num">Total spend</th>
                <th>Share</th>
                <th className="num">Avg / delivery</th>
                <th>Last delivery</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.supplier}>
                  <td>
                    <strong>{r.supplier}</strong>
                    <div className="muted small">
                      {r.lineItems} line item{r.lineItems === 1 ? '' : 's'} · since {r.since}
                    </div>
                  </td>
                  <td>
                    {r.mainDisciplineId && <Dot color={colorOf(discIndex(ds, r.mainDisciplineId))} />} {discName(ds, r.mainDisciplineId)}
                    {r.otherDisciplines > 0 && <div className="muted small">+{r.otherDisciplines} other</div>}
                  </td>
                  <td className="num">{r.deliveries}</td>
                  <td className="num">{peso2(r.totalPhp)}</td>
                  <td>
                    <div className="small">{(r.share * 100).toFixed(1)}%</div>
                    <div className="exp-bar thin">
                      <div style={{ width: `${r.share * 100}%`, background: 'var(--accent)' }} />
                    </div>
                  </td>
                  <td className="num">{peso2(r.avgPhp)}</td>
                  <td>
                    {r.lastDay}
                    <div className="muted small">{r.lastDocNo ?? ''}</div>
                  </td>
                  <td>
                    <button className="ghost small" onClick={() => viewItems(r.supplier)}>
                      View items
                    </button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted">
                    No suppliers yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- budget and plan
function Budget({ db, data, reload, setErr, clientId, summary }: Common & { clientId: string; summary: SummaryRow[] }) {
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(summary.map((r) => [r.disciplineId, r.budgetPhp ? String(r.budgetPhp) : ''])));
  const [plan, setPlan] = useState({ start: data.plan?.startDate ?? '', finish: data.plan?.finishDate ?? '' });
  const [contract, setContract] = useState(data.plan?.contractPhp != null ? String(data.plan.contractPhp) : '');
  const [busy, setBusy] = useState(false);
  const [showLines, setShowLines] = useState(false);
  const total = round2(Object.values(vals).reduce((s, v) => s + (numOr(v) ?? 0), 0));
  const cap = data.cap;
  // A typed contract amount counts only when no quotation is approved or signed.
  const typed = cap && (cap.source === 'none' || cap.source === 'manual');
  const capPhp = !cap ? null : typed ? numOr(contract) : cap.capPhp;
  const over = capPhp != null && total > capPhp + 0.005;
  const needsCap = !!cap && capPhp == null && total > 0;
  const fromQuote = useMemo(() => (data.quote ? budgetFromQuote(data.quote, data.disciplines, data.learned) : null), [data.quote, data.disciplines, data.learned]);
  const fill = () => {
    if (!fromQuote) return;
    setVals(Object.fromEntries(summary.map((r) => [r.disciplineId, fromQuote.byDiscipline[r.disciplineId] ? String(fromQuote.byDiscipline[r.disciplineId]) : ''])));
    setShowLines(true);
  };
  const save = async () => {
    if (plan.start && plan.finish && plan.finish < plan.start) return setErr('The finish date is before the start date.');
    if (over) return setErr(`The budget is more than the approved quotation by ${peso2(total - (capPhp ?? 0))}. Lower some disciplines.`);
    if (needsCap) return setErr('Set the approved quotation first: approve this project\'s quote, or type the approved contract amount.');
    setBusy(true);
    try {
      const budgets = summary.map((r) => ({ disciplineId: r.disciplineId, budgetPhp: numOr(vals[r.disciplineId] ?? '') ?? 0 }));
      const p = { startDate: plan.start || null, finishDate: plan.finish || null, ...(typed ? { contractPhp: numOr(contract) } : {}) };
      // Raise the contract before the budgets, lower it after them, so each save stays within the cap.
      const lowering = typed && (numOr(contract) ?? 0) < (data.plan?.contractPhp ?? 0);
      if (lowering) {
        await saveBudgets(db, clientId, budgets);
        await savePlan(db, clientId, p);
      } else {
        await savePlan(db, clientId, p);
        await saveBudgets(db, clientId, budgets);
      }
      setErr(null);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const sourceText =
    cap?.source === 'signed'
      ? `Signed by the client online${cap.quoteNo ? ` (quote ${cap.quoteNo})` : ''}${cap.setAt ? `, ${cap.setAt.slice(0, 10)}` : ''}`
      : cap?.source === 'approved'
        ? `Approved quote${cap.quoteNo ? ` ${cap.quoteNo}` : ''}${cap.setAt ? `, ${cap.setAt.slice(0, 10)}` : ''}`
        : null;
  return (
    <section className="card">
      <h3 className="exp-h">Project budget</h3>
      <p className="muted">
        Enter this project's budget for each discipline. The total can't be more than the approved quotation. Every project has its own budget; changes are logged.
      </p>
      {cap && (
        <div className={`exp-cap ${over || needsCap ? 'exp-cap-over' : ''}`}>
          <div>
            <div className="muted">Approved quotation</div>
            {typed ? (
              <label>
                <span className="muted">No approved quote in the app. Type the approved contract amount (₱):</span>
                <input className="num" inputMode="decimal" value={contract} onChange={(e) => setContract(e.target.value)} placeholder="0" aria-label="Approved contract amount" />
              </label>
            ) : (
              <>
                <strong>{peso2(capPhp ?? 0)}</strong> <span className="muted">{sourceText}</span>
              </>
            )}
          </div>
          <div>
            <div className="muted">Budget</div>
            <strong>{peso2(total)}</strong>
          </div>
          <div>
            <div className="muted">{over ? 'Over the quotation' : 'Not in the budget (overhead, profit, VAT)'}</div>
            <strong className={over ? 'fail-text' : ''}>{capPhp == null ? '–' : peso2(Math.abs(capPhp - total))}</strong>
          </div>
          {fromQuote && fromQuote.totalPhp > 0 && (
            <div>
              <button type="button" onClick={fill}>
                Fill from the quotation ({peso2(fromQuote.totalPhp)} cost)
              </button>
            </div>
          )}
        </div>
      )}
      {showLines && fromQuote && (
        <details open className="exp-quote-lines">
          <summary>Where each quotation line went</summary>
          <table className="sales-table">
            <tbody>
              {fromQuote.lines.map((l, i) => (
                <tr key={i}>
                  <td>{l.label}</td>
                  <td>
                    <Dot color={colorOf(discIndex(data.disciplines, l.disciplineId))} /> {discName(data.disciplines, l.disciplineId)}
                  </td>
                  <td className="num">{peso2(l.amountPhp)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">Change any amount above before saving. To send a line to another discipline every time, add its words to that discipline's keywords.</p>
        </details>
      )}
      <div className="table-wrap">
        <table className="sales-table">
          <thead>
            <tr>
              <th>Discipline</th>
              <th className="num">Budget (₱)</th>
              <th className="num">Spent</th>
              <th className="num">Remaining</th>
            </tr>
          </thead>
          <tbody>
            {summary.map((r) => {
              const b = numOr(vals[r.disciplineId] ?? '') ?? 0;
              return (
                <tr key={r.disciplineId}>
                  <td>
                    <Dot color={colorOf(discIndex(data.disciplines, r.disciplineId))} /> {r.name}
                  </td>
                  <td className="num">
                    <input
                      className="num"
                      inputMode="decimal"
                      value={vals[r.disciplineId] ?? ''}
                      onChange={(e) => setVals({ ...vals, [r.disciplineId]: e.target.value })}
                      placeholder="0"
                      aria-label={`${r.name} budget`}
                    />
                  </td>
                  <td className="num">{peso2(r.spentPhp)}</td>
                  <td className={`num ${b - r.spentPhp < 0 ? 'fail-text' : ''}`}>{peso2(b - r.spentPhp)}</td>
                </tr>
              );
            })}
            <tr>
              <th>Total project budget</th>
              <th className={`num ${over ? 'fail-text' : ''}`}>{peso2(total)}</th>
              <th className="num">{peso2(summary.reduce((s, r) => s + r.spentPhp, 0))}</th>
              <th className="num">{peso2(total - summary.reduce((s, r) => s + r.spentPhp, 0))}</th>
            </tr>
          </tbody>
        </table>
      </div>
      {over && <p className="fail-text">The budget is {peso2(total - (capPhp ?? 0))} more than the approved quotation. Lower some disciplines to save.</p>}
      <h4>Schedule (for the forecast)</h4>
      <div className="row">
        <label>
          Planned start
          <input type="date" value={plan.start} onChange={(e) => setPlan({ ...plan, start: e.target.value })} />
        </label>
        <label>
          Planned finish
          <input type="date" value={plan.finish} onChange={(e) => setPlan({ ...plan, finish: e.target.value })} />
        </label>
      </div>
      <button className="primary" disabled={busy || over || needsCap} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save budget'}
      </button>
    </section>
  );
}

// ---------------------------------------------------------------- disciplines
function Disciplines({ db, data, reload, setErr }: Common) {
  const [rows, setRows] = useState(() => data.disciplines.map((d) => ({ ...d, kw: d.keywords.join(', '), sub: d.subscopes.join(', ') })));
  const [busy, setBusy] = useState(false);
  const list = (t: string) => t.split(',').map((x) => x.trim()).filter(Boolean);
  const save = async () => {
    setBusy(true);
    try {
      for (const [i, r] of rows.entries()) {
        if (!r.name.trim()) continue;
        await saveDiscipline(db, { id: r.id.startsWith('new-') ? null : r.id, name: r.name, sort: i + 1, keywords: list(r.kw), subscopes: list(r.sub), active: r.active });
      }
      setErr(null);
      reload();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const move = (i: number, by: number) =>
    setRows((xs) => {
      const j = i + by;
      if (j < 0 || j >= xs.length) return xs;
      const c = [...xs];
      [c[i], c[j]] = [c[j]!, c[i]!];
      return c;
    });
  return (
    <section className="card">
      <h3 className="exp-h">Disciplines</h3>
      <p className="muted">
        Your list is a guide: rename, add, hide or reorder. Keywords put receipt items here automatically; when you move an item, the app remembers it. A discipline with items can be hidden but not removed.
      </p>
      <div className="table-wrap">
        <table className="sales-table exp-lines">
          <thead>
            <tr>
              <th />
              <th>Name</th>
              <th>Keywords (comma-separated)</th>
              <th>Sub-scopes</th>
              <th>Shown</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id}>
                <td className="row">
                  <button className="ghost small" onClick={() => move(i, -1)} aria-label="Move up">
                    ↑
                  </button>
                  <button className="ghost small" onClick={() => move(i, 1)} aria-label="Move down">
                    ↓
                  </button>
                </td>
                <td>
                  <input value={r.name} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, name: e.target.value } : x)))} />
                </td>
                <td>
                  <input value={r.kw} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, kw: e.target.value } : x)))} />
                </td>
                <td>
                  <input value={r.sub} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, sub: e.target.value } : x)))} />
                </td>
                <td>
                  <input type="checkbox" checked={r.active} onChange={(e) => setRows(rows.map((x) => (x.id === r.id ? { ...x, active: e.target.checked } : x)))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="row">
        <button
          className="ghost"
          onClick={() => setRows([...rows, { id: `new-${Date.now()}`, name: '', sort: rows.length + 1, keywords: [], subscopes: [], active: true, kw: '', sub: '' }])}
        >
          + Add discipline
        </button>
        <button className="primary" disabled={busy} onClick={() => void save()}>
          {busy ? 'Saving…' : 'Save disciplines'}
        </button>
      </div>
    </section>
  );
}

export type { ExpenseItem };
