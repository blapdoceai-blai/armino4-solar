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
  reissueFreeDays: number;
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
}

export interface Payment {
  id: string;
  productCode: string;
  amountPhp: number;
  status: 'pending' | 'paid' | 'failed';
  method: string | null;
  paidAt: string | null;
  createdAt: string;
}

const PLAN_NAME: Record<PlanCode, string> = { trial: 'Free trial', solo: 'Solo', team: 'Team', enterprise: 'Enterprise' };
export const planName = (p: PlanCode) => PLAN_NAME[p] ?? p;

const METHOD_NAME: Record<string, string> = { gcash: 'GCash', paymaya: 'Maya', card: 'Card', qrph: 'QR Ph', dob: 'Online banking', grab_pay: 'GrabPay' };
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

/** Free trial quotes still usable: none once the trial has ended. */
export const trialLeft = (s: BillingStatus, now = new Date()) => (trialEnded(s, now) ? 0 : Math.max(0, s.trialQuotes - s.trialUsed));

/** Quotes the company can still issue to new clients, or null for unlimited. */
export function quotesLeft(s: BillingStatus, now = new Date()): number | null {
  return planActive(s, now) ? null : trialLeft(s, now) + s.credits;
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Manila' });

/** One line for the top of the Quote and billing screens. */
export function allowanceText(s: BillingStatus, now = new Date()): string {
  if (planActive(s, now)) {
    return s.planUntil ? `${planName(s.plan)} plan, unlimited quotes until ${day(s.planUntil)}.` : `${planName(s.plan)} plan, unlimited quotes.`;
  }
  const parts: string[] = [];
  const t = trialLeft(s, now);
  if (t > 0) parts.push(`${t} free trial quote${t === 1 ? '' : 's'}`);
  if (s.credits > 0) parts.push(`${s.credits} prepaid quote${s.credits === 1 ? '' : 's'}`);
  let ended = s.plan !== 'trial' && s.planUntil ? `Your ${planName(s.plan)} plan ended ${day(s.planUntil)}. ` : '';
  if (s.plan === 'trial' && s.trialUntil && trialEnded(s, now)) ended = `Your free trial ended ${day(s.trialUntil)}. `;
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
  if (days === 0) return { text: 'Free trial ended', urgent: true };
  return { text: `Free trial · ${days} day${days === 1 ? '' : 's'} left`, urgent: days <= 7 };
}

/** Monthly equivalent, e.g. ₱19,900 for 12 months → ₱1,658/month. */
export const perMonth = (p: Product) => (p.kind === 'plan' && p.months ? Math.round(p.pricePhp / p.months) : null);
/** Price per quote of a pack. */
export const perQuote = (p: Product) => (p.kind === 'quotes' && p.quotes ? Math.round(p.pricePhp / p.quotes) : null);

/** Before migration 67 trial_until and trial_days are missing: read the old columns only. */
export async function getBilling(db: SupabaseClient, companyId: string): Promise<BillingStatus> {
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
  return {
    plan: ((bd?.plan as string) ?? 'trial') as PlanCode,
    planUntil: (bd?.plan_until as string | null) ?? null,
    credits: (bd?.quote_credits as number) ?? 0,
    trialUsed: (bd?.trial_used as number) ?? 0,
    trialQuotes: (cd?.trial_quotes as number) ?? 3,
    trialUntil: (bd?.trial_until as string | null) ?? null,
    trialDays: (cd?.trial_days as number) ?? 30,
    reissueFreeDays: (cd?.reissue_free_days as number) ?? 90,
  };
}

export async function listProducts(db: SupabaseClient): Promise<Product[]> {
  const { data, error } = await db
    .from('billing_products')
    .select('code, name, kind, plan, quotes, months, price_php, note')
    .eq('active', true)
    .order('sort_order');
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ ...r, pricePhp: Number(r.price_php) }) as Product);
}

/** Owners only (RLS); others get an empty list. */
export async function listPayments(db: SupabaseClient): Promise<Payment[]> {
  const { data, error } = await db
    .from('billing_payments')
    .select('id, product_code, amount_php, status, payment_method, paid_at, created_at')
    .neq('status', 'failed')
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
  }));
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
