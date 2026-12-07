import type { BillExtraction } from './schema.ts';

/** A row ready for public.bills (company_id/client_id are added by the caller). */
export interface BillRow {
  period: string; // YYYY-MM-01
  kwh: number | null;
  amount_php: number | null;
  rate: number | null;
  parsed_by: 'claude';
  confirmed: false;
  image_path: string | null;
  parsed_raw: unknown;
}

export interface Normalized {
  current: BillRow | null;
  history: BillRow[];
  warnings: string[];
}

/** Plausible PH effective residential rate band, ₱/kWh (Meralco Nov 2026 ≈ ₱16.82, co-ops ~₱9.85–16.57 Jun 2026). Outside it, ask the user to check. */
export const RATE_BAND_PHP: [number, number] = [8, 25];

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** Bills read before 2026-12-07 only have is_meralco_bill. */
export function isElectricBill(e: Partial<Pick<BillExtraction, 'is_electric_bill'>> & { is_meralco_bill?: boolean }): boolean {
  return e.is_electric_bill ?? e.is_meralco_bill ?? false;
}

/** The billing month is the month the service period ends in. */
export function billingMonth(e: BillExtraction): string | null {
  const d = e.billing_period_end ?? e.billing_period_start;
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  return `${d.slice(0, 7)}-01`;
}

export function normalizeExtraction(e: BillExtraction, imagePath: string | null): Normalized {
  const warnings: string[] = [...e.readability_issues];
  if (!isElectricBill(e)) warnings.push('This does not look like an electric bill — check the upload.');

  const period = billingMonth(e);
  const amount = e.current_charges_php ?? e.total_amount_due_php;
  if (e.current_charges_php == null && e.total_amount_due_php != null)
    warnings.push('Current charges not found; used total amount due, which may include arrears.');

  let rate: number | null = null;
  if (e.kwh_consumed && e.kwh_consumed > 0 && amount != null) {
    rate = round(amount / e.kwh_consumed, 4);
    if (rate < RATE_BAND_PHP[0] || rate > RATE_BAND_PHP[1])
      warnings.push(`Effective rate ₱${rate.toFixed(2)}/kWh is outside ₱${RATE_BAND_PHP[0]}–${RATE_BAND_PHP[1]} — check kWh and amount.`);
    const printed = e.printed_rate_php_per_kwh;
    if (printed != null && printed > 0 && Math.abs(rate - printed) / printed > 0.02)
      warnings.push(`Computed rate ₱${rate.toFixed(2)}/kWh differs from the printed ₱${printed.toFixed(2)}/kWh — check kWh and amount.`);
  }

  let current: BillRow | null = null;
  if (!period) warnings.push('Billing period not found — enter the month manually.');
  else if (e.kwh_consumed == null && amount == null) warnings.push('Neither kWh nor amount found — enter them manually.');
  else
    current = {
      period,
      kwh: e.kwh_consumed,
      amount_php: amount,
      rate,
      parsed_by: 'claude',
      confirmed: false,
      image_path: imagePath,
      parsed_raw: e,
    };

  if (e.consumption_history.some((h) => h.approximate))
    warnings.push('Past months were read from the bill chart, which rounds to the nearest 100 kWh — confirm or replace them with exact bills.');

  const seen = new Set(period ? [period] : []);
  const history: BillRow[] = [];
  for (const h of e.consumption_history) {
    if (!/^\d{4}-\d{2}$/.test(h.month) || !(h.kwh >= 0)) continue;
    const p = `${h.month}-01`;
    if (seen.has(p)) continue;
    seen.add(p);
    history.push({ period: p, kwh: h.kwh, amount_php: null, rate: null, parsed_by: 'claude', confirmed: false, image_path: imagePath, parsed_raw: { source: 'consumption_history', ...h } });
  }
  history.sort((a, b) => a.period.localeCompare(b.period));
  return { current, history: history.slice(-11), warnings };
}
