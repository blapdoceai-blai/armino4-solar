/**
 * Doc 08 §3: the money story on the client proposal page. Pure functions; every number here
 * comes from an input listed in `MoneyAssumptions`, and `moneyAssumptionLines` prints them all
 * (doc 08 §5: every assumption is listed and is the same number the engine used).
 *
 * Honesty rules (doc 08 §5) enforced here, not on the page:
 * - a new bill is never below the fixed charges, so savings never exceed the bill minus fixed charges;
 * - exports are valued at the export credit rate, never the retail rate, and only after net metering approval;
 * - unused credits are carried to the next month, never paid out as cash;
 * - year-1 savings and payback count the months waiting for net metering approval.
 */
import { monthlyPayment } from './financing.js';
import type { MonthEnergy } from './hourly.js';

export interface MoneyAssumptions {
  /** Meralco rate today, ₱/kWh (bill ₱ ÷ kWh). */
  ratePhpPerKwh: number;
  /** Rate escalation per year (doc 02 §1, doc 08 §2: 5%). */
  escalation: number;
  /** ₱ per exported kWh after net metering approval (Meralco generation charge). */
  exportCreditPhpPerKwh: number;
  /** Months from switch-on to net metering approval (doc 08 §2: 6). */
  netMeteringWaitMonths: number;
  /** Charges that stay on the bill whatever the solar does, ₱/month. */
  fixedChargesPhp: number;
  /** Panel output loss per year (doc 02 §1: 0.4%). */
  degradation: number;
  /** Years in the analysis (doc 08 §2: 25, fixed). */
  years: number;
  /** The client applies for net metering. False: zero export, the surplus earns nothing ever. */
  netMetering: boolean;
}

/** Doc 02 §1 / doc 08 §2 defaults. Fixed charges: enter from the client's bill. */
export const DEFAULT_MONEY_ASSUMPTIONS: Omit<MoneyAssumptions, 'ratePhpPerKwh' | 'exportCreditPhpPerKwh'> = {
  escalation: 0.05,
  netMeteringWaitMonths: 6,
  // Meralco's per-customer charges that do not depend on kWh: Nov 2026 metering ₱6.00 + supply ₱17.00 a month,
  // plus VAT = ₱25.76, the same figure as the design assumptions and the Near-zero option (near-zero.ts,
  // MERALCO_FIXED_CHARGES_PHP; was ₱24 here until 6 Dec 2026). Check the client's bill and edit.
  fixedChargesPhp: 25.76,
  degradation: 0.004,
  years: 25,
  netMetering: true,
};

export interface FinancingTerms {
  /** 0.2 = 20% down. */
  downPct: number;
  months: number;
  /** Nominal interest per year, 0 = 0%. */
  annualRate: number;
}

/** Doc 08 §2 default: 20% down, 36 months, 0%. */
export const DEFAULT_PROPOSAL_FINANCING: FinancingTerms = { downPct: 0.2, months: 36, annualRate: 0 };

const r0 = (x: number) => Math.round(x);
const r2 = (x: number) => Math.round(x * 100) / 100;

// ---------------------------------------------------------------- §3.1 Meralco without solar

export interface BillYear {
  year: number; // calendar year
  billPhp: number; // B_y, that year's bills
  paidBeforePhp: number; // Σ B_1..y−1
  cumulativePhp: number; // Σ B_1..y
}

/** B_y = B_0 × 12 × (1 + e)^(y−1); one row per year from `startYear`. */
export function billProjection(monthlyBillPhp: number, escalation: number, years: number, startYear: number): BillYear[] {
  const out: BillYear[] = [];
  let cum = 0;
  for (let y = 1; y <= years; y++) {
    const b = monthlyBillPhp * 12 * Math.pow(1 + escalation, y - 1);
    out.push({ year: startYear + y - 1, billPhp: r0(b), paidBeforePhp: r0(cum), cumulativePhp: r0(cum + b) });
    cum += b;
  }
  return out;
}

// ---------------------------------------------------------------- §3.2 new bill, two stages

export interface MonthBill {
  month: number;
  /** Before approval: fixed + grid × rate (exports earn nothing). */
  newBillBeforePhp: number;
  /** After approval: max(fixed, fixed + grid × rate − credits), credits carried month to month. */
  newBillAfterPhp: number;
  creditUsedPhp: number;
  /** Credit left after this month, carried to the next (not cash). */
  creditCarriedPhp: number;
}

export interface TwoStageSavings {
  billTodayPhp: number;
  fixedChargesPhp: number;
  /** Most a month can save: bill today − fixed charges. */
  maxSavingPhp: number;
  /** Averages over the 12 months of year 1. */
  newBillBeforePhp: number;
  newBillAfterPhp: number;
  savingBeforePhp: number;
  savingAfterPhp: number;
  /** Credits left over at the end of a year: carried, never paid out. */
  creditCarriedYearEndPhp: number;
  months: MonthBill[];
  /** True when the new bill is down to the fixed charges in at least one month. */
  reachesFixedCharges: boolean;
}

/**
 * Doc 08 §3.2. `billTodayPhp` is the client's average bill (B_0); `months` comes from the hourly model.
 * Savings = B_0 − new bill, and the new bill is never below the fixed charges.
 */
export function twoStageSavings(billTodayPhp: number, months: MonthEnergy[], a: MoneyAssumptions): TwoStageSavings {
  const fixed = Math.max(0, Math.min(a.fixedChargesPhp, billTodayPhp));
  let carry = 0;
  const rows: MonthBill[] = [];
  // Two passes so January starts with the credit December leaves (a steady year).
  for (let pass = 0; pass < 2; pass++) {
    rows.length = 0;
    for (const m of months) {
      const imports = m.gridKwh * a.ratePhpPerKwh;
      const before = fixed + imports;
      const earned = a.netMetering ? m.exportKwh * Math.max(0, a.exportCreditPhpPerKwh) : 0;
      const avail = earned + carry;
      const used = Math.min(avail, imports);
      carry = avail - used;
      rows.push({ month: m.month, newBillBeforePhp: r2(before), newBillAfterPhp: r2(Math.max(fixed, before - used)), creditUsedPhp: r2(used), creditCarriedPhp: r2(carry) });
    }
    if (pass === 0) carry = rows[rows.length - 1]!.creditCarriedPhp;
  }
  const avg = (f: (r: MonthBill) => number) => rows.reduce((s, r) => s + f(r), 0) / Math.max(1, rows.length);
  const cap = (bill: number) => Math.max(fixed, Math.min(billTodayPhp, bill));
  const nbBefore = cap(avg((r) => r.newBillBeforePhp));
  const nbAfter = a.netMetering ? cap(avg((r) => r.newBillAfterPhp)) : nbBefore;
  return {
    billTodayPhp: r2(billTodayPhp),
    fixedChargesPhp: r2(fixed),
    maxSavingPhp: r2(billTodayPhp - fixed),
    newBillBeforePhp: r2(nbBefore),
    newBillAfterPhp: r2(nbAfter),
    savingBeforePhp: r2(billTodayPhp - nbBefore),
    savingAfterPhp: r2(billTodayPhp - nbAfter),
    creditCarriedYearEndPhp: a.netMetering ? r2(rows[rows.length - 1]?.creditCarriedPhp ?? 0) : 0,
    months: rows,
    reachesFixedCharges: rows.some((r) => (a.netMetering ? r.newBillAfterPhp : r.newBillBeforePhp) <= fixed + 0.5),
  };
}

// ---------------------------------------------------------------- §3.4 financing

export interface ProposalFinancing {
  downPaymentPhp: number;
  financedPhp: number;
  monthlyPaymentPhp: number;
  months: number;
  totalPaidPhp: number;
  interestPhp: number;
  /** Monthly payment − monthly saving after net metering (> 0: the client pays this much more a month while paying off). */
  netMonthlyPhp: number;
}

/** Doc 08 §3.4: payment = P r / (1 − (1+r)^−n), P = price × (1 − down), r = annual / 12; r = 0 → P / n. */
export function proposalFinancing(pricePhp: number, f: FinancingTerms, monthlySavingPhp: number): ProposalFinancing {
  const down = pricePhp * Math.min(1, Math.max(0, f.downPct));
  const P = pricePhp - down;
  const n = Math.max(0, Math.round(f.months));
  const pay = n > 0 ? monthlyPayment(P, { rate: Math.max(0, f.annualRate), rateBasis: 'annual', termMonths: n }) : 0;
  const total = down + pay * n + (n > 0 ? 0 : P);
  return {
    downPaymentPhp: r0(down),
    financedPhp: r0(P),
    monthlyPaymentPhp: r0(pay),
    months: n,
    totalPaidPhp: r0(total),
    interestPhp: r0(Math.max(0, total - pricePhp)),
    netMonthlyPhp: r0(pay - monthlySavingPhp),
  };
}

// ---------------------------------------------------------------- §3.3 payback, §3.5 LCOE, §3.6 net savings

export interface SavingsYear {
  year: number; // calendar year
  savingPhp: number;
  cumulativePhp: number;
}

export interface Payback {
  /** Years with one decimal, or null if the savings never reach the amount. */
  years: number | null;
  /** Calendar year it pays for itself in. */
  calendarYear: number | null;
}

export interface BatteryReplacement {
  /** Year of the analysis (1 = first year) the battery is replaced in. */
  year: number;
  costPhp: number;
}

export interface MoneyStoryInput {
  billTodayPhp: number;
  months: MonthEnergy[];
  systemPricePhp: number;
  /** null: cash only. */
  financing: FinancingTerms | null;
  assumptions: MoneyAssumptions;
  /** Switch-on date (ISO). Year 1 starts here; the bill chart starts in its calendar year. */
  startDate: string;
  /** Within the analysis period, if any (doc 08 §3.5–3.6). */
  batteryReplacement?: BatteryReplacement | null;
  /** Maintenance plan fee per year after year 1, ₱ (0 when the client does not take one). */
  omPhpPerYear?: number;
}

export interface MoneyStory {
  assumptions: MoneyAssumptions;
  startYear: number;
  bills: BillYear[];
  meralco10yrPhp: number;
  meralco25yrPhp: number;
  savings: TwoStageSavings;
  /** Doc 08 §3.3: wait × Save_a + (12 − wait) × Save_b. */
  year1SavingPhp: number;
  yearly: SavingsYear[];
  lifetimeSavingPhp: number;
  /** Cash price. */
  payback: Payback;
  financing: ProposalFinancing | null;
  /** Against the total paid with financing interest. */
  paybackFinanced: Payback | null;
  /** Doc 08 §3.5. */
  lcoePhpPerKwh: number | null;
  /** Meralco rate today ÷ LCOE ("x times cheaper"). */
  timesCheaper: number | null;
  lifetimeSolarKwh: number;
  /** Doc 08 §3.6: Σ savings − price − interest − battery replacement − maintenance. */
  netSavingsPhp: number;
  batteryReplacement: BatteryReplacement | null;
  omPhpPerYear: number;
}

/** First point where the running savings reach `amount`, interpolated inside the year. */
export function paybackOf(yearly: SavingsYear[], amount: number, startDate: string): Payback {
  let prev = 0;
  for (let i = 0; i < yearly.length; i++) {
    const y = yearly[i]!;
    if (y.cumulativePhp >= amount - 1e-6) {
      const frac = y.savingPhp > 0 ? (amount - prev) / y.savingPhp : 0;
      const years = Math.round((i + Math.min(1, Math.max(0, frac))) * 10) / 10;
      const d = new Date(startDate + 'T00:00:00Z');
      const start = d.getUTCFullYear() + d.getUTCMonth() / 12;
      return { years, calendarYear: Math.floor(start + years) };
    }
    prev = y.cumulativePhp;
  }
  return { years: null, calendarYear: null };
}

export function moneyStory(p: MoneyStoryInput): MoneyStory {
  const a = p.assumptions;
  const startYear = Number(p.startDate.slice(0, 4));
  const bills = billProjection(p.billTodayPhp, a.escalation, a.years, startYear);
  const s = twoStageSavings(p.billTodayPhp, p.months, a);
  const wait = a.netMetering ? Math.min(12, Math.max(0, a.netMeteringWaitMonths)) : 12;
  const year1 = wait * s.savingBeforePhp + (12 - wait) * s.savingAfterPhp;
  const yearlyBase = 12 * s.savingAfterPhp;

  const yearly: SavingsYear[] = [];
  let cum = 0;
  for (let y = 1; y <= a.years; y++) {
    const save = y === 1 ? year1 : yearlyBase * Math.pow(1 + a.escalation, y - 1) * Math.pow(1 - a.degradation, y - 1);
    cum += save;
    yearly.push({ year: startYear + y - 1, savingPhp: r0(save), cumulativePhp: r0(cum) });
  }

  const fin = p.financing && p.financing.months > 0 ? proposalFinancing(p.systemPricePhp, p.financing, s.savingAfterPhp) : null;
  const repl = p.batteryReplacement && p.batteryReplacement.costPhp > 0 && p.batteryReplacement.year <= a.years ? p.batteryReplacement : null;
  const om = Math.max(0, p.omPhpPerYear ?? 0);
  const omTotal = om * Math.max(0, a.years - 1);

  // Lifetime kWh the client uses or (with net metering) exports, with panel degradation.
  const y1Self = p.months.reduce((t, m) => t + m.selfKwh, 0);
  const y1Exp = a.netMetering ? p.months.reduce((t, m) => t + m.exportKwh, 0) : 0;
  let lifeKwh = 0;
  for (let y = 1; y <= a.years; y++) lifeKwh += (y1Self + y1Exp) * Math.pow(1 - a.degradation, y - 1);
  const lifeCost = p.systemPricePhp + (repl?.costPhp ?? 0) + omTotal;
  const lcoe = lifeKwh > 0 ? lifeCost / lifeKwh : null;

  return {
    assumptions: a,
    startYear,
    bills,
    meralco10yrPhp: bills[Math.min(9, bills.length - 1)]?.cumulativePhp ?? 0,
    meralco25yrPhp: bills[Math.min(24, bills.length - 1)]?.cumulativePhp ?? 0,
    savings: s,
    year1SavingPhp: r0(year1),
    yearly,
    lifetimeSavingPhp: r0(cum),
    payback: paybackOf(yearly, p.systemPricePhp, p.startDate),
    financing: fin,
    paybackFinanced: fin ? paybackOf(yearly, fin.totalPaidPhp, p.startDate) : null,
    lcoePhpPerKwh: lcoe === null ? null : r2(lcoe),
    timesCheaper: lcoe ? Math.round((a.ratePhpPerKwh / lcoe) * 10) / 10 : null,
    lifetimeSolarKwh: r0(lifeKwh),
    netSavingsPhp: r0(cum - p.systemPricePhp - (fin?.interestPhp ?? 0) - (repl?.costPhp ?? 0) - omTotal),
    batteryReplacement: repl,
    omPhpPerYear: om,
  };
}

const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;
const peso = (x: number) => '₱' + x.toLocaleString('en-PH', { maximumFractionDigits: 2 });

/** Doc 08 §11: plain-language list of what the money numbers rest on. */
export function moneyAssumptionLines(m: MoneyStory, extra: { rateDate?: string; exportCreditDate?: string } = {}): string[] {
  const a = m.assumptions;
  const lines = [
    `Meralco rate today ${peso(a.ratePhpPerKwh)}/kWh${extra.rateDate ? ` (${extra.rateDate})` : ''}, rising ${pct(a.escalation)} a year (an assumption, not a forecast)`,
    `Fixed charges that stay on the bill: ${peso(a.fixedChargesPhp)}/month`,
    a.netMetering
      ? `Net metering: exported solar is credited at ${peso(a.exportCreditPhpPerKwh)}/kWh${extra.exportCreditDate ? ` (${extra.exportCreditDate})` : ''}, Meralco's generation charge, not the full rate. Credits only lower the bill; unused credits carry over and are not paid in cash`
      : 'No net metering: solar the house and battery cannot use earns nothing',
    a.netMetering ? `Net metering approval assumed ${a.netMeteringWaitMonths} months after switch-on; no credits before then. Approval is up to Meralco` : '',
    `Panels lose ${pct(a.degradation, 1)} of their output each year`,
    `Analysis period ${a.years} years`,
    m.batteryReplacement ? `Battery replaced once, in year ${m.batteryReplacement.year}, at about ${peso(m.batteryReplacement.costPhp)}` : 'No battery replacement counted in the cost per kWh',
    m.omPhpPerYear > 0 ? `Maintenance plan ${peso(m.omPhpPerYear)}/year from year 2` : 'No paid maintenance plan counted',
  ];
  return lines.filter(Boolean);
}
