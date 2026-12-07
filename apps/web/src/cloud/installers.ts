import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlanCode } from './billing';
import type { InstallerRow } from '../installers';

/** ARMINO4 team only (the server refuses everyone else): one row of counts per installer company. */
export async function listInstallers(db: SupabaseClient, includeTest: boolean): Promise<InstallerRow[]> {
  const { data, error } = await db.rpc('list_installers', { p_include_test: includeTest });
  if (error) throw new Error(error.message);
  const n = (v: unknown) => (v == null ? 0 : Number(v));
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    companyId: r.company_id as string,
    companyName: r.company_name as string,
    region: (r.region as string | null) ?? null,
    createdAt: r.created_at as string,
    isTest: !!r.is_test,
    ownerEmail: (r.owner_email as string | null) ?? null,
    plan: (r.plan as PlanCode) ?? 'trial',
    planUntil: (r.plan_until as string | null) ?? null,
    trialUntil: (r.trial_until as string | null) ?? null,
    trialQuotesLeft: n(r.trial_quotes_left),
    quoteCredits: n(r.quote_credits),
    users: n(r.users),
    maxUsers: r.max_users == null ? null : Number(r.max_users),
    lastActive: (r.last_active as string | null) ?? null,
    clients: n(r.clients),
    quotesThisMonth: n(r.quotes_this_month),
    quotesTotal: n(r.quotes_total),
    paidQuotesThisMonth: n(r.paid_quotes_this_month),
    payments: n(r.payments),
    paidPhp: n(r.paid_php),
    lastPaidAt: (r.last_paid_at as string | null) ?? null,
    paymentsWaiting: n(r.payments_waiting),
  }));
}

/** Marks this user as using the app now (the server stamps at most every 10 minutes). Never throws. */
export async function touchLastSeen(db: SupabaseClient): Promise<void> {
  try {
    await db.rpc('touch_last_seen');
  } catch {
    // Before migration 73, or offline: nothing to do.
  }
}

export async function setCompanyTest(db: SupabaseClient, companyId: string, isTest: boolean): Promise<void> {
  const { error } = await db.rpc('set_company_test', { p_company: companyId, p_is_test: isTest });
  if (error) throw new Error(error.message);
}
