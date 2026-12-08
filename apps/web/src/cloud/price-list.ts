/**
 * Opening a client's purchasing list (migration 77, Billy 8 Dec 2026).
 *
 * Free and unlimited: bill, sizing (kWp, battery kWh), safety checks and a rough price range.
 * Counted as 1 quote: opening the itemised purchasing list with prices for a client. Opening it again for
 * that client, and issuing its quote, are then free (same re-issue rule as quotes). An active plan
 * opens everything. The database enforces it: before opening, the shared supplier prices, purchasing
 * lists and quotes of that client are not readable at all.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export interface PriceListStatus {
  open: boolean;
  planActive: boolean;
  /** What opening would use: 'trial' | 'credit' | 'reissue', or null when nothing is left. */
  wouldCountAs: string | null;
  /** Why opening is refused (no quotes left, trial or plan ended). */
  reason: string | null;
  trialLeft: number | null;
  credits: number | null;
}

/** Before migration 77 the functions are missing: everything stays open, as before. */
const missing = (m: string) => /price_list_status|open_price_list|function .* does not exist|Could not find the function/i.test(m);
const OPEN: PriceListStatus = { open: true, planActive: false, wouldCountAs: null, reason: null, trialLeft: null, credits: null };

function toStatus(d: Record<string, unknown> | null): PriceListStatus {
  return {
    open: d?.open === true,
    planActive: d?.plan_active === true,
    wouldCountAs: (d?.would_count_as as string | null) ?? (d?.counted_as as string | null) ?? null,
    reason: (d?.reason as string | null) ?? null,
    trialLeft: d?.trial_left == null ? null : Number(d.trial_left),
    credits: d?.credits == null ? null : Number(d.credits),
  };
}

export async function priceListStatus(db: SupabaseClient, clientId: string): Promise<PriceListStatus> {
  const { data, error } = await db.rpc('price_list_status', { p_client: clientId });
  if (error) {
    if (missing(error.message)) return OPEN;
    throw new Error(error.message);
  }
  return toStatus(data as Record<string, unknown>);
}

/** Opens the list (counts 1 quote unless already open or on a plan). */
export async function openPriceList(db: SupabaseClient, clientId: string): Promise<PriceListStatus> {
  const { data, error } = await db.rpc('open_price_list', { p_client: clientId });
  if (error) {
    if (missing(error.message)) return OPEN;
    throw new Error(error.message);
  }
  return toStatus(data as Record<string, unknown>);
}

export interface RoughRates {
  perKwpLow: number;
  perKwpHigh: number;
  perBatteryKwhLow: number;
  perBatteryKwhHigh: number;
  /** The company's own rates (migration 78), not the ARMINO4 default. */
  own?: boolean;
}
/** Defaults of migration 77 (used until it runs, or when the row cannot be read). */
export const DEFAULT_ROUGH_RATES: RoughRates = { perKwpLow: 50_000, perKwpHigh: 70_000, perBatteryKwhLow: 9_000, perBatteryKwhHigh: 14_000 };

/** The ARMINO4 default rates (billing_config, migration 77). */
export async function roughRates(db: SupabaseClient): Promise<RoughRates> {
  const { data, error } = await db
    .from('billing_config')
    .select('rough_php_per_kwp_low, rough_php_per_kwp_high, rough_php_per_battery_kwh_low, rough_php_per_battery_kwh_high')
    .maybeSingle();
  if (error || !data) return DEFAULT_ROUGH_RATES;
  const d = data as Record<string, unknown>;
  return {
    perKwpLow: Number(d.rough_php_per_kwp_low),
    perKwpHigh: Number(d.rough_php_per_kwp_high),
    perBatteryKwhLow: Number(d.rough_php_per_battery_kwh_low),
    perBatteryKwhHigh: Number(d.rough_php_per_battery_kwh_high),
  };
}

/** companies.rough_rates (migration 78) to rates, or null when unset or unreadable. */
export function ownRatesFromRow(v: unknown): RoughRates | null {
  if (!v || typeof v !== 'object') return null;
  const d = v as Record<string, unknown>;
  const n = (k: string) => (typeof d[k] === 'number' ? (d[k] as number) : NaN);
  const r = { perKwpLow: n('per_kwp_low'), perKwpHigh: n('per_kwp_high'), perBatteryKwhLow: n('per_battery_kwh_low'), perBatteryKwhHigh: n('per_battery_kwh_high') };
  return Object.values(r).every(Number.isFinite) ? { ...r, own: true } : null;
}

export const ownRatesToRow = (r: RoughRates) => ({
  per_kwp_low: r.perKwpLow,
  per_kwp_high: r.perKwpHigh,
  per_battery_kwh_low: r.perBatteryKwhLow,
  per_battery_kwh_high: r.perBatteryKwhHigh,
});

/** Migration 78 (Billy 8 Dec 2026): the company's own rates, null when it uses the default (or before migration 78). */
export async function companyRoughRates(db: SupabaseClient, companyId: string): Promise<RoughRates | null> {
  const { data, error } = await db.from('companies').select('rough_rates').eq('id', companyId).maybeSingle();
  if (error || !data) return null;
  return ownRatesFromRow((data as Record<string, unknown>).rough_rates);
}

/** The rates the price range uses: the company's own when set, else the ARMINO4 default. */
export async function effectiveRoughRates(db: SupabaseClient, companyId: string): Promise<RoughRates> {
  const [own, def] = await Promise.all([companyRoughRates(db, companyId), roughRates(db)]);
  return own ?? def;
}

/** Owner only (RLS). null = back to the ARMINO4 default. Returns false when the row was not updated. */
export async function saveCompanyRoughRates(db: SupabaseClient, companyId: string, r: RoughRates | null): Promise<boolean> {
  const { data, error } = await db
    .from('companies')
    .update({ rough_rates: r ? ownRatesToRow(r) : null })
    .eq('id', companyId)
    .select('id');
  if (error) throw new Error(/rough_rates_check/.test(error.message) ? 'Each low rate must be at most its high rate, and the per kWp high rate above zero.' : error.message);
  return (data ?? []).length > 0;
}
