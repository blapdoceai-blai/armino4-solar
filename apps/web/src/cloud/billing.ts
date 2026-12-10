/**
 * Plan, free trial and prepaid quotes of the signed-in company (migration 31). The browser only
 * reads; payments go through the billing-checkout function and PayMongo, and quotes are counted by
 * create-quote on the server.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export type PlanCode = 'trial' | 'solo' | 'team' | 'enterprise';

export interface BillingStatus {
  plan: PlanCode;
  planUntil: string | null;
  credits: number;
  trialUsed: number;
  trialQuotes: number;
  /** When the free trial quotes stop counting (migration 67); null before that migration. */
  trialUntil: string | null;
  /** Trial length for new sign-ups (billing_config.trial_days). */
  trialDays: number;
  /** A new free trial starts this many days after the last one ended (migration 81); 0 or missing = never. */
  trialRestartDays?: number;
  reissueFreeDays: number;
  /** Solo fair-use cap per calendar month (migration 79); null on other plans or before it. */
  monthCap?: number | null;
  /** Plan quotes used this calendar month (Manila). */
  monthUsed?: number;
}

export interface Product {
  code: string;
  name: string;
  kind: 'quotes' | 'plan';
  plan: PlanCode | null;
  quotes: number | null;
  months: number | null;
  pricePhp: number;
  note: string | null;
  /** Sold only while this plan runs (migration 79: the ₱150 Solo extra quote). */
  forPlan?: PlanCode | null;
}

export interface Payment {
  id: string;
  productCode: string;
  amountPhp: number;
  status: 'pending' | 'paid' | 'failed';
  method: string | null;
  paidAt: string | null;
  createdAt: string;
  /** 'paymongo' or 'manual' (GCash / bank transfer confirmed by the ARMINO4 team, migration 71). */
  provider: string;
  payerRef: string | null;
  reviewNote: string | null;
}

const PLAN_NAME: Record<PlanCode, string> = { trial: 'Free trial', solo: 'Solo', team: 'Team', enterprise: 'Enterprise' };
export const planName = (p: PlanCode) => PLAN_NAME[p] ?? p;

const METHOD_NAME: Record<string, string> = { gcash: 'GCash', paymaya: 'Maya', card: 'Card', qrph: 'QR Ph', dob: 'Online banking', grab_pay: 'GrabPay', bank: 'Bank transfer' };
export const methodName = (m: string | null) => (m ? (METHOD_NAME[m] ?? m) : '');

/** Is a paid plan running on this date? Enterprise without an end date always is. */
export function planActive(s: BillingStatus, now = new Date()): boolean {
  if (s.plan === 'trial') return false;
  if (!s.planUntil) return s.plan === 'enterprise';
  return new Date(s.planUntil) > now;
}

/** Has the 30-day trial run out? */
export const trialEnded = (s: BillingStatus, now = new Date()) => s.trialUntil != null && new Date(s.trialUntil) <= now;

/** Whole days left in the trial (today counts while any time is left), or null when there is no end date. */
export function trialDaysLeft(s: BillingStatus, now = new Date()): number | null {
  if (!s.trialUntil) return null;
  const ms = new Date(s.trialUntil).getTime() - now.getTime();
  return ms <= 0 ? 0 : Math.ceil(ms / 86_400_000);
}

/** When a trial company's next free trial starts (trial end + trialRestartDays), or null. */
export function trialRestartsOn(s: BillingStatus): string | null {
  if (s.plan !== 'trial' || !s.trialUntil || !s.trialRestartDays) return null;
  return new Date(new Date(s.trialUntil).getTime() + s.trialRestartDays * 86_400_000).toISOString();
}

/** Free trial quotes still usable: none once the trial has ended. */
export const trialLeft = (s: BillingStatus, now = new Date()) => (trialEnded(s, now) ? 0 : Math.max(0, s.trialQuotes - s.trialUsed));

/** Solo quotes left this month under the fair-use cap, or null when there is no cap (migration 79). */
export function monthLeft(s: BillingStatus, now = new Date()): number | null {
  if (!planActive(s, now) || s.monthCap == null) return null;
  return Math.max(0, s.monthCap - (s.monthUsed ?? 0));
}

/** The 1st of next month, e.g. "January 1" (when the Solo cap resets, Manila time). */
export function capResetText(now = new Date()): string {
  const m = new Date(now.getTime() + 8 * 3600_000); // Manila
  const next = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
  return next.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Quotes the company can still issue to new clients, or null for unlimited. */
export function quotesLeft(s: BillingStatus, now = new Date()): number | null {
  if (planActive(s, now)) {
    const m = monthLeft(s, now);
    return m == null ? null : m + trialLeft(s, now) + s.credits;
  }
  return trialLeft(s, now) + s.credits;
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' });

/** One line for the top of the Quote and billing screens. */
export function allowanceText(s: BillingStatus, now = new Date()): string {
  if (planActive(s, now)) {
    const until = s.planUntil ? ` until ${day(s.planUntil)}` : '';
    if (s.monthCap == null) return `${planName(s.plan)} plan, unlimited quotes${until}.`;
    const used = Math.min(s.monthUsed ?? 0, s.monthCap);
    const extra = s.credits > 0 ? ` ${s.credits} extra quote${s.credits === 1 ? '' : 's'} left.` : '';
    const atCap = used >= s.monthCap && s.credits === 0 ? ` Buy extra quotes (₱150 each) or wait until ${capResetText(now)}.` : '';
    return `${planName(s.plan)} plan${until}: ${used} of ${s.monthCap} quotes used this month.${extra}${atCap}`;
  }
  const parts: string[] = [];
  const t = trialLeft(s, now);
  if (t > 0) parts.push(`${t} free trial quote${t === 1 ? '' : 's'}`);
  if (s.credits > 0) parts.push(`${s.credits} prepaid quote${s.credits === 1 ? '' : 's'}`);
  let ended = s.plan !== 'trial' && s.planUntil ? `Your ${planName(s.plan)} plan ended ${day(s.planUntil)}. ` : '';
  if (s.plan === 'trial' && s.trialUntil && trialEnded(s, now)) ended = `Your free trial ended ${day(s.trialUntil)}. `;
  const restarts = trialRestartsOn(s);
  if (!parts.length && restarts)
    return `${ended}No quotes left. Buy quotes (₱250 each) or choose a plan under Plan & billing. Your free trial starts again on ${day(restarts)}.`;
  if (!parts.length) return `${ended}No quotes left. Choose a plan or buy quotes under Plan & billing.`;
  const days = t > 0 ? trialDaysLeft(s, now) : null;
  const clock = days != null && s.trialUntil ? ` Free trial: ${days} day${days === 1 ? '' : 's'} left (ends ${day(s.trialUntil)}).` : '';
  return `${ended}${parts.join(' and ')} left.${clock}`;
}

/**
 * Short header chip while the company is on the free trial, e.g. "Free trial · 12 days left";
 * urgent in the last 7 days and once it has ended. Null on a paid plan or before migration 67.
 */
export function trialBadge(s: BillingStatus, now = new Date()): { text: string; urgent: boolean } | null {
  if (s.plan !== 'trial' || !s.trialUntil) return null;
  const days = trialDaysLeft(s, now) ?? 0;
  const restarts = trialRestartsOn(s);
  if (days === 0) return { text: restarts ? `Free trial ended · starts again ${day(restarts)}` : 'Free trial ended', urgent: true };
  return { text: `Free trial · ${days} day${days === 1 ? '' : 's'} left`, urgent: days <= 7 };
}

/** Monthly equivalent, e.g. ₱19,900 for 12 months → ₱1,658/month. */
export const perMonth = (p: Product) => (p.kind === 'plan' && p.months ? Math.round(p.pricePhp / p.months) : null);
/** Price per quote of a pack. */
export const perQuote = (p: Product) => (p.kind === 'quotes' && p.quotes ? Math.round(p.pricePhp / p.quotes) : null);

/** Before migration 67 trial_until and trial_days are missing: read the old columns only. */
export async function getBilling(db: SupabaseClient, companyId: string): Promise<BillingStatus> {
  // Migration 81: start a new free trial if one is due (2 months after the last ended). Missing before it.
  try {
    await db.rpc('refresh_my_trial');
  } catch {
    /* before migration 81 */
  }
  const read = (withTrialEnd: boolean) =>
    Promise.all([
      db
        .from('company_billing')
        .select(withTrialEnd ? 'plan, plan_until, quote_credits, trial_used, trial_until' : 'plan, plan_until, quote_credits, trial_used')
        .eq('company_id', companyId)
        .maybeSingle(),
      db.from('billing_config').select(withTrialEnd ? 'trial_quotes, reissue_free_days, trial_days' : 'trial_quotes, reissue_free_days').maybeSingle(),
    ]);
  let [b, cfg] = await read(true);
  if (/trial_until|trial_days/.test(`${b.error?.message ?? ''} ${cfg.error?.message ?? ''}`)) [b, cfg] = await read(false);
  if (b.error) throw new Error(b.error.message);
  if (cfg.error) throw new Error(cfg.error.message);
  const bd = (b.data ?? null) as Record<string, unknown> | null;
  const cd = (cfg.data ?? null) as Record<string, unknown> | null;
  const status: BillingStatus = {
    plan: ((bd?.plan as string) ?? 'trial') as PlanCode,
    planUntil: (bd?.plan_until as string | null) ?? null,
    credits: (bd?.quote_credits as number) ?? 0,
    trialUsed: (bd?.trial_used as number) ?? 0,
    trialQuotes: (cd?.trial_quotes as number) ?? 3,
    trialUntil: (bd?.trial_until as string | null) ?? null,
    trialDays: (cd?.trial_days as number) ?? 30,
    reissueFreeDays: (cd?.reissue_free_days as number) ?? 90,
  };
  const restart = await db.from('billing_config').select('trial_restart_days').maybeSingle();
  const rd = (restart.data as Record<string, unknown> | null)?.trial_restart_days;
  if (!restart.error && typeof rd === 'number') status.trialRestartDays = rd;
  // Solo fair-use cap (migration 79): the cap and this month's plan quotes. Missing before migration 79.
  if (status.plan === 'solo') {
    const [capRow, used] = await Promise.all([
      db.from('billing_config').select('solo_quotes_per_month').maybeSingle(),
      db.from('quote_usage').select('id', { count: 'exact', head: true }).eq('company_id', companyId).eq('counted_as', 'plan').gte('created_at', manilaMonthStart()),
    ]);
    const cap = (capRow.data as Record<string, unknown> | null)?.solo_quotes_per_month;
    if (!capRow.error && typeof cap === 'number') {
      status.monthCap = cap;
      status.monthUsed = used.count ?? 0;
    }
  }
  return status;
}

/** 12:00 AM on the 1st of this month in Manila, as an ISO time (UTC). */
export function manilaMonthStart(now = new Date()): string {
  const m = new Date(now.getTime() + 8 * 3600_000);
  return new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), 1) - 8 * 3600_000).toISOString();
}

export async function listProducts(db: SupabaseClient): Promise<Product[]> {
  const read = (withForPlan: boolean) =>
    db
      .from('billing_products')
      .select(withForPlan ? 'code, name, kind, plan, quotes, months, price_php, note, for_plan' : 'code, name, kind, plan, quotes, months, price_php, note')
      .eq('active', true)
      .order('sort_order');
  let { data, error } = await read(true);
  // Before migration 79 there is no for_plan column.
  if (error && /for_plan/.test(error.message)) ({ data, error } = await read(false));
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as Record<string, unknown>[]).map(
    (r) => ({ ...r, pricePhp: Number(r.price_php), forPlan: (r.for_plan as PlanCode | null | undefined) ?? null }) as unknown as Product,
  );
}

/** Products this company can buy now: a for_plan product (the ₱150 Solo extra quote) only while that plan runs. */
export const buyable = (products: Product[], s: BillingStatus | null, now = new Date()): Product[] =>
  products.filter((p) => !p.forPlan || (!!s && s.plan === p.forPlan && planActive(s, now)));

/** Owners only (RLS); others get an empty list. */
export async function listPayments(db: SupabaseClient): Promise<Payment[]> {
  const { data, error } = await db
    .from('billing_payments')
    .select('id, product_code, amount_php, status, payment_method, paid_at, created_at, provider, payer_ref, review_note')
    // Failed PayMongo checkouts are noise; a manual payment marked not received stays so the owner sees why.
    .or('status.neq.failed,provider.eq.manual')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({
    id: r.id,
    productCode: r.product_code,
    amountPhp: Number(r.amount_php),
    status: r.status,
    method: r.payment_method,
    paidAt: r.paid_at,
    createdAt: r.created_at,
    provider: r.provider ?? 'paymongo',
    payerRef: r.payer_ref ?? null,
    reviewNote: r.review_note ?? null,
  }));
}

/** Status words on the owner's Payments table. */
export function paymentStatusText(p: Pick<Payment, 'status' | 'provider'>): string {
  if (p.status === 'paid') return 'Paid';
  if (p.provider === 'manual') return p.status === 'pending' ? 'Waiting for ARMINO4 to confirm' : 'Not received';
  return 'Not completed';
}

const rpcError = (e: { message: string }) => new Error(e.message);

/** Owner: "I've paid" by GCash or bank transfer (migration 71). Returns the payment id. */
export async function requestManualPayment(db: SupabaseClient, productCode: string, payerRef: string, method: 'gcash' | 'bank', payerName: string): Promise<string> {
  const { data, error } = await db.rpc('request_manual_payment', { p_product: productCode, p_payer_ref: payerRef, p_method: method, p_payer_name: payerName });
  if (error) throw rpcError(error);
  return data as string;
}

export interface ManualPaymentRow {
  id: string;
  companyId: string;
  companyName: string;
  ownerEmail: string | null;
  productName: string;
  amountPhp: number;
  method: string | null;
  payerRef: string | null;
  payerName: string | null;
  status: 'pending' | 'paid' | 'failed';
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
  plan: PlanCode | null;
  planUntil: string | null;
  credits: number | null;
}

/** ARMINO4 team only: manual payments, waiting ones first. */
export async function listManualPayments(db: SupabaseClient): Promise<ManualPaymentRow[]> {
  const { data, error } = await db.rpc('list_manual_payments', { p_status: null });
  if (error) throw rpcError(error);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string,
    companyId: r.company_id as string,
    companyName: r.company_name as string,
    ownerEmail: (r.owner_email as string | null) ?? null,
    productName: r.product_name as string,
    amountPhp: Number(r.amount_php),
    method: (r.payment_method as string | null) ?? null,
    payerRef: (r.payer_ref as string | null) ?? null,
    payerName: (r.payer_name as string | null) ?? null,
    status: r.status as ManualPaymentRow['status'],
    createdAt: r.created_at as string,
    reviewedAt: (r.reviewed_at as string | null) ?? null,
    reviewNote: (r.review_note as string | null) ?? null,
    plan: (r.plan as PlanCode | null) ?? null,
    planUntil: (r.plan_until as string | null) ?? null,
    credits: r.quote_credits == null ? null : Number(r.quote_credits),
  }));
}

export async function confirmManualPayment(db: SupabaseClient, id: string): Promise<void> {
  const { data, error } = await db.rpc('confirm_manual_payment', { p_id: id });
  if (error) throw rpcError(error);
  if (data && data.applied === false) throw new Error(`Not applied: ${data.reason ?? 'unknown reason'}`);
}

export async function rejectManualPayment(db: SupabaseClient, id: string, note: string): Promise<void> {
  const { error } = await db.rpc('reject_manual_payment', { p_id: id, p_note: note });
  if (error) throw rpcError(error);
}

/** Opens a PayMongo checkout for the product and returns the page to send the owner to. */
export async function startCheckout(db: SupabaseClient, productCode: string): Promise<string> {
  const { data, error } = await db.functions.invoke('billing-checkout', { body: { product_code: productCode } });
  if (error) {
    let msg = error.message;
    try {
      const body = await (error as { context?: Response }).context?.json();
      if (body?.error) msg = body.error;
    } catch {
      /* keep the generic message */
    }
    throw new Error(msg);
  }
  if (!data?.checkout_url) throw new Error('PayMongo did not return a payment page');
  return data.checkout_url as string;
}

/**
 * Asks PayMongo about this company's pending payments and credits any that were paid (owner only).
 * Backup for PayMongo's webhook. Returns how many were credited; 0 on any error.
 */
export async function checkPendingPayments(db: SupabaseClient): Promise<number> {
  const { data, error } = await db.functions.invoke('billing-checkout', { body: { check: true } });
  if (error) return 0;
  return Number(data?.credited ?? 0);
}

/** What PayMongo's return address says: ?billing=paid or ?billing=cancelled. Clears it from the address bar. */
export function takeReturnFlag(loc: Location = window.location, hist: History = window.history): 'paid' | 'cancelled' | null {
  const q = new URLSearchParams(loc.search);
  const v = q.get('billing');
  if (v !== 'paid' && v !== 'cancelled') return null;
  q.delete('billing');
  q.delete('payment');
  const rest = q.toString();
  hist.replaceState(null, '', `${loc.pathname}${rest ? `?${rest}` : ''}${loc.hash}`);
  return v;
}

/** Free-trial client allowance (migration 88): 3 clients, plus one per prepaid quote. Null on a paid plan or before migration 88. */
export interface TrialClients {
  limit: number;
  added: number;
  room: number;
  trialQuotes: number;
}

export async function getTrialClients(db: SupabaseClient): Promise<TrialClients | null> {
  const r = await db.rpc('my_trial_clients');
  if (r.error || !r.data) return null;
  const d = r.data as Record<string, unknown>;
  return { limit: Number(d.limit ?? 0), added: Number(d.added ?? 0), room: Number(d.room ?? 0), trialQuotes: Number(d.trial_quotes ?? d.limit ?? 3) };
}

/** Line under "New client" on the free trial, e.g. "Free trial: 2 of 3 clients added." */
export function trialClientsText(t: TrialClients): string {
  if (t.room > 0) return `Free trial: ${Math.min(t.added, t.limit)} of ${t.limit} clients added.`;
  return `Your free trial includes ${t.trialQuotes} clients, and you have added them. To add another client, choose Solo (₱1,990 a month) or Team (₱4,990 a month), or buy a quote (₱250), under Plan & billing.`;
}
