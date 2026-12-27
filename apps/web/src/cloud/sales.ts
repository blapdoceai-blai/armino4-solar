/** Sales dashboard (migration 35): one server call that adds up the company's own quotes, proposals, permits and installs. */
import { OPTION_LABELS, type OptionLabel } from '@armino4/solar-engine';
import type { SupabaseClient } from '@supabase/supabase-js';

export type Stage = 'lead' | 'quoted' | 'signed' | 'permits' | 'installing' | 'commissioned' | 'lost';

export interface SalesMonth {
  month: string; // YYYY-MM (Asia/Manila)
  quotes_sent: number;
  clients_quoted: number;
  proposals_sent: number;
  proposals_opened: number;
  deals_won: number;
  revenue_php: number;
  kwp_sold: number;
  deposits_php: number;
}

export interface SalesClient {
  id: string;
  name: string;
  stage: Stage;
  option: OptionLabel | null;
  value_php: number | null;
  kwp: number | null;
  quote_no: string | null;
  sent_on: string | null;
  won_on: string | null;
  valid_until: string | null;
  is_test: boolean;
}

export interface SalesDashboard {
  from: string;
  to: string;
  months: SalesMonth[];
  win_rate: { clients_quoted: number; clients_won: number };
  mix: { option: OptionLabel; quoted: number; won: number; revenue_php: number; kwp: number }[];
  pipeline: { stage: Stage; clients: number; value_php: number; kwp: number }[];
  clients: SalesClient[];
  test_clients: { id: string; name: string }[];
}

export const NOT_SET_UP = 'The sales dashboard is not set up yet: run migration 35 (sales dashboard) in the Supabase SQL Editor.';

const n = (x: unknown) => (x === null || x === undefined ? 0 : Number(x));
const nn = (x: unknown) => (x === null || x === undefined ? null : Number(x));

export async function loadSalesDashboard(db: SupabaseClient, months: number, includeTest: boolean): Promise<SalesDashboard> {
  const { data, error } = await db.rpc('sales_dashboard', { p_months: months, p_include_test: includeTest });
  if (error) throw new Error(/sales_dashboard|is_test/.test(error.message) && /does not exist|schema cache|Could not find/.test(error.message) ? NOT_SET_UP : error.message);
  const d = data as SalesDashboard;
  // numeric columns arrive as JSON numbers already; keep the conversion so strings never leak into sums.
  return {
    ...d,
    months: d.months.map((m) => ({
      ...m,
      quotes_sent: n(m.quotes_sent),
      clients_quoted: n(m.clients_quoted),
      proposals_sent: n(m.proposals_sent),
      proposals_opened: n(m.proposals_opened),
      deals_won: n(m.deals_won),
      revenue_php: n(m.revenue_php),
      kwp_sold: n(m.kwp_sold),
      deposits_php: n(m.deposits_php),
    })),
    win_rate: { clients_quoted: n(d.win_rate.clients_quoted), clients_won: n(d.win_rate.clients_won) },
    // The database still lists the removed Near-zero option (6 to 27 Dec 2026, never quoted).
    mix: d.mix.filter((m) => OPTION_LABELS.includes(m.option)).map((m) => ({ ...m, quoted: n(m.quoted), won: n(m.won), revenue_php: n(m.revenue_php), kwp: n(m.kwp) })),
    pipeline: d.pipeline.map((p) => ({ ...p, clients: n(p.clients), value_php: n(p.value_php), kwp: n(p.kwp) })),
    clients: d.clients.map((c) => ({ ...c, value_php: nn(c.value_php), kwp: nn(c.kwp) })),
  };
}

/** Mark or unmark a client as a test client (left out of the dashboard). */
export async function setClientTest(db: SupabaseClient, clientId: string, isTest: boolean): Promise<void> {
  const { data, error } = await db.from('clients').update({ is_test: isTest }).eq('id', clientId).select('id');
  if (error) throw new Error(/is_test/.test(error.message) ? NOT_SET_UP : error.message);
  if (!data?.length) throw new Error('Only the owner, engineers and sales can change this.');
}

/** Clients not yet marked as test, for the "Mark a test client" picker. */
export async function listRealClients(db: SupabaseClient): Promise<{ id: string; name: string }[]> {
  const { data, error } = await db.from('clients').select('id, name').eq('is_test', false).order('name');
  if (error) throw new Error(error.message);
  return data ?? [];
}
