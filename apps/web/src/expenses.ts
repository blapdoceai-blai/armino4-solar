/**
 * Solar Construction Expenses Tracker (doc 09 Rev C, migration 74).
 * Each installation project has its own budget per discipline. Every receipt item goes to a discipline
 * and its amount is deducted from that discipline's budget. Pure functions only: assignment of items to
 * disciplines, budget vs actual, cost-to-complete forecast and the chart series of the dashboard.
 */

export interface Discipline {
  id: string;
  name: string;
  sort: number;
  keywords: string[];
  subscopes: string[];
  active: boolean;
}

export type AssignedBy = 'learned' | 'keyword' | 'ai' | 'fallback' | 'manual';

export interface SummaryRow {
  disciplineId: string;
  name: string;
  sort: number;
  budgetPhp: number;
  spentPhp: number;
}

export interface ExpenseItem {
  id: string;
  receiptId: string;
  disciplineId: string;
  description: string;
  subScope: string | null;
  unit: string | null;
  qty: number | null;
  unitPricePhp: number | null;
  amountPhp: number;
  assignedBy: AssignedBy;
}

export interface Receipt {
  id: string;
  supplier: string | null;
  docNo: string | null;
  docDate: string | null; // YYYY-MM-DD
  totalPhp: number | null;
  vatPhp: number | null;
  imagePath: string | null;
  createdAt: string;
  createdByName: string | null;
  noReceipt: boolean;
  receivedOn: string | null;
  receivedBy: string | null;
  submittedBy: string | null;
  note: string | null;
}

export interface Plan {
  startDate: string | null;
  finishDate: string | null;
  /** Approved contract amount typed by the owner (used only when no quote is approved or signed). */
  contractPhp?: number | null;
}

/** The most the project's budget may add up to (migration 76). */
export interface BudgetCap {
  capPhp: number | null;
  source: 'signed' | 'approved' | 'manual' | 'none';
  quoteNo: string | null;
  setAt: string | null;
  quoteId: string | null;
}

/** Same rule as public.expense_item_key in migration 74: lower case, runs of other characters → one space. */
export const itemKey = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** Default fallback discipline when nothing matches. */
export const FALLBACK = /misc/i;

/** Keyword hit: whole words of the keyword appear together in the item text. Returns the keyword length or 0. */
function hit(text: string, keyword: string): number {
  const k = itemKey(keyword);
  if (!k) return 0;
  return ` ${text} `.includes(` ${k} `) || ` ${text} `.includes(` ${k}s `) ? k.length : 0;
}

/**
 * Picks the discipline of one receipt item: (1) remembered item text, (2) the longest keyword match
 * (so "clamp meter" → Tools beats "clamp" → Accessories), (3) the AI's suggestion, (4) Miscellaneous.
 */
export function assignDiscipline(
  description: string,
  disciplines: Discipline[],
  learned: Map<string, string>,
  aiName?: string | null,
): { disciplineId: string | null; by: AssignedBy } {
  const active = disciplines.filter((d) => d.active);
  const key = itemKey(description);
  const remembered = learned.get(key);
  if (remembered && active.some((d) => d.id === remembered)) return { disciplineId: remembered, by: 'learned' };

  let best: { d: Discipline; len: number } | null = null;
  for (const d of [...active].sort((a, b) => a.sort - b.sort)) {
    for (const k of d.keywords) {
      const len = hit(key, k);
      if (len > (best?.len ?? 0)) best = { d, len };
    }
  }
  if (best) return { disciplineId: best.d.id, by: 'keyword' };

  if (aiName) {
    const ai = active.find((d) => d.name.toLowerCase() === aiName.trim().toLowerCase());
    if (ai) return { disciplineId: ai.id, by: 'ai' };
  }
  const misc = active.find((d) => FALLBACK.test(d.name)) ?? active[0];
  return { disciplineId: misc?.id ?? null, by: 'fallback' };
}

/** Warnings before saving a receipt: items vs total, and a duplicate of a saved receipt. */
export function receiptWarnings(
  r: { supplier: string | null; docNo: string | null; totalPhp: number | null },
  items: { amountPhp: number }[],
  saved: Receipt[],
): string[] {
  const w: string[] = [];
  const sum = round2(items.reduce((s, i) => s + (Number.isFinite(i.amountPhp) ? i.amountPhp : 0), 0));
  if (r.totalPhp != null && Math.abs(sum - r.totalPhp) > 1)
    w.push(`Items add up to ₱${sum.toLocaleString('en-PH')} but the receipt total is ₱${r.totalPhp.toLocaleString('en-PH')}. Check the amounts.`);
  if (r.docNo) {
    const same = (x: string | null) => itemKey(x ?? '');
    const dup = saved.find((s) => s.docNo && same(s.docNo) === same(r.docNo) && same(s.supplier) === same(r.supplier));
    if (dup) w.push(`This looks like a receipt already saved (${dup.supplier ?? 'same supplier'}, no. ${dup.docNo}).`);
  }
  return w;
}

export const round2 = (x: number) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- dashboard
export const LABOR = /lab(o|ou)r|payroll|wage/i;

export interface Kpis {
  receipts: number;
  items: number;
  materialsPhp: number;
  laborPhp: number;
  budgetPhp: number;
  remainingPhp: number;
}

export function kpis(rows: SummaryRow[], receipts: number, items: number): Kpis {
  const labor = rows.filter((r) => LABOR.test(r.name)).reduce((s, r) => s + r.spentPhp, 0);
  const spent = rows.reduce((s, r) => s + r.spentPhp, 0);
  const budget = rows.reduce((s, r) => s + r.budgetPhp, 0);
  return {
    receipts,
    items,
    materialsPhp: round2(spent - labor),
    laborPhp: round2(labor),
    budgetPhp: round2(budget),
    remainingPhp: round2(budget - spent),
  };
}

const DAY = 86400000;
const toDay = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
export const daysBetween = (a: string, b: string) => Math.round((toDay(b) - toDay(a)) / DAY);

/** Share of the planned period that has passed (0–1), or null without planned dates. */
/**
 * Day of the schedule (1 = planned start) from which the pace means something: 7 days in and a quarter of
 * the schedule gone, or the planned finish if sooner (8 Dec 2026: day 1 projected ₱1.49M over budget,
 * because solar materials are bought up front).
 */
export function readyDay(plan: Plan | null): number | null {
  if (!plan?.startDate || !plan.finishDate) return null;
  const total = daysBetween(plan.startDate, plan.finishDate) + 1;
  return Math.min(total, Math.max(7, Math.ceil(total * 0.25)));
}

const addDays = (iso: string, n: number) => new Date(toDay(iso) + n * DAY).toISOString().slice(0, 10);

export function timeShare(plan: Plan | null, today: string): number | null {
  if (!plan?.startDate || !plan.finishDate) return null;
  const total = daysBetween(plan.startDate, plan.finishDate) + 1;
  const gone = daysBetween(plan.startDate, today) + 1;
  if (gone < (readyDay(plan) ?? 0)) return null; // too early to judge the pace
  return Math.min(1, Math.max(0, gone / total));
}

export interface Forecast {
  /** Too early in the schedule to project: only `text`, `spentPhp`, `days` and `fromDate` mean anything. */
  early?: boolean;
  fromDate?: string;
  projectedPhp: number;
  /** projected − budget: negative = under budget. */
  overPhp: number;
  spentPhp: number;
  days: number;
  text: string;
}

/**
 * Cost-to-complete at the current pace: spent so far ÷ days since the start × planned days.
 * Needs the planned start and finish; before the start or with nothing spent there is no forecast.
 */
export function forecast(spentPhp: number, budgetPhp: number, plan: Plan | null, today: string): Forecast | null {
  if (!plan?.startDate || !plan.finishDate || spentPhp <= 0) return null;
  const total = daysBetween(plan.startDate, plan.finishDate) + 1;
  const gone = Math.min(total, daysBetween(plan.startDate, today) + 1);
  if (gone <= 0) return null;
  const ready = readyDay(plan) ?? total;
  if (gone < ready) {
    const fromDate = addDays(plan.startDate, ready - 1);
    return {
      early: true,
      fromDate,
      projectedPhp: 0,
      overPhp: 0,
      spentPhp: round2(spentPhp),
      days: gone,
      text: `Too early to forecast: the first days of a job carry the big purchases. The forecast starts on ${fromDate}.`,
    };
  }
  const projected = round2((spentPhp / gone) * total);
  const over = round2(projected - budgetPhp);
  const peso = (x: number) => `₱${Math.abs(x).toLocaleString('en-PH', { maximumFractionDigits: 0 })}`;
  const text =
    gone >= total
      ? over > 0
        ? `The planned period is over: spent ${peso(over)} more than the budget.`
        : `The planned period is over: finished ${peso(over)} under the budget.`
      : over > 0
        ? `At the current pace this project will finish about ${peso(over)} over budget.`
        : `At the current pace this project is on track to finish ${peso(over)} under budget.`;
  return { projectedPhp: projected, overPhp: over, spentPhp: round2(spentPhp), days: gone, text };
}

export type Status = 'on-track' | 'watch' | 'over' | 'no-budget';

/** Over: spent more than its budget. Watch: spending faster than time passes (more than 10 points ahead). */
export function disciplineStatus(budgetPhp: number, spentPhp: number, share: number | null): Status {
  if (budgetPhp <= 0) return spentPhp > 0 ? 'over' : 'no-budget';
  if (spentPhp > budgetPhp) return 'over';
  if (share != null && spentPhp / budgetPhp > share + 0.1) return 'watch';
  return 'on-track';
}

export const STATUS_TEXT: Record<Status, string> = {
  'on-track': 'ON TRACK',
  watch: 'WATCH',
  over: 'OVER BUDGET',
  'no-budget': 'NO BUDGET',
};

/** Top items of one discipline, grouped by item text: the chips under each bar. */
export function topItems(items: ExpenseItem[], disciplineId: string, n = 6): { text: string; amountPhp: number }[] {
  const by = new Map<string, { text: string; amountPhp: number }>();
  for (const i of items) {
    if (i.disciplineId !== disciplineId) continue;
    const k = itemKey(i.description);
    const g = by.get(k) ?? { text: i.description, amountPhp: 0 };
    g.amountPhp = round2(g.amountPhp + i.amountPhp);
    by.set(k, g);
  }
  return [...by.values()].sort((a, b) => b.amountPhp - a.amountPhp).slice(0, n);
}

/** Receipt date for charts: the printed date, else the day it was saved (Manila). */
export const receiptDay = (r: Receipt) => r.docDate ?? new Date(Date.parse(r.createdAt) + 8 * 3600 * 1000).toISOString().slice(0, 10);

/** Cumulative spend by day, oldest first. */
export function cumulative(receipts: Receipt[], items: ExpenseItem[]): { day: string; totalPhp: number }[] {
  const perReceipt = new Map<string, number>();
  for (const i of items) perReceipt.set(i.receiptId, (perReceipt.get(i.receiptId) ?? 0) + i.amountPhp);
  const perDay = new Map<string, number>();
  for (const r of receipts) {
    const d = receiptDay(r);
    perDay.set(d, (perDay.get(d) ?? 0) + (perReceipt.get(r.id) ?? 0));
  }
  let run = 0;
  return [...perDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, amt]) => ({ day, totalPhp: round2((run += amt)) }));
}

/** Spend per month (YYYY-MM) and discipline, oldest month first. */
export function monthly(receipts: Receipt[], items: ExpenseItem[]): { month: string; byDiscipline: Map<string, number>; totalPhp: number }[] {
  const day = new Map(receipts.map((r) => [r.id, receiptDay(r)]));
  const months = new Map<string, Map<string, number>>();
  for (const i of items) {
    const m = (day.get(i.receiptId) ?? '').slice(0, 7);
    if (!m) continue;
    const by = months.get(m) ?? new Map<string, number>();
    by.set(i.disciplineId, round2((by.get(i.disciplineId) ?? 0) + i.amountPhp));
    months.set(m, by);
  }
  return [...months.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, by]) => ({ month, byDiscipline: by, totalPhp: round2([...by.values()].reduce((s, x) => s + x, 0)) }));
}

/** Discipline colours (by position), readable on light and dark backgrounds. */
export const COLORS = ['#6366f1', '#ec4899', '#d97706', '#3b82f6', '#10b981', '#ef4444', '#a855f7', '#f97316', '#14b8a6', '#84cc16', '#0ea5e9', '#e11d48'];
export const colorOf = (index: number) => COLORS[index % COLORS.length]!;

// ---------------------------------------------------------------- line items log and suppliers
export interface LogFilter {
  search: string;
  disciplineId: string | null;
  supplier: string | null;
  from: string | null; // YYYY-MM-DD
  to: string | null;
}

/** Line items matching the Full log filters, newest receipt first, items of one receipt together. */
export function filterItems(items: ExpenseItem[], receipts: Receipt[], f: LogFilter): { item: ExpenseItem; receipt: Receipt }[] {
  const byId = new Map(receipts.map((r) => [r.id, r]));
  const q = itemKey(f.search);
  return items
    .map((item) => ({ item, receipt: byId.get(item.receiptId)! }))
    .filter(({ item, receipt }) => {
      if (!receipt) return false;
      const day = receiptDay(receipt);
      if (f.disciplineId && item.disciplineId !== f.disciplineId) return false;
      if (f.supplier && supplierName(receipt) !== f.supplier) return false;
      if (f.from && day < f.from) return false;
      if (f.to && day > f.to) return false;
      if (q && !` ${itemKey(`${item.description} ${receipt.supplier ?? ''} ${receipt.docNo ?? ''}`)} `.includes(q)) return false;
      return true;
    })
    .sort((a, b) => receiptDay(b.receipt).localeCompare(receiptDay(a.receipt)) || b.receipt.createdAt.localeCompare(a.receipt.createdAt) || a.receipt.id.localeCompare(b.receipt.id));
}

export const supplierName = (r: Receipt) => (r.supplier ?? '').trim() || 'Unknown supplier';

export interface SupplierRow {
  supplier: string;
  lineItems: number;
  since: string;
  deliveries: number;
  totalPhp: number;
  share: number;
  avgPhp: number;
  lastDay: string;
  lastDocNo: string | null;
  mainDisciplineId: string | null;
  otherDisciplines: number;
}

/** Spend per supplier (receipts = deliveries), largest first. */
export function supplierSummary(items: ExpenseItem[], receipts: Receipt[]): SupplierRow[] {
  const total = items.reduce((s, i) => s + i.amountPhp, 0);
  const byReceipt = new Map<string, ExpenseItem[]>();
  for (const i of items) byReceipt.set(i.receiptId, [...(byReceipt.get(i.receiptId) ?? []), i]);
  const groups = new Map<string, Receipt[]>();
  for (const r of receipts) groups.set(supplierName(r), [...(groups.get(supplierName(r)) ?? []), r]);
  const rows: SupplierRow[] = [];
  for (const [supplier, rs] of groups) {
    const its = rs.flatMap((r) => byReceipt.get(r.id) ?? []);
    const spent = round2(its.reduce((s, i) => s + i.amountPhp, 0));
    const perDisc = new Map<string, number>();
    for (const i of its) perDisc.set(i.disciplineId, (perDisc.get(i.disciplineId) ?? 0) + i.amountPhp);
    const main = [...perDisc.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const sorted = [...rs].sort((a, b) => receiptDay(a).localeCompare(receiptDay(b)));
    const last = sorted[sorted.length - 1]!;
    rows.push({
      supplier,
      lineItems: its.length,
      since: receiptDay(sorted[0]!),
      deliveries: rs.length,
      totalPhp: spent,
      share: total > 0 ? spent / total : 0,
      avgPhp: round2(spent / rs.length),
      lastDay: receiptDay(last),
      lastDocNo: last.docNo,
      mainDisciplineId: main,
      otherDisciplines: Math.max(0, perDisc.size - 1),
    });
  }
  return rows.sort((a, b) => b.totalPhp - a.totalPhp || a.supplier.localeCompare(b.supplier));
}

/** CSV text (Excel-friendly: quoted, CRLF). */
export function toCsv(rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => {
    const t = v == null ? '' : String(v);
    return /[",\r\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${t.replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"` : t;
  };
  return rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

// ---------------------------------------------------------------- budget from the approved quotation
/** The installer-only price record of a quote (quotes.price_snapshot): supplier-cost lines and cost totals. */
export interface QuoteSnapshot {
  lines?: { description?: string; section?: string; qty?: number; unitPricePhp?: number | null }[];
  totals?: {
    equipmentPhp?: number;
    laborPhp?: number;
    permitsPhp?: number;
    contingencyPhp?: number;
    turnkey?: { costLines?: { key: string; label: string; amountPhp: number }[] };
  };
}

export interface QuoteBudgetLine {
  label: string;
  amountPhp: number;
  disciplineId: string;
}

/** BOM section → discipline name pattern, when the line's own words match no keyword. */
const SECTION_DISC: Record<string, RegExp> = {
  panels: /equip/i,
  inverter: /equip/i,
  battery: /equip/i,
  mounting: /access/i,
  dc: /part/i,
  protection: /part/i,
  ac: /part/i,
  earthing: /part/i,
};
/** Turnkey cost line → discipline name pattern. 'materials' is replaced by the itemized lines. */
const COST_DISC: Record<string, RegExp> = {
  extraBos: /part/i,
  labor: LABOR,
  mobilization: LABOR,
  hauling: /scaffold/i,
  structures: /construction/i,
  peePlans: /misc/i,
  lguPermit: /misc/i,
  meralcoNm: /misc/i,
  firstYearMaintenance: /contingen/i,
  warrantyReserve: /contingen/i,
  contingency: /contingen/i,
};

/**
 * Splits an approved quotation's COST into the disciplines (8 Dec 2026, Billy: "what is written in the
 * quotation should be the same amount in the expenses"). Each priced material line goes where a receipt
 * with the same words would go; labour, hauling, permits and contingency go to their disciplines.
 * Overhead, profit and VAT are not costs, so they stay out: the budget ends below the selling price.
 */
export function budgetFromQuote(
  snap: QuoteSnapshot | null | undefined,
  disciplines: Discipline[],
  learned: Map<string, string>,
): { lines: QuoteBudgetLine[]; byDiscipline: Record<string, number>; totalPhp: number } {
  const active = disciplines.filter((d) => d.active);
  const misc = active.find((d) => FALLBACK.test(d.name)) ?? active[0];
  const find = (re: RegExp | undefined) => (re && active.find((d) => re.test(d.name))) || misc;
  const lines: QuoteBudgetLine[] = [];
  const add = (label: string, amount: number | undefined | null, disciplineId: string | undefined) => {
    const a = round2(Number(amount) || 0);
    if (a > 0 && disciplineId) lines.push({ label, amountPhp: a, disciplineId });
  };

  let itemized = 0;
  for (const l of snap?.lines ?? []) {
    if (l.unitPricePhp == null || !l.qty) continue;
    const amount = round2(l.qty * l.unitPricePhp);
    itemized += amount;
    const desc = l.description ?? 'Material';
    const a = assignDiscipline(desc, disciplines, learned);
    const id = a.by === 'fallback' ? find(SECTION_DISC[l.section ?? ''])?.id : a.disciplineId ?? undefined;
    add(desc, amount, id);
  }
  itemized = round2(itemized);

  const cost = snap?.totals?.turnkey?.costLines;
  if (cost?.length) {
    for (const c of cost) {
      if (c.key === 'materials') add('Materials not itemized in the quote', c.amountPhp - itemized, find(/part/i)?.id);
      else add(c.label, c.amountPhp, find(COST_DISC[c.key])?.id);
    }
  } else if (snap?.totals) {
    const t = snap.totals;
    add('Materials not itemized in the quote', (t.equipmentPhp ?? 0) - itemized, find(/part/i)?.id);
    add('Labour', t.laborPhp, find(LABOR)?.id);
    add('Permits', t.permitsPhp, misc?.id);
    add('Contingency', t.contingencyPhp, find(/contingen/i)?.id);
  }

  const byDiscipline: Record<string, number> = {};
  for (const l of lines) byDiscipline[l.disciplineId] = round2((byDiscipline[l.disciplineId] ?? 0) + l.amountPhp);
  return { lines, byDiscipline, totalPhp: round2(lines.reduce((s, l) => s + l.amountPhp, 0)) };
}
