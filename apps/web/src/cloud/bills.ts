/** Bill intake (doc 07 screen 2): photos go to the private bill-images bucket, parse-bill reads them, the installer confirms. */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface Bill {
  id: string;
  period: string; // YYYY-MM-01
  kwh: number | null;
  amountPhp: number | null;
  rate: number | null;
  parsedBy: 'manual' | 'claude';
  fromChart: boolean;
  confirmed: boolean;
}

const toBill = (r: Record<string, unknown>): Bill => ({
  id: r.id as string,
  period: r.period as string,
  kwh: r.kwh == null ? null : Number(r.kwh),
  amountPhp: r.amount_php == null ? null : Number(r.amount_php),
  rate: r.rate == null ? null : Number(r.rate),
  parsedBy: r.parsed_by as Bill['parsedBy'],
  fromChart: (r.parsed_raw as { source?: string } | null)?.source === 'consumption_history',
  confirmed: r.confirmed === true,
});

export async function listBills(db: SupabaseClient, clientId: string): Promise<Bill[]> {
  const { data, error } = await db
    .from('bills')
    .select('id, period, kwh, amount_php, rate, parsed_by, parsed_raw, confirmed')
    .eq('client_id', clientId)
    .order('period', { ascending: false })
    .limit(36);
  if (error) throw new Error(error.message);
  return (data ?? []).map(toBill);
}

const rateOf = (kwh: number | null, amount: number | null) => (kwh && kwh > 0 && amount != null ? Math.round((amount / kwh) * 10000) / 10000 : null);

/** Edit kWh and/or ₱; the effective rate follows. Editing a month confirms it (the installer has looked at it). */
export async function updateBill(db: SupabaseClient, b: Bill, patch: { kwh?: number | null; amountPhp?: number | null; confirmed?: boolean }): Promise<void> {
  const kwh = patch.kwh !== undefined ? patch.kwh : b.kwh;
  const amount = patch.amountPhp !== undefined ? patch.amountPhp : b.amountPhp;
  if (kwh == null && amount == null) throw new Error('Enter kWh or the amount.');
  const { error } = await db
    .from('bills')
    .update({ kwh, amount_php: amount, rate: rateOf(kwh, amount), confirmed: patch.confirmed ?? true })
    .eq('id', b.id);
  if (error) throw new Error(error.message);
}

export async function addBill(db: SupabaseClient, clientId: string, month: string, kwh: number | null, amountPhp: number | null): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Pick the billing month.');
  if (kwh == null && amountPhp == null) throw new Error('Enter kWh or the amount.');
  const { error } = await db.from('bills').upsert(
    { client_id: clientId, period: `${month}-01`, kwh, amount_php: amountPhp, rate: rateOf(kwh, amountPhp), parsed_by: 'manual', confirmed: true },
    { onConflict: 'client_id,period' },
  );
  if (error) throw new Error(error.message);
}

export async function deleteBill(db: SupabaseClient, id: string): Promise<void> {
  const { error } = await db.from('bills').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function confirmAll(db: SupabaseClient, clientId: string): Promise<void> {
  const { error } = await db.from('bills').update({ confirmed: true }).eq('client_id', clientId).eq('confirmed', false);
  if (error) throw new Error(error.message);
}

const EXT: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'application/pdf': 'pdf' };
export const BILL_ACCEPT = Object.keys(EXT).join(',');

export interface ReadResult {
  warnings: string[];
  saved: number;
  /** The reader could not read it: enter the month by hand. */
  manual?: string;
}

/** Uploads 1–4 photos (or a PDF) of one bill and has the server read them. */
export async function readBill(db: SupabaseClient, companyId: string, clientId: string, files: File[]): Promise<ReadResult> {
  if (!files.length) throw new Error('Choose the bill photos first.');
  if (files.length > 4) throw new Error('Use up to 4 photos of one bill.');
  const stamp = Date.now();
  const paths: string[] = [];
  for (const [i, f] of files.entries()) {
    const ext = EXT[f.type];
    if (!ext) throw new Error(`${f.name}: use JPG, PNG, WEBP, GIF or PDF.`);
    if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} is larger than 10 MB.`);
    const path = `${companyId}/${clientId}/${stamp}-${i + 1}.${ext}`;
    const { error } = await db.storage.from('bill-images').upload(path, f, { contentType: f.type, upsert: false });
    if (error) throw new Error(`Upload failed: ${error.message}`);
    paths.push(path);
  }
  const { data, error } = await db.functions.invoke('parse-bill', { body: { client_id: clientId, image_paths: paths } });
  if (error) {
    let body: { error?: string; manual_entry?: boolean } | null = null;
    try {
      body = await (error as { context?: Response }).context?.json();
    } catch {
      /* no JSON body */
    }
    if (body?.manual_entry) return { warnings: [], saved: 0, manual: body.error ?? 'The bill could not be read.' };
    throw new Error(body?.error ?? error.message);
  }
  const r = data as { warnings?: string[]; bills?: unknown[] };
  return { warnings: r.warnings ?? [], saved: r.bills?.length ?? 0 };
}

/** Average of up to the 12 most recent months that have kWh (or ₱ and a rate). */
export function averageKwh(bills: Bill[], fallbackRate: number): { kwh: number; months: number; unconfirmed: number } | null {
  const recent = [...bills].sort((a, b) => b.period.localeCompare(a.period)).slice(0, 12);
  const vals = recent
    .map((b) => ({ b, kwh: b.kwh ?? (b.amountPhp != null ? b.amountPhp / (b.rate ?? fallbackRate) : null) }))
    .filter((x): x is { b: Bill; kwh: number } => x.kwh != null && x.kwh > 0);
  if (!vals.length) return null;
  return {
    kwh: Math.round((vals.reduce((s, x) => s + x.kwh, 0) / vals.length) * 10) / 10,
    months: vals.length,
    unconfirmed: vals.filter((x) => !x.b.confirmed).length,
  };
}

/** The most recent month with both kWh and ₱: its effective rate. */
export function latestRate(bills: Bill[]): { rate: number; month: string } | null {
  const b = [...bills].sort((x, y) => y.period.localeCompare(x.period)).find((x) => x.rate != null && x.rate > 0);
  return b ? { rate: Math.round(b.rate! * 100) / 100, month: b.period.slice(0, 7) } : null;
}
