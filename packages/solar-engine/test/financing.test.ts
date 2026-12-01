import { describe, expect, it } from 'vitest';
import {
  buildQuoteDocument,
  catalog,
  computeProject,
  DEFAULT_FINANCING_PLANS,
  DEFAULT_TERMS,
  financingRows,
  monthlyPayment,
  parseFinancingPlans,
  quoteOptionFromProject,
  type FinancingPlan,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const bpi = DEFAULT_FINANCING_PLANS.find((p) => p.id === 'bpi')!;

describe('monthlyPayment', () => {
  it('amortises an annual rate: BPI example, ₱1M over 10 years at 5.99% ≈ ₱11,090/month (context.ph, 28 Jul 2026)', () => {
    const m = monthlyPayment(1_000_000, { rate: 0.0599, rateBasis: 'annual', termMonths: 120 });
    expect(m).toBeGreaterThan(11_080);
    expect(m).toBeLessThan(11_110);
  });

  it('uses amount × (1/n + rate) for a monthly add-on rate: BPI Flexipay sample ₱25,000 at 1% over 3 months = ₱8,583.33', () => {
    expect(monthlyPayment(25_000, { rate: 0.01, rateBasis: 'addOnMonthly', termMonths: 3 })).toBeCloseTo(8583.33, 2);
  });

  it('splits evenly at 0% and pays nothing for cash or zero amount', () => {
    expect(monthlyPayment(360_000, { rate: 0, rateBasis: 'addOnMonthly', termMonths: 36 })).toBe(10_000);
    expect(monthlyPayment(360_000, { rate: 0, rateBasis: 'annual', termMonths: 36 })).toBe(10_000);
    expect(monthlyPayment(0, bpi)).toBe(0);
    expect(monthlyPayment(100, { ...bpi, termMonths: 0 })).toBe(0);
  });
});

describe('financingRows', () => {
  it('gives cash, loan and card rows with the saving beside each payment; disabled plans are left out', () => {
    const rows = financingRows(720_000, 9_000, DEFAULT_FINANCING_PLANS);
    expect(rows.map((r) => r.planId)).toEqual(['cash', 'bpi', 'card0']); // RCBC starts off: rate not published
    const [cash, loan, card] = rows as [(typeof rows)[0], (typeof rows)[0], (typeof rows)[0]];
    expect(cash).toMatchObject({ downPaymentPhp: 720_000, monthlyPaymentPhp: 0, totalPaidPhp: 720_000, costOfCreditPhp: 0, netMonthlyPhp: -9_000 });
    expect(card).toMatchObject({ monthlyPaymentPhp: 20_000, termMonths: 36, costOfCreditPhp: 0, netMonthlyPhp: 11_000 });
    expect(loan.monthlyPaymentPhp).toBeCloseTo(monthlyPayment(720_000, bpi), 2);
    expect(loan.totalPaidPhp).toBeCloseTo(loan.monthlyPaymentPhp * 120, 0);
    expect(loan.costOfCreditPhp).toBeGreaterThan(0);
    expect(loan.terms).toBe('5.99%/yr, 120 mo');
  });

  it('takes the down payment first and adds bank fees to the amount financed', () => {
    const plan: FinancingPlan = { id: 'x', name: 'X', kind: 'loan', rate: 0.01, rateBasis: 'addOnMonthly', termMonths: 24, downPaymentPct: 0.2, feePct: 0.02 };
    const [r] = financingRows(500_000, 5_000, [plan]);
    expect(r!.downPaymentPhp).toBe(100_000);
    expect(r!.financedPhp).toBe(408_000);
    expect(r!.monthlyPaymentPhp).toBeCloseTo(408_000 * (1 / 24 + 0.01), 2);
    expect(r!.terms).toBe('1%/mo add-on, 24 mo, 20% down');
  });
});

describe('parseFinancingPlans', () => {
  it('keeps good plans and rejects bad ones', () => {
    expect(parseFinancingPlans(DEFAULT_FINANCING_PLANS)).toEqual(DEFAULT_FINANCING_PLANS);
    expect(parseFinancingPlans('x')).toMatch(/list/);
    expect(parseFinancingPlans([{ name: 'Bad', kind: 'loan', rateBasis: 'annual', rate: 2, termMonths: 12, downPaymentPct: 0 }])).toMatch(/financing\[0\]/);
    expect(parseFinancingPlans([{ name: 'No term', kind: 'loan', rateBasis: 'annual', rate: 0.05, termMonths: 0, downPaymentPct: 0 }])).toMatch(/termMonths/);
  });
});

describe('quote document', () => {
  const result = computeProject(REV_B_INPUT);
  const options = result.options.map((po) => quoteOptionFromProject(po, { designId: `d-${po.option.label}`, panel: catalog.TCL_615, batteryName: catalog.TIANNENG_16.model }));
  const base = {
    company: { name: 'Test Installer' },
    client: { name: 'Reference residence' },
    monthlyUseKwh: result.consumption.monthlyKwh,
    monthlyBillPhp: result.consumption.monthlyPhp,
    assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4 },
    options,
    selected: 'Better' as const,
    quoteNo: 'Q-TEST',
  };
  const terms = { ...DEFAULT_TERMS, laborPhp: 60000, permitsPhp: 15000, issuedOn: '2026-12-01' };

  it('prints the default ways to pay for the priced option, per-option monthly payments, and the bank sources', () => {
    const doc = buildQuoteDocument({ ...base, terms });
    expect(doc.financingRows.map((r) => r.planId)).toEqual(['cash', 'bpi', 'card0']);
    expect(doc.financingRows[1]!.monthlyPaymentPhp).toBeCloseTo(monthlyPayment(doc.totals.totalPhp, bpi), 2);
    expect(doc.financing[1]!.label).toBe('BPI solar loan (5.99%/yr, 120 mo)');
    expect(doc.financing[1]!.value).toMatch(/\/month; saves ₱[\d,]+\/month/);
    expect(doc.summary.every((s) => s.monthlyByPlan.length === 3)).toBe(true);
    expect(doc.summary[2]!.monthlyByPlan[1]!.monthlyPaymentPhp).toBeGreaterThan(doc.summary[1]!.monthlyByPlan[1]!.monthlyPaymentPhp);
    expect(doc.assumptions.join(' ')).toMatch(/5\.99%\/yr fixed for year 1/);
  });

  it('prints none when the installer turns every plan off', () => {
    const doc = buildQuoteDocument({ ...base, terms: { ...terms, financing: [] } });
    expect(doc.financing).toEqual([]);
    expect(doc.assumptions.join(' ')).not.toMatch(/bank/);
  });
});
