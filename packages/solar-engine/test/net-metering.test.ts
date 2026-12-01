import { describe, expect, it } from 'vitest';
import {
  buildQuoteDocument,
  catalog,
  computeProject,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_TERMS,
  quoteOptionFromProject,
  savings,
  secondBattery,
  withAssumptions,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

// A 40 kWh/day house (24 day / 16 night), 50 kWh/day of solar, rate ₱16, credit ₱10.
const base = { productionKwhPerDay: 50, dayLoadKwh: 24, nightLoadKwh: 16, installedCostPhp: 400_000 };
const zero = withAssumptions({ ratePhpPerKwh: 16, exportCreditPhpPerKwh: 10 });
const net = withAssumptions({ ratePhpPerKwh: 16, exportCreditPhpPerKwh: 10, exportMode: 'net-metering' });

describe('net metering (2026-12-01)', () => {
  it('zero export stays the default, so doc 04 is unchanged', () => {
    expect(DEFAULT_ASSUMPTIONS.exportMode).toBe('zero');
    const s = savings({ ...base, batteryKwh: 0, assumptions: zero });
    expect(s.exportedKwhPerDay).toBe(0);
    expect(s.exportCreditMonthlyPhp).toBe(0);
    expect(s.wastedKwhPerDay).toBeCloseTo(26, 9);
    expect(s.monthlySavingPhp).toBeCloseTo(24 * 16 * 30, 6);
    expect(s.billCoverage).toBeCloseTo(24 / 40, 9);
  });

  it('credits exported surplus at the export credit, not the retail rate', () => {
    // No battery: 26 kWh/day exported, worth 26 × 10 × 30 = ₱7,800 (bill left after self-use: 16 × 16 × 30 = ₱7,680, so capped).
    const s = savings({ ...base, batteryKwh: 0, assumptions: net });
    expect(s.exportedKwhPerDay).toBeCloseTo(26, 9);
    expect(s.exportCreditMonthlyPhp).toBeCloseTo(7680, 6);
    expect(s.exportCreditCapped).toBe(true);
    expect(s.monthlySavingPhp).toBeCloseTo(24 * 16 * 30 + 7680, 6);
    expect(s.billCoverage).toBeCloseTo(1, 9);
    // The part of the export beyond the bill earns nothing: 26 − 7680 / 300 = 0.4 kWh/day
    expect(s.wastedKwhPerDay).toBeCloseTo(0.4, 9);
  });

  it('with a battery, only what the battery does not take is exported', () => {
    // 10 kWh battery: shifted = min(26 × 0.95, 9, 16) = 9; charged from 9 / 0.95 kWh; exported = 26 − 9.4737
    const s = savings({ ...base, batteryKwh: 10, assumptions: net });
    expect(s.shiftedKwhPerDay).toBeCloseTo(9, 9);
    const exported = 26 - 9 / 0.95;
    expect(s.exportedKwhPerDay).toBeCloseTo(exported, 9);
    // Imports left: 40 − 33 = 7 kWh/day = ₱3,360/month; credit exported × 10 × 30 = ₱4,958 → capped at ₱3,360
    expect(s.exportCreditMonthlyPhp).toBeCloseTo(3360, 6);
    expect(s.selfUseSavingPhp).toBeCloseTo(33 * 16 * 30, 6);
  });

  it('a small export is credited in full', () => {
    const s = savings({ ...base, productionKwhPerDay: 28, batteryKwh: 0, assumptions: net });
    expect(s.exportedKwhPerDay).toBeCloseTo(4, 9);
    expect(s.exportCreditMonthlyPhp).toBeCloseTo(4 * 10 * 30, 6);
    expect(s.exportCreditCapped).toBe(false);
    expect(s.wastedKwhPerDay).toBeCloseTo(0, 9);
  });

  it('a 2nd battery is worth less under net metering: rate minus the lost credit', () => {
    const p = { surplusKwh: 30, unitKwh: 10, unitPricePhp: 60_000, nightNeedKwh: 20 };
    const z = secondBattery({ ...p, assumptions: zero });
    const n = secondBattery({ ...p, assumptions: net });
    expect(n.extraShiftedKwhPerDay).toBeCloseTo(z.extraShiftedKwhPerDay, 9);
    expect(n.monthlySavingPhp).toBeCloseTo(z.extraShiftedKwhPerDay * (16 - 10 / 0.95) * 30, 6);
    expect(n.paybackYears).toBeGreaterThan(z.paybackYears);
  });

  it('Rev B: net metering never lowers the saving, and the quote shows the credit', () => {
    const zr = computeProject(REV_B_INPUT);
    const nr = computeProject({ ...REV_B_INPUT, assumptions: { ...REV_B_INPUT.assumptions, exportMode: 'net-metering' } });
    nr.options.forEach((o, i) => {
      expect(o.savings.monthlySavingPhp).toBeGreaterThanOrEqual(zr.options[i]!.savings.monthlySavingPhp - 1e-6);
      expect(o.savings.monthlySavingPhp).toBeCloseTo(o.savings.selfUseSavingPhp + o.savings.exportCreditMonthlyPhp, 6);
    });
    const options = nr.options.map((po) =>
      quoteOptionFromProject(po, { designId: `d-${po.option.label}`, panel: catalog.TCL_615, batteryName: catalog.TIANNENG_16.model }),
    );
    const withExport = options.find((o) => (o.exportCreditMonthlyPhp ?? 0) > 0);
    const doc = buildQuoteDocument({
      company: { name: 'Test Installer' },
      client: { name: 'Client' },
      monthlyUseKwh: nr.consumption.monthlyKwh,
      monthlyBillPhp: nr.consumption.monthlyPhp,
      assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4, exportMode: 'net-metering', exportCreditPhpPerKwh: 10.63, exportCreditDate: '2026-11' },
      options,
      selected: withExport?.label ?? 'Good',
      terms: { ...DEFAULT_TERMS, issuedOn: '2026-12-01' },
      quoteNo: 'Q-1',
    });
    expect(doc.assumptions.join(' ')).toMatch(/Net metering: .*₱10\.63\/kWh/);
    if (withExport) expect(doc.savings.some((r) => r.label === 'Net-metering credit')).toBe(true);
    // Old saved quotes (no exportMode) still read as zero export
    const old = buildQuoteDocument({ company: { name: 'x' }, client: { name: 'y' }, monthlyUseKwh: 1, monthlyBillPhp: 1, assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4 }, options, selected: 'Good', terms: { ...DEFAULT_TERMS, issuedOn: '2026-12-01' }, quoteNo: 'Q-2' });
    expect(old.assumptions.join(' ')).toMatch(/Zero export/);
    expect(old.savings.some((r) => r.label === 'Net-metering credit')).toBe(false);
  });
});
