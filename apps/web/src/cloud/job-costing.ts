/** Job costing storage (migration 42): baseline per client, cost/charge entries, Sales tab margins. RLS: owner, engineer, sales. */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Baseline, Basis, CostEntry, EntryKind, MarginRow, QuotedLine } from '../job-costing';

export const NOT_SET_UP = 'Job costing is not set up yet: run migration 42 (job costing) in the Supabase SQL Editor.';
const missing = (msg: string) => /job_cost|start_job_costing/.test(msg) && /does not exist|schema cache|Could not find/.test(msg);
const fail = (msg: string) => new Error(missing(msg) ? NOT_SET_UP : msg);
const n = (x: unknown) => (x == null ? 0 : Number(x));
const nn = (x: unknown) => (x == null ? null : Number(x));

type Row = Record<string, unknown>;

function toBaseline(r: Row): Baseline {
  const eq = nn(r.quoted_equipment_php);
  const lines = (Array.isArray(r.quoted_lines) ? r.quoted_lines : []) as Row[];
  return {
    quoteId: (r.quote_id as string | null) ?? null,
    quoteNo: (r.quote_no as string | null) ?? null,
    option: (r.option_label as string | null) ?? null,
    basis: r.basis as Basis,
    pricePhp: n(r.price_php),
    quoted:
      eq == null
        ? null
        : {
            equipmentPhp: eq,
            markupPhp: n(r.quoted_markup_php),
            laborPhp: n(r.quoted_labor_php),
            permitsPhp: n(r.quoted_permits_php),
            contingencyPhp: n(r.quoted_contingency_php),
          },
    lines: lines.map(
      (l): QuotedLine => ({
        description: String(l.description ?? ''),
        section: String(l.section ?? ''),
        qty: n(l.qty),
        unitPricePhp: nn(l.unitPricePhp),
        supplier: (l.supplier as string | null) ?? null,
      }),
    ),
    baselineSetAt: String(r.baseline_set_at),
    closedOn: (r.closed_on as string | null) ?? null,
    notes: (r.notes as string | null) ?? null,
  };
}

const toEntry = (r: Row): CostEntry => ({
  id: String(r.id),
  kind: r.kind as EntryKind,
  category: r.category as CostEntry['category'],
  description: String(r.description),
  quoteLine: r.quote_line == null ? null : Number(r.quote_line),
  qty: nn(r.qty),
  amountPhp: n(r.amount_php),
  spentOn: String(r.spent_on),
  paidTo: (r.paid_to as string | null) ?? null,
  note: (r.note as string | null) ?? null,
});

export interface ClientQuote {
  id: string;
  quoteNo: string;
  option: string;
  status: string;
  totalPhp: number;
  createdAt: string;
  draft: boolean;
}

export async function loadJobCosting(
  db: SupabaseClient,
  clientId: string,
): Promise<{ baseline: Baseline | null; entries: CostEntry[]; quotes: ClientQuote[] }> {
  const [j, e, q] = await Promise.all([
    db.from('job_costing').select('*').eq('client_id', clientId).maybeSingle(),
    db
      .from('job_cost_entries')
      .select('id, kind, category, description, quote_line, qty, amount_php, spent_on, paid_to, note')
      .eq('client_id', clientId)
      .order('spent_on', { ascending: false })
      .order('created_at', { ascending: false }),
    db
      .from('quotes')
      .select('id, quote_no, status, total_php, created_at, price_snapshot->draft, designs!inner(client_id, option_label)')
      .eq('designs.client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(50),
  ]);
  const err = j.error ?? e.error ?? q.error;
  if (err) throw fail(err.message);
  return {
    baseline: j.data ? toBaseline(j.data as Row) : null,
    entries: (e.data ?? []).map((r) => toEntry(r as Row)),
    quotes: ((q.data ?? []) as Row[]).map((r) => {
      const d = (Array.isArray(r.designs) ? r.designs[0] : r.designs) as Row | undefined;
      return {
        id: String(r.id),
        quoteNo: String(r.quote_no ?? ''),
        option: String(d?.option_label ?? ''),
        status: String(r.status),
        totalPhp: n(r.total_php),
        createdAt: String(r.created_at),
        draft: r.draft === true || r.draft === 'true',
      };
    }),
  };
}

/** Freeze the quoted baseline (server picks: signed > Approved > sent > latest, unless a quote is given). */
export async function startJobCosting(db: SupabaseClient, clientId: string, quoteId?: string): Promise<Baseline> {
  const { data, error } = await db.rpc('start_job_costing', { p_client: clientId, p_quote: quoteId ?? null });
  if (error) throw fail(error.message);
  return toBaseline(data as Row);
}

export async function updateJob(db: SupabaseClient, clientId: string, patch: { closed_on?: string | null; notes?: string | null }): Promise<void> {
  const { data, error } = await db.from('job_costing').update(patch).eq('client_id', clientId).select('client_id');
  if (error) throw fail(error.message);
  if (!data?.length) throw new Error('Only the owner, engineers and sales can change job costs.');
}

export interface EntryInput {
  kind: EntryKind;
  category: CostEntry['category'];
  description: string;
  quoteLine: number | null;
  qty: number | null;
  amountPhp: number;
  spentOn: string;
  paidTo: string | null;
  note: string | null;
}

const toRow = (clientId: string, x: EntryInput) => ({
  client_id: clientId,
  kind: x.kind,
  category: x.category,
  description: x.description.trim().slice(0, 300),
  quote_line: x.quoteLine,
  qty: x.qty,
  amount_php: Math.round(x.amountPhp * 100) / 100,
  spent_on: x.spentOn,
  paid_to: x.paidTo?.trim() || null,
  note: x.note?.trim() || null,
});

export async function addEntries(db: SupabaseClient, clientId: string, xs: EntryInput[]): Promise<CostEntry[]> {
  if (!xs.length) return [];
  const { data, error } = await db
    .from('job_cost_entries')
    .insert(xs.map((x) => toRow(clientId, x)))
    .select('id, kind, category, description, quote_line, qty, amount_php, spent_on, paid_to, note');
  if (error) throw fail(error.message);
  return (data ?? []).map((r) => toEntry(r as Row));
}

export async function updateEntry(db: SupabaseClient, clientId: string, id: string, x: EntryInput): Promise<CostEntry> {
  const { data, error } = await db
    .from('job_cost_entries')
    .update(toRow(clientId, x))
    .eq('id', id)
    .select('id, kind, category, description, quote_line, qty, amount_php, spent_on, paid_to, note')
    .single();
  if (error) throw fail(error.message);
  return toEntry(data as Row);
}

export async function deleteEntry(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('job_cost_entries').delete().eq('id', id);
  if (error) throw fail(error.message);
}

export async function loadJobMargins(db: SupabaseClient, months: number, includeTest: boolean): Promise<MarginRow[]> {
  const { data, error } = await db.rpc('job_costing_dashboard', { p_months: months, p_include_test: includeTest });
  if (error) throw fail(error.message);
  const jobs = ((data as { jobs?: Row[] })?.jobs ?? []) as Row[];
  return jobs.map((r) => ({
    clientId: String(r.client_id),
    name: String(r.name),
    option: (r.option as string | null) ?? null,
    quoteNo: (r.quote_no as string | null) ?? null,
    pricePhp: n(r.price_php),
    extrasPhp: n(r.extras_php),
    discountsPhp: n(r.discounts_php),
    quotedCostPhp: n(r.quoted_cost_php),
    hasQuotedCosts: r.has_quoted_costs === true,
    actualCostPhp: n(r.actual_cost_php),
    costEntries: n(r.cost_entries),
    closedOn: (r.closed_on as string | null) ?? null,
  }));
}

/** Today in Manila, YYYY-MM-DD. */
export const manilaToday = () => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
