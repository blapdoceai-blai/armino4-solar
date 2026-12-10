/** Bill intake (doc 07 screen 2): photos go to the private bill-images bucket, parse-bill reads them, the installer confirms. */
import type { SupabaseClient } from '@supabase/supabase-js';
import { uploadFile } from './storageUpload';

export interface Bill {
  id: string;
  period: string; // YYYY-MM-01
  kwh: number | null;
  amountPhp: number | null;
  rate: number | null;
  parsedBy: 'manual' | 'claude';
  fromChart: boolean;
  confirmed: boolean;
  /** Read off a scanned bill (2026-12-07): the utility's name, generation charge ₱/kWh, fixed charges ₱/month. */
  read?: { utility: string | null; generationPhpPerKwh: number | null; fixedChargesPhp: number | null };
}

const posNum = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);

function readOf(raw: unknown): Bill['read'] {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (r.source === 'consumption_history') return undefined;
  const utility = typeof r.utility_name === 'string' && r.utility_name.trim() ? r.utility_name.trim().slice(0, 80) : null;
  const out = { utility, generationPhpPerKwh: posNum(r.generation_charge_php_per_kwh), fixedChargesPhp: posNum(r.fixed_charges_php) };
  return out.utility || out.generationPhpPerKwh || out.fixedChargesPhp ? out : undefined;
}

/** What the newest scanned bill says about the utility (name, generation charge, fixed charges), or null. */
export function latestRead(bills: Bill[]): (NonNullable<Bill['read']> & { month: string }) | null {
  const b = [...bills].sort((x, y) => y.period.localeCompare(x.period)).find((x) => x.read);
  return b?.read ? { ...b.read, month: b.period.slice(0, 7) } : null;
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
  read: readOf(r.parsed_raw),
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
  /** What to retake or add, in plain words; empty when the bill read cleanly. */
  retake: string[];
  /** Months read, oldest first (YYYY-MM). */
  months: string[];
  /** Months that came from the rounded bill chart. */
  chartMonths: number;
}

/** The parts of parse-bill's extraction the retake prompts look at. */
export interface ScanExtraction {
  /** Since 2026-12-07 (any PH utility or electric cooperative). */
  is_electric_bill?: boolean;
  /** Bills read before 2026-12-07. */
  is_meralco_bill?: boolean;
  utility_name?: string | null;
  generation_charge_php_per_kwh?: number | null;
  fixed_charges_php?: number | null;
  billing_period_end?: string | null;
  billing_period_start?: string | null;
  kwh_consumed?: number | null;
  current_charges_php?: number | null;
  total_amount_due_php?: number | null;
  consumption_history?: { month: string; kwh: number; approximate?: boolean }[];
  readability_issues?: string[];
}

/** Tells the installer what to retake when the reader missed something. */
export function retakePrompts(e: ScanExtraction | null | undefined): string[] {
  if (!e) return [];
  if ((e.is_electric_bill ?? e.is_meralco_bill) === false)
    return ['This does not look like an electric bill. Retake the first page of the bill (the page with the utility or cooperative name, the kWh used and the amount due).'];
  const out: string[] = [];
  if (!e.billing_period_end && !e.billing_period_start)
    out.push('The billing period was not found. Retake page 1 with the top of the page in the photo ("Billing Period … to …").');
  if (e.kwh_consumed == null)
    out.push('This month\'s kWh was not found. Retake page 1 with the kWh used (Meralco: "Actual Consumption") in the photo.');
  if (e.current_charges_php == null && e.total_amount_due_php == null)
    out.push('The amount was not found. Retake page 1 with this month\'s charges or "Total Amount Due" in the photo.');
  if (!e.consumption_history?.length)
    out.push('The 12-month history was not found. If the bill has a monthly consumption chart or table, retake it with the month labels and kWh numbers in the photo. Some cooperative bills have none: scan the older bills instead.');
  const issues = (e.readability_issues ?? []).filter(Boolean);
  if (issues.length && out.length)
    out.push(`The reader also noted: ${issues.slice(0, 3).join('; ')}. Hold the phone flat over the page, in good light, without glare.`);
  return out;
}

export const MAX_BILL_FILES = 4;

/** Uploads 1–4 photos (or a PDF) of one bill and has the server read them. Photos should go through preparePhoto first. */
/** A step of readBill, for the status line under the button. */
export type ReadStep = { kind: 'upload'; index: number; count: number; kb: number } | { kind: 'read' };

/** How long one photo may take to send, and the reader to answer, before the installer is told what happened. */
export const UPLOAD_TIMEOUT_MS = 90_000;
export const READ_TIMEOUT_MS = 150_000;

export const UPLOAD_STUCK_MESSAGE =
  'The photo did not finish sending in 90 seconds, so nothing was read or charged. Check the signal (Wi-Fi or mobile data) and tap Read bill again. ' +
  'If you opened this page from Messenger or Facebook, open it in Chrome or Safari instead: their built-in browser can stop photo uploads.';
export const READ_STUCK_MESSAGE =
  'The bill reader did not answer (weak signal, or it took over 2½ minutes). Tap Read bill again; if it keeps happening, type the months below by hand.';

/** Rejects with `message` when `p` has not settled after `ms`. */
export function withTimeout<T>(p: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

export async function readBill(
  db: SupabaseClient,
  companyId: string,
  clientId: string,
  files: File[],
  opts: { onStep?: (s: ReadStep) => void; uploadTimeoutMs?: number; readTimeoutMs?: number } = {},
): Promise<ReadResult> {
  if (!files.length) throw new Error('Choose the bill photos first.');
  if (files.length > MAX_BILL_FILES) throw new Error('Use up to 4 photos of one bill.');
  const stamp = Date.now();
  const paths: string[] = [];
  for (const [i, f] of files.entries()) {
    const ext = EXT[f.type];
    if (!ext) throw new Error(`${f.name}: use JPG, PNG, WEBP, GIF or PDF.`);
    if (f.size > 10 * 1024 * 1024) throw new Error(`${f.name} is larger than 10 MB.`);
    const path = `${companyId}/${clientId}/${stamp}-${i + 1}.${ext}`;
    opts.onStep?.({ kind: 'upload', index: i + 1, count: files.length, kb: Math.round(f.size / 1024) });
    const { error } = await withTimeout(uploadFile(db, 'bill-images', path, f, f.type), opts.uploadTimeoutMs ?? UPLOAD_TIMEOUT_MS, UPLOAD_STUCK_MESSAGE);
    if (error) throw new Error(`Upload failed: ${error.message}`);
    paths.push(path);
  }
  opts.onStep?.({ kind: 'read' });
  const readMs = opts.readTimeoutMs ?? READ_TIMEOUT_MS;
  const { data, error } = await withTimeout(
    db.functions.invoke('parse-bill', { body: { client_id: clientId, image_paths: paths }, timeout: readMs }),
    readMs + 1_000,
    READ_STUCK_MESSAGE,
  );
  if (error) {
    // No answer at all (dropped connection or the time limit above): there is no response to read.
    if ((error as { name?: string }).name === 'FunctionsFetchError') throw new Error(READ_STUCK_MESSAGE);
    let body: { error?: string; manual_entry?: boolean } | null = null;
    try {
      body = await (error as { context?: Response }).context?.json();
    } catch {
      /* no JSON body */
    }
    if (body?.manual_entry)
      return {
        warnings: [],
        saved: 0,
        manual: body.error ?? 'The bill could not be read.',
        retake: ['Retake the photo with the whole page flat in the frame, in good light and without glare, then Read bill again.'],
        months: [],
        chartMonths: 0,
      };
    throw new Error(body?.error ?? error.message);
  }
  const r = data as { warnings?: string[]; bills?: { period?: string; parsed_raw?: { source?: string } | null }[]; extraction?: ScanExtraction };
  const saved = r.bills ?? [];
  return {
    warnings: r.warnings ?? [],
    saved: saved.length,
    retake: retakePrompts(r.extraction),
    months: saved.map((b) => String(b.period ?? '').slice(0, 7)).filter(Boolean).sort(),
    chartMonths: saved.filter((b) => b.parsed_raw?.source === 'consumption_history').length,
  };
}

/** Months since year 0 for a YYYY-MM or YYYY-MM-DD string, so two months can be subtracted. */
export const monthIndex = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;

/** Whole months from a bill's month to today's month (0 = this month). */
export const monthsAgo = (period: string, today: Date = new Date()) =>
  today.getFullYear() * 12 + today.getMonth() - monthIndex(period);

/** A bill whose month is more than this many months before today is old: ask for a recent one. */
export const OLD_BILL_MONTHS = 3;

/**
 * Average over a calendar window: the `window` months (default 12) ending with the newest month that has kWh
 * (or ₱ and a rate). Months older than that window are left out and listed in `excluded` (YYYY-MM, newest first),
 * so an old bill scanned by mistake cannot pull the average.
 */
export function averageKwh(
  bills: Bill[],
  fallbackRate: number,
  window = 12,
): { kwh: number; months: number; unconfirmed: number; from: string; to: string; excluded: string[]; php: number | null } | null {
  const n = Math.max(1, Math.floor(window));
  const usable = [...bills]
    .sort((a, b) => b.period.localeCompare(a.period))
    .map((b) => ({ b, kwh: b.kwh ?? (b.amountPhp != null ? b.amountPhp / (b.rate ?? fallbackRate) : null) }))
    .filter((x): x is { b: Bill; kwh: number } => x.kwh != null && x.kwh > 0);
  if (!usable.length) return null;
  const newest = monthIndex(usable[0]!.b.period);
  const inWindow = (x: { b: Bill }) => newest - monthIndex(x.b.period) < n;
  const vals = usable.filter(inWindow);
  return {
    kwh: Math.round((vals.reduce((s, x) => s + x.kwh, 0) / vals.length) * 10) / 10,
    months: vals.length,
    unconfirmed: vals.filter((x) => !x.b.confirmed).length,
    from: vals[vals.length - 1]!.b.period.slice(0, 7),
    to: vals[0]!.b.period.slice(0, 7),
    excluded: usable.filter((x) => !inWindow(x)).map((x) => x.b.period.slice(0, 7)),
    php: (() => {
      const amounts = vals.map((x) => x.b.amountPhp).filter((v): v is number => v != null && v > 0);
      return amounts.length ? Math.round((amounts.reduce((t, v) => t + v, 0) / amounts.length) * 100) / 100 : null;
    })(),
  };
}

/** What Sizing should use from the bills: the average kWh and, when the newest bill is recent, its ₱/kWh. */
export interface BillSizing {
  avg: NonNullable<ReturnType<typeof averageKwh>>;
  kwh: number;
  /** The newest bill's ₱ ÷ kWh, only when that bill is at most OLD_BILL_MONTHS old (an old rate would understate savings). */
  rate: { rate: number; month: string } | null;
}

export function billSizing(bills: Bill[], fallbackRate: number, window = 12, today: Date = new Date()): BillSizing | null {
  const avg = averageKwh(bills, fallbackRate, window);
  if (!avg) return null;
  const r = latestRate(bills);
  return { avg, kwh: avg.kwh, rate: r && monthsAgo(r.month, today) <= OLD_BILL_MONTHS ? r : null };
}

interface UsesBills {
  monthlyKwh: number;
  assumptions: { ratePhpPerKwh: number; rateDate: string; usageSource?: 'bill' | 'appliances' };
}

/** Where Sizing differs from the bills (only when monthly use comes from bills). Empty when they agree. */
export function billDrift(p: UsesBills, b: BillSizing | null): { kwh: boolean; rate: boolean } {
  if (!b || p.assumptions.usageSource === 'appliances') return { kwh: false, rate: false };
  return {
    kwh: Math.abs(p.monthlyKwh - b.kwh) >= 0.05,
    rate: !!b.rate && (Math.abs(p.assumptions.ratePhpPerKwh - b.rate.rate) >= 0.005 || p.assumptions.rateDate !== b.rate.month),
  };
}

/** Sizing takes the bills' average kWh and, when recent, the newest bill's rate, so its ₱ matches the bill. */
export function applyBillsToSizing<T extends UsesBills>(p: T, b: BillSizing): T {
  return {
    ...p,
    monthlyKwh: b.kwh,
    assumptions: {
      ...p.assumptions,
      usageSource: 'bill',
      ...(b.rate ? { ratePhpPerKwh: b.rate.rate, rateDate: b.rate.month } : {}),
    },
  };
}

/** Plain-words warning when the newest month read from a bill is old (the wrong bill was scanned), else null. */
export function oldBillWarning(months: string[], today: Date = new Date()): string | null {
  if (!months.length) return null;
  const newest = [...months].sort().pop()!;
  const ago = monthsAgo(newest, today);
  if (ago <= OLD_BILL_MONTHS) return null;
  const label = new Date(`${newest.slice(0, 7)}-01T00:00:00Z`).toLocaleDateString('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const age = ago >= 24 ? `${Math.floor(ago / 12)} years` : `${ago} months`;
  return `This bill is for ${label}, ${age} ago. It is used as read, fine for a test design; for a real quote, scan the client's latest electric bill since use and rates may have changed. Savings use today's rate, not the old bill's.`;
}

/** The most recent month with both kWh and ₱: its effective rate. */
export function latestRate(bills: Bill[]): { rate: number; month: string } | null {
  const b = [...bills].sort((x, y) => y.period.localeCompare(x.period)).find((x) => x.rate != null && x.rate > 0);
  return b ? { rate: Math.round(b.rate! * 100) / 100, month: b.period.slice(0, 7) } : null;
}

/**
 * Billy 2026-12-10: a bill month typed into the add row but never added ("Add this bill" not tapped)
 * left the client with no bills and 0 kWh, and Save showed the server's raw "monthly_kwh must be a
 * positive number". Save now adds that row itself. Returns what to add, null when the row is empty,
 * or a plain-words reason when it is only half filled in.
 */
export function typedBillRow(
  row: { month: string; kwh: string; php: string },
  parse: (s: string) => number | null,
): { month: string; kwh: number | null; amountPhp: number | null } | { error: string } | null {
  const month = row.month.trim();
  const kwh = row.kwh.trim() ? parse(row.kwh) : null;
  const amountPhp = row.php.trim() ? parse(row.php) : null;
  if (!month && !row.kwh.trim() && !row.php.trim()) return null;
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: 'Pick the month of the bill you typed in (under Electric bills), then Save again.' };
  if (row.kwh.trim() && (kwh == null || kwh <= 0)) return { error: `The kWh typed for ${month} is not a number above 0. Fix it under Electric bills, then Save again.` };
  if (kwh == null && amountPhp == null) return { error: `Type the kWh (or the amount in ₱) for ${month} under Electric bills, then Save again.` };
  return { month, kwh, amountPhp };
}

/** Shown instead of the server's "monthly_kwh must be a positive number" when there is no monthly use to size from. */
export function noUsageMessage(usageSource: string | undefined): string {
  return usageSource === 'appliances'
    ? 'The appliance list adds up to 0 kWh a month. Add the appliances the house uses in the Appliance list, or switch "Monthly use from" back to Bills, then Save again.'
    : 'This client has no monthly electricity use yet, so there is nothing to size the system from. Under Electric bills, type a month, its kWh and the amount, and tap Add this bill (or scan a bill), or type the "Average monthly use" in the Client card below. Then Save again.';
}

/** The server's validation messages in plain words; anything else is returned unchanged. */
export function plainSaveError(message: string, usageSource: string | undefined): string {
  return /monthly_kwh must be a positive number/.test(message) ? noUsageMessage(usageSource) : message;
}
