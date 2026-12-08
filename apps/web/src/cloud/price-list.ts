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
}
/** Defaults of migration 77 (used until it runs, or when the row cannot be read). */
export const DEFAULT_ROUGH_RATES: RoughRates = { perKwpLow: 50_000, perKwpHigh: 70_000, perBatteryKwhLow: 9_000, perBatteryKwhHigh: 14_000 };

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
