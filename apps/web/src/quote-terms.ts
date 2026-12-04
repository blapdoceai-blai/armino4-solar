/**
 * Standard labour and permit prices merged with the terms typed on this quote.
 * Order: a price typed on this quote > the company's standard prices > the app's recommendation
 * (labour 10 % and permits 4 % of each option's equipment cost; engine RECOMMENDED_*).
 */
import {
  RECOMMENDED_LABOR,
  RECOMMENDED_PERMITS,
  optionLaborPhp,
  optionPermitsPhp,
  type LaborRates,
  type PermitRates,
} from '@armino4/solar-engine';
import { DEFAULT_PRICING, parsePricingTerms, type PricingTerms } from '@armino4/solar-engine';
import { defaultTerms, type QuoteTermsInput } from './state';

/** The company's turnkey pricing defaults (companies.pricing_defaults); empty or broken = doc 07 placeholders. */
export function pricingFromRow(j: unknown): { pricing: PricingTerms; updatedOn: string | null; set: boolean } {
  const o = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : {};
  const { updatedOn, ...rest } = o;
  const p = parsePricingTerms(rest);
  return { pricing: typeof p === 'string' ? DEFAULT_PRICING : p, updatedOn: typeof updatedOn === 'string' ? updatedOn : null, set: Object.keys(rest).length > 0 };
}

/** Per-quote fields (tier, structures) are not company defaults. */
export function pricingToRow(p: PricingTerms, updatedOn: string): Record<string, unknown> {
  const { mobilizationTier: _t, structuresPhp: _s, ...rates } = p;
  return { ...rates, mobilizationTier: 'T1', structuresPhp: 0, updatedOn };
}

export interface CompanyRates {
  laborPerKwpPhp: number;
  laborFixedPhp: number;
  /** Share of each option's equipment cost (0.1 = 10 %). */
  laborPct: number;
  permitsPhp: number;
  permitsPct: number;
  updatedOn: string | null;
  /** Company quote defaults (Company tab): used when a client's quote terms were never changed. Null = app default. */
  markupPct?: number | null;
  contingencyPct?: number | null;
  validityDays?: number | null;
  workmanship?: string;
  notes?: string;
  /** Warn when a quote uses a supplier price older than this many days (old-prices.ts). Null = app default (60). */
  oldPriceDays?: number | null;
}

export const NO_RATES: CompanyRates = { laborPerKwpPhp: 0, laborFixedPhp: 0, laborPct: 0, permitsPhp: 0, permitsPct: 0, updatedOn: null };

/** The app's recommendation as company rates (for prefilling the standard-prices card). */
export const RECOMMENDED_RATES: CompanyRates = {
  laborPerKwpPhp: RECOMMENDED_LABOR.perKwpPhp,
  laborFixedPhp: RECOMMENDED_LABOR.fixedPhp,
  laborPct: RECOMMENDED_LABOR.pctOfEquipment ?? 0,
  permitsPhp: RECOMMENDED_PERMITS.fixedPhp,
  permitsPct: RECOMMENDED_PERMITS.pctOfEquipment ?? 0,
  updatedOn: null,
};

const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);

// Absent (undefined) when not set, so rows from before the Company tab read exactly as before.
const opt = (x: unknown, max: number) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? x : undefined);
const str = (x: unknown, max: number) => (typeof x === 'string' && x.trim() ? x.slice(0, max) : undefined);

export const ratesFromRow = (j: unknown): CompanyRates => {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  return {
    markupPct: opt(o.markup_pct, 5),
    contingencyPct: opt(o.contingency_pct, 1),
    validityDays: opt(o.validity_days, 365),
    workmanship: str(o.workmanship_warranty, 120),
    notes: str(o.quote_notes, 1500),
    oldPriceDays: typeof o.old_price_days === 'number' && o.old_price_days > 0 ? Math.round(o.old_price_days) : undefined,
    laborPerKwpPhp: n(o.labor_per_kwp_php),
    laborFixedPhp: n(o.labor_fixed_php),
    laborPct: Math.min(1, n(o.labor_pct_of_equipment)),
    permitsPhp: n(o.permits_php),
    permitsPct: Math.min(1, n(o.permits_pct_of_equipment)),
    updatedOn: typeof o.updated_on === 'string' ? o.updated_on : null,
  };
};

export const ratesToRow = (r: CompanyRates) => ({
  labor_per_kwp_php: r.laborPerKwpPhp,
  labor_fixed_php: r.laborFixedPhp,
  labor_pct_of_equipment: r.laborPct,
  permits_php: r.permitsPhp,
  permits_pct_of_equipment: r.permitsPct,
  updated_on: r.updatedOn,
  ...(r.markupPct != null ? { markup_pct: r.markupPct } : {}),
  ...(r.contingencyPct != null ? { contingency_pct: r.contingencyPct } : {}),
  ...(r.validityDays != null ? { validity_days: r.validityDays } : {}),
  ...(r.workmanship?.trim() ? { workmanship_warranty: r.workmanship.trim() } : {}),
  ...(r.notes?.trim() ? { quote_notes: r.notes.trim() } : {}),
  ...(r.oldPriceDays != null ? { old_price_days: r.oldPriceDays } : {}),
});

/**
 * A client's quote terms before anyone changes them: the app defaults with the company's own
 * markup, contingency, validity, workmanship warranty and standard notes where it set them.
 */
export function companyTerms(r: CompanyRates | null): QuoteTermsInput {
  const d = defaultTerms();
  if (!r) return d;
  return {
    ...d,
    ...(r.markupPct != null ? { markupPct: r.markupPct } : {}),
    ...(r.contingencyPct != null ? { contingencyPct: r.contingencyPct } : {}),
    ...(r.validityDays != null ? { validityDays: Math.max(1, Math.round(r.validityDays)) } : {}),
    warranties: r.workmanship?.trim() ? { workmanship: r.workmanship.trim() } : {},
    ...(r.notes?.trim() ? { notes: r.notes.trim() } : {}),
  };
}

export const hasLaborRates = (r: CompanyRates) => r.laborPerKwpPhp > 0 || r.laborFixedPhp > 0 || r.laborPct > 0;
export const hasPermitRates = (r: CompanyRates) => r.permitsPhp > 0 || r.permitsPct > 0;

export type PriceSource = 'typed' | 'company' | 'recommended';

export const laborRatesOf = (r: CompanyRates): LaborRates => ({ perKwpPhp: r.laborPerKwpPhp, fixedPhp: r.laborFixedPhp, pctOfEquipment: r.laborPct });
export const permitRatesOf = (r: CompanyRates): PermitRates => ({ fixedPhp: r.permitsPhp, pctOfEquipment: r.permitsPct });

/** Where labour and permits come from on this quote. */
export function priceSources(t: QuoteTermsInput, r: CompanyRates | null): { labor: PriceSource; permits: PriceSource } {
  const rr = r ?? NO_RATES;
  return {
    labor: t.laborManual ? 'typed' : hasLaborRates(rr) ? 'company' : 'recommended',
    permits: t.permitsManual ? 'typed' : hasPermitRates(rr) ? 'company' : 'recommended',
  };
}

/** The rates behind each source (typed → none). */
export function ratesFor(t: QuoteTermsInput, r: CompanyRates | null): { labor?: LaborRates; permits?: PermitRates } {
  const src = priceSources(t, r);
  const rr = r ?? NO_RATES;
  return {
    labor: src.labor === 'typed' ? undefined : src.labor === 'company' ? laborRatesOf(rr) : RECOMMENDED_LABOR,
    permits: src.permits === 'typed' ? undefined : src.permits === 'company' ? permitRatesOf(rr) : RECOMMENDED_PERMITS,
  };
}

/**
 * The terms that price the quote. Until the installer types a price on this quote, each option's
 * labour and permits follow the standard rates (or the app's recommendation) by its own size and cost.
 */
export function effectiveTerms(t: QuoteTermsInput, r: CompanyRates | null, companyPricing: PricingTerms = DEFAULT_PRICING): QuoteTermsInput {
  const { laborRates: _l, permitRates: _p, pricing: _pr, ...rest } = t;
  const { labor, permits } = ratesFor(t, r);
  return {
    ...rest,
    ...(labor ? { laborRates: labor } : {}),
    ...(permits ? { permitRates: permits } : {}),
    // Doc 07 turnkey pricing unless this quote uses the older markup method.
    // Tax follows the company's BIR registration, never the client: always the Company tab's setting.
    ...(t.markupMethod
      ? {}
      : {
          pricing: {
            ...(t.pricing ?? companyPricing),
            taxMode: companyPricing.taxMode,
            vatPct: companyPricing.vatPct,
            percentageTaxPct: companyPricing.percentageTaxPct,
          },
        }),
  };
}

export const laborFor = (kWp: number, t: QuoteTermsInput, equipmentPhp = 0) => optionLaborPhp({ kWp, equipmentPhp }, t);
export const permitsFor = (t: QuoteTermsInput, equipmentPhp = 0) => optionPermitsPhp({ equipmentPhp }, t);

const php = (x: number) => `₱${Math.round(x).toLocaleString('en-PH')}`;
const pctTxt = (x: number) => `${Math.round(x * 1000) / 10}%`;

/** "10% of equipment ₱550,340" / "₱5,000/kWp × 14.76 kWp + ₱10,000" — the parts that are set. */
export function laborBasis(r: LaborRates, kWp: number, equipmentPhp: number): string {
  const parts: string[] = [];
  if (r.perKwpPhp > 0) parts.push(`${php(r.perKwpPhp)}/kWp × ${kWp.toFixed(2)} kWp`);
  if (r.fixedPhp > 0) parts.push(php(r.fixedPhp));
  if ((r.pctOfEquipment ?? 0) > 0) parts.push(`${pctTxt(r.pctOfEquipment!)} of equipment ${php(equipmentPhp)}`);
  return parts.join(' + ') || '₱0';
}

export function permitsBasis(r: PermitRates, equipmentPhp: number): string {
  const parts: string[] = [];
  if (r.fixedPhp > 0) parts.push(php(r.fixedPhp));
  if ((r.pctOfEquipment ?? 0) > 0) parts.push(`${pctTxt(r.pctOfEquipment!)} of equipment ${php(equipmentPhp)}`);
  return parts.join(' + ') || '₱0';
}
