/** Solar Construction Expenses Tracker storage (migration 74). RLS: company only; budgets owner/engineer/sales; crew their own receipts. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AssignedBy, BudgetCap, Discipline, ExpenseItem, Plan, QuoteSnapshot, Receipt, SummaryRow } from '../expenses';
import { uploadFile } from './storageUpload';

export const NOT_SET_UP = 'The expenses tracker is not set up yet: run migration 74 (expense tracker) in the Supabase SQL Editor.';
const missing = (msg: string) => /expense_|ensure_expense/.test(msg) && /does not exist|schema cache|Could not find/.test(msg);
const fail = (e: { message: string }) => new Error(missing(e.message) ? NOT_SET_UP : e.message);
const n = (x: unknown) => (x == null ? 0 : Number(x));
const nn = (x: unknown) => (x == null ? null : Number(x));
const s = (x: unknown) => (x == null ? null : String(x));
type Row = Record<string, unknown>;

const toDiscipline = (r: Row): Discipline => ({
  id: String(r.id),
  name: String(r.name),
  sort: n(r.sort),
  keywords: (r.keywords as string[] | null) ?? [],
  subscopes: (r.subscopes as string[] | null) ?? [],
  active: r.active !== false,
});
const toReceipt = (r: Row): Receipt => ({
  id: String(r.id),
  supplier: s(r.supplier),
  docNo: s(r.doc_no),
  docDate: s(r.doc_date),
  totalPhp: nn(r.total_php),
  vatPhp: nn(r.vat_php),
  imagePath: s(r.image_path),
  createdAt: String(r.created_at),
  createdByName: s(r.submitted_by),
  noReceipt: r.no_receipt === true,
  receivedOn: s(r.received_on),
  receivedBy: s(r.received_by),
  submittedBy: s(r.submitted_by),
  note: s(r.note),
});
const toItem = (r: Row): ExpenseItem => ({
  id: String(r.id),
  receiptId: String(r.receipt_id),
  disciplineId: String(r.discipline_id),
  description: String(r.description),
  subScope: s(r.sub_scope),
  unit: s(r.unit),
  qty: nn(r.qty),
  unitPricePhp: nn(r.unit_price_php),
  amountPhp: n(r.amount_php),
  assignedBy: r.assigned_by as AssignedBy,
});

export interface ExpenseData {
  disciplines: Discipline[];
  learned: Map<string, string>;
  receipts: Receipt[];
  items: ExpenseItem[];
  /** Owner, engineer, sales only (null for crew). */
  summary: SummaryRow[] | null;
  plan: Plan | null;
  /** Owner only: the approved quotation the budget may not exceed (migration 76), and its price record. */
  cap: BudgetCap | null;
  quote: QuoteSnapshot | null;
}

export async function loadExpenses(db: SupabaseClient, clientId: string, canEdit: boolean): Promise<ExpenseData> {
  const d = await db.rpc('ensure_expense_disciplines');
  if (d.error) throw fail(d.error);
  const [l, r, i] = await Promise.all([
    db.from('expense_learned').select('item_key, discipline_id'),
    db.from('expense_receipts').select('*').eq('client_id', clientId).order('created_at', { ascending: false }),
    db.from('expense_items').select('*').eq('client_id', clientId).order('created_at'),
  ]);
  for (const x of [l, r, i]) if (x.error) throw fail(x.error);
  let summary: SummaryRow[] | null = null;
  let plan: Plan | null = null;
  let cap: BudgetCap | null = null;
  let quote: QuoteSnapshot | null = null;
  if (canEdit) {
    const [sm, pl, cp] = await Promise.all([
      db.rpc('expense_summary', { p_client: clientId }),
      db.from('expense_plans').select('*').eq('client_id', clientId).maybeSingle(),
      db.rpc('expense_cap', { p_client: clientId }),
    ]);
    if (sm.error) throw fail(sm.error);
    if (pl.error) throw fail(pl.error);
    if (cp.error && !/expense_cap/.test(cp.error.message)) throw fail(cp.error);
    const c = (cp.data as Row[] | null)?.[0];
    if (cp.error || !c) cap = null; // migration 76 not run yet: no cap shown
    else {
      cap = { capPhp: nn(c.cap_php), source: String(c.source) as BudgetCap['source'], quoteNo: s(c.ref), setAt: s(c.set_at), quoteId: s(c.quote_id) };
      if (cap.quoteId) {
        const q = await db.from('quotes').select('price_snapshot').eq('id', cap.quoteId).maybeSingle();
        quote = (q.data?.price_snapshot as QuoteSnapshot | null) ?? null;
      }
    }
    summary = ((sm.data ?? []) as Row[]).map((x) => ({
      disciplineId: String(x.discipline_id),
      name: String(x.name),
      sort: n(x.sort),
      budgetPhp: n(x.budget_php),
      spentPhp: n(x.spent_php),
    }));
    plan = pl.data
      ? { startDate: s(pl.data.start_date), finishDate: s(pl.data.finish_date), contractPhp: nn((pl.data as Row).contract_php) }
      : { startDate: null, finishDate: null, contractPhp: null };
  }
  return {
    disciplines: ((d.data ?? []) as Row[]).map(toDiscipline),
    learned: new Map(((l.data ?? []) as Row[]).map((x) => [String(x.item_key), String(x.discipline_id)])),
    receipts: ((r.data ?? []) as Row[]).map(toReceipt),
    items: ((i.data ?? []) as Row[]).map(toItem),
    summary,
    plan,
    cap,
    quote,
  };
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };

/** Uploads 1–4 photos / a PDF of one receipt into receipt-images/<company>/<client>/. */
export async function uploadReceipt(db: SupabaseClient, companyId: string, clientId: string, files: File[]): Promise<string[]> {
  if (!files.length) throw new Error('Take or choose a photo of the receipt first.');
  if (files.length > 4) throw new Error('Use up to 4 photos of one receipt.');
  const stamp = Date.now();
  const paths: string[] = [];
  for (const [i, f] of files.entries()) {
    const ext = EXT[f.type];
    if (!ext) throw new Error(`${f.name}: use JPG, PNG, WEBP, GIF or PDF.`);
    if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} is larger than 10 MB.`);
    const path = `${companyId}/${clientId}/${stamp}-${i + 1}.${ext}`;
    const { error } = await uploadFile(db, 'receipt-images', path, f, f.type);
    if (error) throw new Error(`Upload failed: ${error.message}`);
    paths.push(path);
  }
  return paths;
}

export interface ReadLine {
  description: string;
  unit: string | null;
  qty: number | null;
  unit_price_php: number | null;
  amount_php: number;
  discipline: string | null;
}
export interface ReadResult {
  supplier: string | null;
  supplier_tin: string | null;
  doc_no: string | null;
  doc_date: string | null;
  total_php: number | null;
  vat_php: number | null;
  items: ReadLine[];
  readability_issues: string[];
}

/** Reads the uploaded receipt with the read-receipt Edge Function. `manual` = could not read: enter by hand. */
export async function readReceipt(db: SupabaseClient, clientId: string, paths: string[]): Promise<{ read: ReadResult | null; manual: string | null }> {
  const { data, error } = await db.functions.invoke('read-receipt', { body: { client_id: clientId, image_paths: paths } });
  if (error) {
    let body: { error?: string; manual_entry?: boolean } | null = null;
    try {
      body = await (error as { context?: Response }).context?.json();
    } catch {
      /* no JSON body */
    }
    if (body?.manual_entry) return { read: null, manual: body.error ?? 'The receipt could not be read.' };
    throw new Error(body?.error ?? error.message);
  }
  return { read: (data as { extraction: ReadResult }).extraction, manual: null };
}

export interface ReceiptInput {
  supplier: string | null;
  supplierTin: string | null;
  docNo: string | null;
  docDate: string | null;
  totalPhp: number | null;
  vatPhp: number | null;
  imagePath: string | null;
  note: string | null;
  noReceipt: boolean;
  receivedOn: string | null;
  receivedBy: string | null;
  submittedBy: string | null;
  ocr: unknown;
}
export interface ItemInput {
  disciplineId: string;
  description: string;
  subScope: string | null;
  unit: string | null;
  qty: number | null;
  unitPricePhp: number | null;
  amountPhp: number;
  assignedBy: AssignedBy;
}

export async function saveReceipt(db: SupabaseClient, clientId: string, r: ReceiptInput, items: ItemInput[]): Promise<void> {
  if (!items.length) throw new Error('Add at least one item.');
  const { data, error } = await db
    .from('expense_receipts')
    .insert({
      client_id: clientId,
      supplier: r.supplier,
      supplier_tin: r.supplierTin,
      doc_no: r.docNo,
      doc_date: r.docDate,
      total_php: r.totalPhp,
      vat_php: r.vatPhp,
      image_path: r.imagePath,
      note: r.note,
      no_receipt: r.noReceipt,
      received_on: r.receivedOn,
      received_by: r.receivedBy,
      submitted_by: r.submittedBy,
      ocr: r.ocr ?? null,
    })
    .select('id')
    .single();
  if (error) throw fail(error);
  const rows = items.map((i) => ({
    receipt_id: data.id,
    discipline_id: i.disciplineId,
    description: i.description.trim(),
    sub_scope: i.subScope || null,
    unit: i.unit || null,
    qty: i.qty && i.qty > 0 ? i.qty : null,
    unit_price_php: i.unitPricePhp,
    amount_php: i.amountPhp,
    assigned_by: i.assignedBy,
  }));
  const it = await db.from('expense_items').insert(rows);
  if (it.error) {
    await db.from('expense_receipts').delete().eq('id', data.id);
    throw fail(it.error);
  }
}

export async function updateItem(db: SupabaseClient, id: string, patch: { disciplineId?: string; subScope?: string | null }): Promise<void> {
  const row: Row = {};
  if (patch.disciplineId) row.discipline_id = patch.disciplineId;
  if (patch.subScope !== undefined) row.sub_scope = patch.subScope || null;
  const { error } = await db.from('expense_items').update(row).eq('id', id);
  if (error) throw fail(error);
}

export async function deleteItem(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('expense_items').delete().eq('id', id);
  if (error) throw fail(error);
}

export async function deleteReceipt(db: SupabaseClient, r: Receipt): Promise<void> {
  const { error } = await db.from('expense_receipts').delete().eq('id', r.id);
  if (error) throw fail(error);
  if (r.imagePath) await db.storage.from('receipt-images').remove(r.imagePath.split('|'));
}

/** image_path may hold several pages joined with "|". Signed links valid for 1 hour. */
export async function receiptLinks(db: SupabaseClient, imagePath: string): Promise<string[]> {
  const { data, error } = await db.storage.from('receipt-images').createSignedUrls(imagePath.split('|'), 3600);
  if (error) throw fail(error);
  return (data ?? []).map((x) => x.signedUrl).filter((u): u is string => !!u);
}

export async function saveBudgets(db: SupabaseClient, clientId: string, budgets: { disciplineId: string; budgetPhp: number }[]): Promise<void> {
  const rows = budgets.map((b) => ({ client_id: clientId, discipline_id: b.disciplineId, budget_php: Math.max(0, b.budgetPhp) }));
  const { error } = await db.from('expense_budgets').upsert(rows, { onConflict: 'client_id,discipline_id' });
  if (error) throw fail(error);
}

export async function savePlan(db: SupabaseClient, clientId: string, plan: Plan): Promise<void> {
  const row: Row = { client_id: clientId, start_date: plan.startDate || null, finish_date: plan.finishDate || null, updated_at: new Date().toISOString() };
  if (plan.contractPhp !== undefined) row.contract_php = plan.contractPhp;
  const { error } = await db.from('expense_plans').upsert(row, { onConflict: 'client_id' });
  if (error) throw fail(error);
}

export async function saveDiscipline(db: SupabaseClient, d: Omit<Discipline, 'id'> & { id: string | null }): Promise<void> {
  const row = { name: d.name.trim(), sort: d.sort, keywords: d.keywords, subscopes: d.subscopes, active: d.active };
  const { error } = d.id ? await db.from('expense_disciplines').update(row).eq('id', d.id) : await db.from('expense_disciplines').insert(row);
  if (error) throw fail(error);
}
