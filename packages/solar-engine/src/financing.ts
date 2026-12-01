/**
 * Ways to pay: each option's monthly cost under cash, bank solar loans and card installment,
 * next to its monthly Meralco saving. Rates and terms are assumptions the installer edits per quote;
 * the defaults below are dated public offers, not a bank's approval for this client.
 */

export type FinancingKind = 'cash' | 'loan' | 'card';

/**
 * How the bank quotes its rate.
 * - 'annual': nominal yearly rate on the declining balance (housing / equity loans; standard amortisation).
 * - 'addOnMonthly': flat monthly add-on rate on the original amount (PH personal loans and card installments):
 *   payment = amount × (1 / months + rate).
 */
export type RateBasis = 'annual' | 'addOnMonthly';

export interface FinancingPlan {
  id: string;
  /** Shown to the client, e.g. "BPI solar loan". */
  name: string;
  kind: FinancingKind;
  /** Fraction: 0.0599 = 5.99 % a year (annual) or 0.0089 = 0.89 % a month (add-on). 0 for cash and 0 % plans. */
  rate: number;
  rateBasis: RateBasis;
  /** Months to pay; ignored for cash. */
  termMonths: number;
  /** Paid upfront by the client (0.2 = 20 % of the price). Cash is always 100 %. */
  downPaymentPct: number;
  /** One-time fees the bank adds to the amount financed, as a share of it (processing, doc stamps). */
  feePct?: number;
  /** Where the default came from and when, e.g. "bpi.com.ph, 1 Dec 2026". Printed with the assumptions. */
  source?: string;
  /** Off: kept in the list but not printed on the quote. */
  enabled?: boolean;
}

/**
 * Defaults as of 1 Dec 2026 (sources in each plan). Bank rates change monthly and depend on the client's
 * credit approval: the quote prints them as estimates and the installer edits them per quote.
 */
export const FINANCING_AS_OF = '2026-12-01';
export const DEFAULT_FINANCING_PLANS: FinancingPlan[] = [
  { id: 'cash', name: 'Cash', kind: 'cash', rate: 0, rateBasis: 'annual', termMonths: 0, downPaymentPct: 1, source: 'Full payment', enabled: true },
  {
    // context.ph 28 Jul 2026: "fixed interest rates as low as 5.99 percent for the first year"; its example
    // (₱1M over 10 years ≈ ₱11,090/mo) matches 5.99 %/yr amortised. bpi.com.ph solar mortgage page (1 Dec 2026):
    // Top-Up Equity Loan from ₱400,000, 1 to 20 years; Multi-Purpose Loan from ₱200,000, 1 to 5 years.
    id: 'bpi',
    name: 'BPI solar loan',
    kind: 'loan',
    rate: 0.0599,
    rateBasis: 'annual',
    termMonths: 120,
    downPaymentPct: 0,
    source: 'BPI solar mortgage: from 5.99%/yr fixed for year 1, then repriced; from ₱400,000, up to 20 years (bpi.com.ph and context.ph, checked 1 Dec 2026)',
    enabled: true,
  },
  {
    // rcbc.com/solar-power-loans and /home-solar-panel-financing (1 Dec 2026): personal loan up to ₱5M, up to 60 months.
    // RCBC does not publish the rate. 1 %/month add-on is a placeholder, so this plan starts switched off.
    id: 'rcbc',
    name: 'RCBC solar loan',
    kind: 'loan',
    rate: 0.01,
    rateBasis: 'addOnMonthly',
    termMonths: 60,
    downPaymentPct: 0,
    source: 'RCBC personal loan for solar: up to ₱5M, up to 60 months (rcbc.com, checked 1 Dec 2026). Rate not published: 1%/mo add-on is a placeholder until RCBC confirms',
    enabled: false,
  },
  {
    // rcbc.com/solar-power-loans (1 Dec 2026): "0% installment for up to 36 months" at partner solar merchants.
    // BPI FlexipayZero at solar merchants: up to 24 months. Only works if the installer is a partner merchant.
    id: 'card0',
    name: '0% card installment',
    kind: 'card',
    rate: 0,
    rateBasis: 'addOnMonthly',
    termMonths: 36,
    downPaymentPct: 0,
    source: 'Credit card 0% installment at partner solar merchants: RCBC up to 36 months, BPI up to 24 months (checked 1 Dec 2026); needs a merchant tie-up and enough card limit',
    enabled: true,
  },
];

export interface FinancingRow {
  planId: string;
  name: string;
  kind: FinancingKind;
  termMonths: number;
  downPaymentPhp: number;
  financedPhp: number;
  monthlyPaymentPhp: number;
  totalPaidPhp: number;
  /** Interest and fees over the whole term. */
  costOfCreditPhp: number;
  monthlySavingPhp: number;
  /** Payment − saving while paying: > 0 means the client adds this much a month on top of the lower bill. */
  netMonthlyPhp: number;
  /** "5.99%/yr, 60 mo" */
  terms: string;
}

const r2 = (x: number) => Math.round(x * 100) / 100;
const clamp01 = (x: number) => Math.min(1, Math.max(0, Number.isFinite(x) ? x : 0));

/** Monthly payment on `amount` over `months` (0 months → 0). */
export function monthlyPayment(amount: number, plan: Pick<FinancingPlan, 'rate' | 'rateBasis' | 'termMonths'>): number {
  const n = Math.round(plan.termMonths);
  if (amount <= 0 || n <= 0) return 0;
  const rate = Math.max(0, plan.rate);
  if (plan.rateBasis === 'addOnMonthly') return amount * (1 / n + rate);
  const i = rate / 12;
  if (i === 0) return amount / n;
  return (amount * i) / (1 - Math.pow(1 + i, -n));
}

export const planTermsText = (p: FinancingPlan): string => {
  if (p.kind === 'cash') return 'Full price upfront';
  const pctTxt = `${Math.round(p.rate * 10000) / 100}%`;
  const rate = p.rate === 0 ? '0% interest' : p.rateBasis === 'annual' ? `${pctTxt}/yr` : `${pctTxt}/mo add-on`;
  const dp = p.downPaymentPct > 0 ? `, ${Math.round(p.downPaymentPct * 100)}% down` : '';
  return `${rate}, ${Math.round(p.termMonths)} mo${dp}`;
};

/** One row per enabled plan for a price and its monthly saving. */
export function financingRows(totalPhp: number, monthlySavingPhp: number, plans: FinancingPlan[]): FinancingRow[] {
  return plans
    .filter((p) => p.enabled !== false)
    .map((p) => {
      const cash = p.kind === 'cash' || p.termMonths <= 0;
      const downPaymentPhp = cash ? totalPhp : totalPhp * clamp01(p.downPaymentPct);
      const principal = totalPhp - downPaymentPhp;
      const financedPhp = principal * (1 + Math.max(0, p.feePct ?? 0));
      const termMonths = cash ? 0 : Math.round(p.termMonths);
      const pay = cash ? 0 : monthlyPayment(financedPhp, p);
      const totalPaid = downPaymentPhp + pay * termMonths;
      return {
        planId: p.id,
        name: p.name,
        kind: p.kind,
        termMonths,
        downPaymentPhp: r2(downPaymentPhp),
        financedPhp: r2(financedPhp),
        monthlyPaymentPhp: r2(pay),
        totalPaidPhp: r2(totalPaid),
        costOfCreditPhp: r2(Math.max(0, totalPaid - totalPhp)),
        monthlySavingPhp: r2(monthlySavingPhp),
        netMonthlyPhp: r2(pay - monthlySavingPhp),
        terms: planTermsText(p),
      };
    });
}

/** Clean plans from untrusted input (request body, saved state). Returns an error message or the plans. */
export function parseFinancingPlans(x: unknown): FinancingPlan[] | string {
  if (!Array.isArray(x)) return 'financing must be a list';
  if (x.length > 8) return 'financing: at most 8 plans';
  const out: FinancingPlan[] = [];
  for (const [k, raw] of x.entries()) {
    const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const name = typeof o.name === 'string' ? o.name.trim().slice(0, 60) : '';
    const kind = o.kind === 'cash' || o.kind === 'loan' || o.kind === 'card' ? o.kind : null;
    const rateBasis = o.rateBasis === 'annual' || o.rateBasis === 'addOnMonthly' ? o.rateBasis : null;
    const num = (v: unknown, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
    const rate = num(o.rate, 0, 1);
    const termMonths = num(o.termMonths, 0, 360);
    const downPaymentPct = num(o.downPaymentPct, 0, 1);
    const feePct = o.feePct == null ? 0 : num(o.feePct, 0, 0.5);
    if (!name || !kind || !rateBasis || rate === null || termMonths === null || downPaymentPct === null || feePct === null)
      return `financing[${k}] needs name, kind (cash/loan/card), rateBasis (annual/addOnMonthly), rate 0–1, termMonths 0–360, downPaymentPct 0–1`;
    if (kind !== 'cash' && termMonths < 1) return `financing[${k}]: termMonths must be at least 1`;
    out.push({
      id: typeof o.id === 'string' && o.id ? o.id.slice(0, 40) : `plan${k + 1}`,
      name,
      kind,
      rate,
      rateBasis,
      termMonths: Math.round(termMonths),
      downPaymentPct,
      ...(feePct ? { feePct } : {}),
      ...(typeof o.source === 'string' && o.source.trim() ? { source: o.source.trim().slice(0, 200) } : {}),
      enabled: o.enabled !== false,
    });
  }
  return out;
}
