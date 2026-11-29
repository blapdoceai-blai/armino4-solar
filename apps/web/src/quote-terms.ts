/** Standard labour and permit prices (company-wide) merged with the terms typed on this quote. */
import { optionLaborPhp, standardLaborPhp, type LaborRates } from '@armino4/solar-engine';
import type { QuoteTermsInput } from './state';

export interface CompanyRates {
  laborPerKwpPhp: number;
  laborFixedPhp: number;
  permitsPhp: number;
  updatedOn: string | null;
}

export const NO_RATES: CompanyRates = { laborPerKwpPhp: 0, laborFixedPhp: 0, permitsPhp: 0, updatedOn: null };

const n = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0);

export const ratesFromRow = (j: unknown): CompanyRates => {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  return {
    laborPerKwpPhp: n(o.labor_per_kwp_php),
    laborFixedPhp: n(o.labor_fixed_php),
    permitsPhp: n(o.permits_php),
    updatedOn: typeof o.updated_on === 'string' ? o.updated_on : null,
  };
};

export const ratesToRow = (r: CompanyRates) => ({
  labor_per_kwp_php: r.laborPerKwpPhp,
  labor_fixed_php: r.laborFixedPhp,
  permits_php: r.permitsPhp,
  updated_on: r.updatedOn,
});

export const hasLaborRates = (r: CompanyRates) => r.laborPerKwpPhp > 0 || r.laborFixedPhp > 0;

/**
 * The terms that price the quote. Until the installer types a labour price on this quote, each
 * option's labour follows the standard rates by its own kWp; the same goes for permits.
 */
export function effectiveTerms(t: QuoteTermsInput, r: CompanyRates | null): QuoteTermsInput {
  const { laborRates: _ignored, ...rest } = t;
  const laborRates: LaborRates | undefined =
    !t.laborManual && r && hasLaborRates(r) ? { perKwpPhp: r.laborPerKwpPhp, fixedPhp: r.laborFixedPhp } : undefined;
  return {
    ...rest,
    ...(laborRates ? { laborRates } : {}),
    permitsPhp: !t.permitsManual && r && r.permitsPhp > 0 ? r.permitsPhp : t.permitsPhp,
  };
}

export const laborFor = (kWp: number, t: QuoteTermsInput) => optionLaborPhp({ kWp }, t);

/** "₱5,000/kWp × 14.76 kWp + ₱10,000" */
export const laborBasis = (r: CompanyRates, kWp: number) =>
  `₱${r.laborPerKwpPhp.toLocaleString('en-PH')}/kWp × ${kWp.toFixed(2)} kWp + ₱${r.laborFixedPhp.toLocaleString('en-PH')} = ₱${standardLaborPhp(
    { perKwpPhp: r.laborPerKwpPhp, fixedPhp: r.laborFixedPhp },
    kWp,
  ).toLocaleString('en-PH')}`;
