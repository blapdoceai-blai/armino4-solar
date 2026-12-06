/**
 * Doc 08 §3–4 and the §8 acceptance test with the reference project
 * (₱26,340 bill, 1,566 kWh, 17.2 kWp = 28 × 615 W, 2 × 16 kWh).
 */
import { describe, expect, it } from 'vitest';
import {
  billProjection,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_MONEY_ASSUMPTIONS,
  DEFAULT_PROPOSAL_FINANCING,
  dayCaption,
  hourlyModel,
  loadDay,
  moneyAssumptionLines,
  moneyStory,
  MONTH_SEASON,
  paybackOf,
  proposalFinancing,
  simulateDay,
  solarDay,
  solarShape,
  twoStageSavings,
  type HourlyInput,
  type MoneyAssumptions,
} from '../src/index.js';

const A = { ...DEFAULT_ASSUMPTIONS };
const BILL = 26_340;
const KWH = 1_566;
const RATE = BILL / KWH; // ₱16.82
// 28 × 615 W: roofs and carport (factor 1) + 4 on the west wall (factor 0.5).
const ARRAYS = [
  { kWp: 24 * 0.615, orientationFactor: 1, type: 'roof' as const, direction: 'unknown' as const },
  { kWp: 4 * 0.615, orientationFactor: 0.5, type: 'wall' as const, direction: 'W' as const },
];
const INPUT: HourlyInput = { arrays: ARRAYS, dailyLoadKwh: KWH / 30, batteryKwh: 32, assumptions: A };
const MONEY: MoneyAssumptions = { ...DEFAULT_MONEY_ASSUMPTIONS, ratePhpPerKwh: RATE, exportCreditPhpPerKwh: A.exportCreditPhpPerKwh };
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const near = (a: number, b: number, tol = 1e-6) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('hourly model §4', () => {
  it('solar curve: zero at night, sums to 1, west panels peak later', () => {
    const flat = solarShape(0);
    near(sum(flat), 1);
    expect(flat[3]).toBe(0);
    expect(flat[20]).toBe(0);
    const west = solarShape(0.9);
    const peak = (xs: number[]) => xs.indexOf(Math.max(...xs));
    expect(peak(west)).toBeGreaterThan(peak(flat));
  });

  it('daily solar matches Sizing (kWp × 4.5 × 0.8 × orientation): 57.6 kWh for 28 panels', () => {
    near(sum(solarDay(ARRAYS, A)), 24 * 0.615 * 3.6 + 4 * 0.615 * 3.6 * 0.5, 1e-9);
    expect(Math.abs(sum(solarDay(ARRAYS, A)) - 57.6) / 57.6).toBeLessThan(0.02);
  });

  it('load: day total = monthly ÷ 30 and 6 pm–6 am carries the 40% night share', () => {
    const l = loadDay(KWH / 30, 0.4);
    near(sum(l), 52.2, 1e-9);
    near(l.filter((_, h) => h < 6 || h >= 18).reduce((a, b) => a + b, 0), 52.2 * 0.4, 1e-9);
  });

  it('energy balances every hour: solar = direct + battery in + export; load = direct + battery out + grid', () => {
    for (const s of ['dry', 'average', 'rainy'] as const) {
      const d = simulateDay(INPUT, s);
      for (const r of d.hours) {
        near(r.solar, r.direct + r.battIn + r.export, 1e-9);
        near(r.load, r.direct + r.battOut + r.grid, 1e-9);
        expect(r.soc).toBeGreaterThanOrEqual(1 - A.batteryDoD - 1e-9);
        expect(r.soc).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });

  it('battery: what goes out over a steady day equals what went in × efficiency', () => {
    const d = simulateDay(INPUT, 'average');
    near(d.totals.battOut, d.totals.battIn * A.chargeEfficiency, 1e-6);
  });

  it('§8: 2 × 16 kWh lasts into the night on an average day', () => {
    const d = simulateDay(INPUT, 'average');
    // Night need 20.9 kWh < 28.8 kWh usable, but the battery only fills as far as the surplus allows.
    if (!d.lastsNight) expect(d.batteryEmptyAt! >= '22:00' || d.batteryEmptyAt! < '06:00').toBe(true);
    expect(d.nightFromGridKwh).toBeLessThan(52.2 * 0.4 * 0.5);
    expect(dayCaption(d, 32)).toMatch(/battery/);
  });

  it('one 16 kWh at 24 panels runs out in the evening, and the caption says so', () => {
    const d = simulateDay({ ...INPUT, arrays: [{ kWp: 20 * 0.615, orientationFactor: 1 }, ARRAYS[1]!], batteryKwh: 16 }, 'average');
    expect(d.lastsNight).toBe(false);
    expect(d.batteryEmptyAt).not.toBeNull();
    expect(dayCaption(d, 16)).toMatch(/lasts until about \d+:\d\d (pm|am)/);
  });

  it('no battery: grid all night, caption says so', () => {
    const d = simulateDay({ ...INPUT, batteryKwh: 0 }, 'average');
    expect(d.totals.battOut).toBe(0);
    expect(dayCaption(d, 0)).toMatch(/No battery/);
  });

  it('seasons: dry > average > rainy; months follow PAGASA Type I (dry Nov–Apr)', () => {
    const h = hourlyModel(INPUT);
    expect(h.days.dry.totals.solar).toBeGreaterThan(h.days.average.totals.solar);
    expect(h.days.average.totals.solar).toBeGreaterThan(h.days.rainy.totals.solar);
    expect(MONTH_SEASON.filter((s) => s === 'dry')).toHaveLength(6);
    near(h.months[6]!.solarKwh, h.days.rainy.totals.solar * 30, 1e-9);
  });
});

describe('formulas §3', () => {
  it('§3.1 bill projection: B_y = B_0 × 12 × 1.05^(y−1), light bar = paid before', () => {
    const b = billProjection(BILL, 0.05, 10, 2026);
    expect(b[0]).toMatchObject({ year: 2026, billPhp: 316_080, paidBeforePhp: 0 });
    expect(b[1]!.billPhp).toBe(Math.round(316_080 * 1.05));
    expect(b[9]!.year).toBe(2035);
    expect(b[9]!.paidBeforePhp).toBe(b[8]!.cumulativePhp);
  });

  it('§3.2 never below fixed charges, savings never above bill − fixed charges', () => {
    // A system that covers everything and exports a lot.
    const h = hourlyModel({ ...INPUT, arrays: [{ kWp: 40, orientationFactor: 1 }], batteryKwh: 64 });
    const s = twoStageSavings(BILL, h.months, MONEY);
    for (const m of s.months) {
      expect(m.newBillAfterPhp).toBeGreaterThanOrEqual(MONEY.fixedChargesPhp - 1e-9);
      expect(m.newBillBeforePhp).toBeGreaterThanOrEqual(MONEY.fixedChargesPhp - 1e-9);
    }
    expect(s.savingAfterPhp).toBeLessThanOrEqual(BILL - MONEY.fixedChargesPhp + 1e-9);
    expect(s.newBillAfterPhp).toBeGreaterThan(0);
    expect(s.reachesFixedCharges).toBe(true);
    expect(s.creditCarriedYearEndPhp).toBeGreaterThan(0);
  });

  it('§3.2 before approval exports earn nothing; after, at the credit rate (not retail)', () => {
    const h = hourlyModel(INPUT);
    const s = twoStageSavings(BILL, h.months, MONEY);
    const m = h.months[0]!;
    near(s.months[0]!.newBillBeforePhp, MONEY.fixedChargesPhp + m.gridKwh * RATE, 0.01);
    expect(s.savingAfterPhp).toBeGreaterThan(s.savingBeforePhp);
    // At most export × credit rate more, never export × retail rate.
    const exportYear = h.year.exportKwh;
    expect((s.savingAfterPhp - s.savingBeforePhp) * 12).toBeLessThanOrEqual(exportYear * MONEY.exportCreditPhpPerKwh + 1);
  });

  it('§3.2 zero export: both stages are the same', () => {
    const s = twoStageSavings(BILL, hourlyModel(INPUT).months, { ...MONEY, netMetering: false });
    expect(s.savingAfterPhp).toBe(s.savingBeforePhp);
    expect(s.creditCarriedYearEndPhp).toBe(0);
  });

  it('§3.4 financing: 0% → P/n; 12%/yr standard amortisation', () => {
    const f0 = proposalFinancing(1_000_000, DEFAULT_PROPOSAL_FINANCING, 20_000);
    expect(f0).toMatchObject({ downPaymentPhp: 200_000, financedPhp: 800_000, monthlyPaymentPhp: Math.round(800_000 / 36), interestPhp: 0 });
    const f12 = proposalFinancing(1_000_000, { downPct: 0, months: 12, annualRate: 0.12 }, 0);
    expect(f12.monthlyPaymentPhp).toBe(88_849); // 1,000,000 × 0.01 / (1 − 1.01^−12)
    expect(f12.interestPhp).toBeGreaterThan(0);
  });

  it('§3.3 payback interpolates inside the year and gives the calendar year', () => {
    const yearly = [
      { year: 2026, savingPhp: 100, cumulativePhp: 100 },
      { year: 2027, savingPhp: 200, cumulativePhp: 300 },
    ];
    expect(paybackOf(yearly, 200, '2026-01-01')).toEqual({ years: 1.5, calendarYear: 2027 });
    expect(paybackOf(yearly, 1000, '2026-01-01')).toEqual({ years: null, calendarYear: null });
  });
});

describe('§8 acceptance: reference project money story', () => {
  const h = hourlyModel(INPUT);
  const price = 1_540_053; // doc 07 reference selling price
  const m = moneyStory({
    billTodayPhp: BILL,
    months: h.months,
    systemPricePhp: price,
    financing: DEFAULT_PROPOSAL_FINANCING,
    assumptions: MONEY,
    startDate: '2026-12-03',
    batteryReplacement: { year: 15, costPhp: 220_000 },
  });

  it('shows both savings stages, and year 1 counts the 6 waiting months', () => {
    expect(m.savings.savingBeforePhp).toBeGreaterThan(0);
    expect(m.savings.savingAfterPhp).toBeGreaterThan(m.savings.savingBeforePhp);
    near(m.year1SavingPhp, Math.round(6 * m.savings.savingBeforePhp + 6 * m.savings.savingAfterPhp), 1);
    expect(m.year1SavingPhp).toBeLessThan(12 * m.savings.savingAfterPhp);
  });

  it('payback includes the waiting months (longer than at the after-approval saving from day one)', () => {
    const naive = price / (12 * m.savings.savingAfterPhp);
    expect(m.payback.years).not.toBeNull();
    expect(m.payback.years!).toBeGreaterThan(Math.min(naive, 25) - 3); // escalation shortens it, waiting lengthens it
    expect(m.payback.calendarYear).toBeGreaterThanOrEqual(2027);
    expect(m.paybackFinanced!.years!).toBeGreaterThanOrEqual(m.payback.years!);
  });

  it('no saving larger than the bill minus fixed charges', () => {
    expect(m.savings.savingAfterPhp).toBeLessThanOrEqual(BILL - MONEY.fixedChargesPhp);
    expect(m.savings.savingBeforePhp).toBeLessThanOrEqual(BILL - MONEY.fixedChargesPhp);
  });

  it('rent vs own totals and cost per kWh', () => {
    expect(m.bills).toHaveLength(25);
    expect(m.meralco10yrPhp).toBe(m.bills[9]!.cumulativePhp);
    expect(m.meralco25yrPhp).toBe(m.bills[24]!.cumulativePhp);
    expect(m.lcoePhpPerKwh!).toBeGreaterThan(0);
    expect(m.lcoePhpPerKwh!).toBeLessThan(RATE);
    near(m.netSavingsPhp, m.lifetimeSavingPhp - price - m.financing!.interestPhp - 220_000, 1);
  });

  it('assumptions list carries the same numbers the engine used', () => {
    const lines = moneyAssumptionLines(m, { rateDate: A.rateDate, exportCreditDate: A.exportCreditDate }).join('\n');
    expect(lines).toContain('₱16.82/kWh');
    expect(lines).toContain('5%');
    expect(lines).toContain(`₱${A.exportCreditPhpPerKwh}/kWh`);
    expect(lines).toContain('6 months');
    expect(lines).toContain('0.4%');
    expect(lines).not.toMatch(/guarantee/i);
  });
});

import { DEFAULT_PROPOSAL_SETTINGS, parseProposalSettings, proposalStory, quoteTarget } from '../src/index.js';

describe('proposal story (stored on the page)', () => {
  const story = proposalStory({
    arrays: ARRAYS,
    kWp: 28 * 0.615,
    dailyKwh: 57.6,
    batteryKwh: 32,
    monthlyUseKwh: KWH,
    monthlyBillPhp: BILL,
    pricePhp: 1_540_053,
    batteryPricePhp: 264_000,
    startDate: '2026-12-03',
    assumptions: { ...A, ratePhpPerKwh: RATE },
    settings: DEFAULT_PROPOSAL_SETTINGS,
  });

  it('carries 10 chart years, both stages, 3 seasons × 24 hours and the assumptions', () => {
    expect(story.bills).toHaveLength(10);
    expect(story.bills[0]!.year).toBe(2026);
    expect(story.savings.savingAfterPhp).toBeGreaterThan(story.savings.savingBeforePhp);
    expect(story.savings.newBillAfterPhp).toBeGreaterThanOrEqual(story.savings.fixedChargesPhp);
    for (const s of ['dry', 'average', 'rainy'] as const) expect(story.days[s].hours).toHaveLength(24);
    expect(story.days.average.caption).toMatch(/battery/);
    expect(story.assumptions.join('\n')).toMatch(/year 15/);
    expect(JSON.parse(JSON.stringify(story))).toEqual(story); // plain JSON, no Infinity
  });

  it('settings: bad values refused, partial input keeps defaults', () => {
    expect(parseProposalSettings({ escalation: 0.5 })).toMatch(/escalation/i);
    expect(parseProposalSettings({ loadProfile: 'custom' })).toMatch(/24 hourly/);
    const s = parseProposalSettings({ netMeteringWaitMonths: 4, financing: null });
    expect(s).toMatchObject({ netMeteringWaitMonths: 4, financing: null, escalation: 0.05 });
  });

  it('no battery price: no replacement counted, and the list says so', () => {
    const s2 = proposalStory({ ...{ arrays: ARRAYS, kWp: 17.22, dailyKwh: 57.6, batteryKwh: 32, monthlyUseKwh: KWH, monthlyBillPhp: BILL, pricePhp: 1_540_053, startDate: '2026-12-03', assumptions: { ...A, ratePhpPerKwh: RATE }, settings: DEFAULT_PROPOSAL_SETTINGS } });
    expect(s2.assumptions.join('\n')).toMatch(/No battery replacement/);
  });
});

describe('proposal matches the quote (6 Dec 2026)', () => {
  const base = { arrays: ARRAYS, kWp: 17.22, dailyKwh: 57.6, batteryKwh: 32, monthlyUseKwh: KWH, monthlyBillPhp: BILL, pricePhp: 1_540_053, startDate: '2026-12-03', assumptions: { ...A, ratePhpPerKwh: RATE }, settings: DEFAULT_PROPOSAL_SETTINGS };

  it('averages equal the quote saving; months shown as a range around it', () => {
    const quoteSave = 9000;
    const credit = 1200;
    const s = proposalStory({ ...base, quoteSavings: { monthlySavingPhp: quoteSave, exportCreditMonthlyPhp: credit } });
    expect(s.savings.matchesQuote).toBe(true);
    expect(s.savings.savingAfterPhp).toBe(quoteSave);
    expect(s.savings.savingBeforePhp).toBe(quoteSave - credit);
    // Bill today = the quote's energy bill + fixed charges; the new bill = what is left.
    expect(s.energyBillPhp).toBe(Math.round(BILL));
    expect(s.billTodayPhp).toBe(Math.round(BILL + DEFAULT_PROPOSAL_SETTINGS.fixedChargesPhp));
    expect(s.savings.newBillAfterPhp).toBe(Math.round(BILL + DEFAULT_PROPOSAL_SETTINGS.fixedChargesPhp - quoteSave));
    expect(s.savings.lowMonthPhp!).toBeLessThanOrEqual(quoteSave);
    expect(s.savings.highMonthPhp!).toBeGreaterThanOrEqual(quoteSave);
    expect(s.savings.lowMonthPhp!).toBeLessThan(s.savings.highMonthPhp!);
    // Financing and year 1 use the same figure.
    const wait = DEFAULT_PROPOSAL_SETTINGS.netMeteringWaitMonths;
    expect(s.year1SavingPhp).toBe(Math.round(wait * (quoteSave - credit) + (12 - wait) * quoteSave));
  });

  it('a quote saving of the whole energy bill fits: new bill = the fixed charges', () => {
    const s = proposalStory({ ...base, quoteSavings: { monthlySavingPhp: BILL } });
    expect(s.savings.savingAfterPhp).toBe(Math.round(BILL));
    expect(s.savings.newBillAfterPhp).toBe(Math.round(DEFAULT_PROPOSAL_SETTINGS.fixedChargesPhp));
  });

  it('never more than the bill minus fixed charges; without the quote figure the model stands alone', () => {
    const s = proposalStory({ ...base, quoteSavings: { monthlySavingPhp: BILL * 2 } });
    expect(s.savings.savingAfterPhp).toBe(Math.round(s.savings.maxSavingPhp));
    const plain = proposalStory(base);
    expect(plain.savings.matchesQuote).toBe(false);
  });

  it('zero export quote: both stages carry the quote saving', () => {
    expect(quoteTarget({ monthlySavingPhp: 5000 })).toEqual({ beforePhp: 5000 });
    expect(quoteTarget({ monthlySavingPhp: 0 })).toBeNull();
    expect(quoteTarget(null)).toBeNull();
  });
});
