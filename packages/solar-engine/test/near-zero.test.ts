import { describe, expect, it } from 'vitest';
import {
  buildQuoteDocument,
  catalog,
  computeProject,
  DEFAULT_TERMS,
  MERALCO_FIXED_CHARGES_PHP,
  nearZeroBill,
  nearZeroClientLine,
  quoteNearZeroFrom,
  quoteOptionFromProject,
  withAssumptions,
  type ProjectInput,
  type QuoteDocInput,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

// Rev B with three times the roof: room for a near-zero system.
const BIG: ProjectInput = { ...REV_B_INPUT, surfaces: REV_B_INPUT.surfaces.map((s) => ({ ...s, maxPanels: s.maxPanels * 3 })) };
const NM = (i: ProjectInput): ProjectInput => ({ ...i, assumptions: { ...i.assumptions, exportMode: 'net-metering' } });
const opt = (i: ProjectInput, label: string) => computeProject(i).options.find((o) => o.option.label === label)!;

const quoteInput = (i: ProjectInput, selected: QuoteDocInput['selected'] = 'Best'): QuoteDocInput => {
  const r = computeProject(i);
  return {
    company: { name: 'Test Installer' },
    client: { name: 'Reference residence' },
    monthlyUseKwh: r.consumption.monthlyKwh,
    monthlyBillPhp: r.consumption.monthlyPhp,
    assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4, exportMode: i.assumptions.exportMode },
    options: r.options.map((po) => quoteOptionFromProject(po, { designId: `d-${po.option.label}`, panel: catalog.TCL_615, batteryName: catalog.TIANNENG_16.model })),
    selected,
    terms: { ...DEFAULT_TERMS, issuedOn: '2026-12-06' },
    quoteNo: 'Q-NZ-1',
  };
};

describe('Near-zero bill option (Billy 2026-12-06)', () => {
  it('Meralco fixed charges default: Nov 2026 ₱6 metering + ₱17 supply, + 12% VAT, dated and editable', () => {
    expect(MERALCO_FIXED_CHARGES_PHP).toBeCloseTo((6 + 17) * 1.12, 2);
    expect(withAssumptions().fixedChargesPhpPerMonth).toBe(25.76);
    expect(withAssumptions().fixedChargesDate).toBe('2026-11');
  });

  it('zero export: sized on a rainy-season day, battery for the night, only the fixed charges remain every month', () => {
    const nz = opt(BIG, 'Near-zero');
    const best = opt(BIG, 'Best');
    const o = nz.option;
    expect(o.nearZero!.reached).toBe(true);
    expect(o.nearZero!.basis).toBe('rainy-season-day');
    expect(o.nearZero!.monthlyBillsPhp).toEqual(Array(12).fill(25.76));
    // More panels than Best, the same battery (night + brownout reserve), the best-tier inverter rule.
    expect(o.production.panels).toBeGreaterThan(best.option.production.panels);
    expect(o.batteryCount).toBe(best.option.batteryCount);
    // On a rainy-season day (sun × 0.8) the panels still cover the day and fill the battery for the night.
    const c = computeProject(BIG).consumption;
    expect(o.production.dailyKwh * 0.8).toBeGreaterThanOrEqual(c.dayKwh + c.nightKwh / BIG.assumptions.chargeEfficiency - 1e-6);
    // ... and not far more: about 130-150% of use (panels go in whole strings, so it can't stop at the exact kWh).
    expect(o.offset).toBeGreaterThan(1.25);
    expect(o.offset).toBeLessThan(1.5);
    // The usual safety checks still run on the bigger array.
    expect(o.checks.find((x) => x.code === 'PV_MAX_INPUT')?.status).toBe('pass');
    expect(o.unstrung.every((u) => u.panels === 0)).toBe(true);
  });

  it('net metering: banked credits from the dry months cover the rainy ones, so it can be smaller', () => {
    const zero = opt(BIG, 'Near-zero').option;
    const net = opt(NM(BIG), 'Near-zero').option;
    expect(net.nearZero!.reached).toBe(true);
    expect(net.nearZero!.basis).toBe('year-with-banked-credits');
    expect(net.production.panels).toBeLessThanOrEqual(zero.production.panels);
  });

  it('roof too small (Rev B): marked not reached, never a fake design, and left off the quote', () => {
    const o = opt(REV_B_INPUT, 'Near-zero').option;
    expect(o.limitedBySite).toBe(true);
    expect(o.nearZero!.reached).toBe(false);
    expect(o.nearZero!.blockedBy).toBe('roof');
    expect(o.nearZero!.highestBillPhp).toBeGreaterThan(1000);
    expect(nearZeroClientLine(quoteNearZeroFrom(o.nearZero)!)).toBe('Roof too small for near-zero.');
    const doc = buildQuoteDocument(quoteInput(REV_B_INPUT));
    expect(doc.summary.map((s) => s.label)).not.toContain('Near-zero');
    expect(doc.sameAs.map((s) => s.label)).not.toContain('Near-zero');
    expect(doc.summary.some((s) => s.billAfter)).toBe(false);
  });

  it('quote: the Near-zero line names the fixed charges and never promises ₱0', () => {
    const doc = buildQuoteDocument(quoteInput(BIG, 'Near-zero'));
    const s = doc.summary.find((x) => x.label === 'Near-zero')!;
    expect(s.billAfter).toBe('Only Meralco fixed charges remain: about ₱26/month (Meralco 2026-11). Not a ₱0 bill.');
    expect(doc.savings.find((r) => r.label === 'Bill after solar')!.value).toMatch(/fixed charges/);
    expect(doc.assumptions.join(' ')).toMatch(/Meralco's fixed charges \(₱25\.76\/month as of 2026-11\) always remain/);
    expect(doc.summary.find((x) => x.label === 'Best')!.billAfter).toBeUndefined();
  });

  it('when Best already reaches near-zero (same system), Best carries the line', () => {
    const r = computeProject(NM(BIG));
    const best = r.options.find((o) => o.option.label === 'Best')!;
    const nz = r.options.find((o) => o.option.label === 'Near-zero')!;
    if (nz.option.production.panels === best.option.production.panels) {
      const doc = buildQuoteDocument(quoteInput(NM(BIG), 'Best'));
      expect(doc.sameAs).toContainEqual({ label: 'Near-zero', sameAs: 'Best' });
      expect(doc.summary.find((x) => x.label === 'Best')!.billAfter).toMatch(/Only Meralco fixed charges remain/);
    } else {
      expect(nz.option.production.panels).toBeGreaterThan(best.option.production.panels);
    }
  });

  it('net metering above 100 kW is not near-zero', () => {
    const a = withAssumptions({ exportMode: 'net-metering' });
    const n = nearZeroBill({ productionKwhPerDay: 500, dayLoadKwh: 100, nightLoadKwh: 50, batteryKwh: 200, assumptions: a, kWp: 140 });
    expect(n.reached).toBe(false);
    expect(n.blockedBy).toBe('net-metering-cap');
    expect(nearZeroClientLine(quoteNearZeroFrom(n)!)).toMatch(/100 kW/);
  });

  it('uses the edited fixed charges and shows the bill before solar', () => {
    const a = withAssumptions({ fixedChargesPhpPerMonth: 40, fixedChargesDate: '2026-12' });
    const n = nearZeroBill({ productionKwhPerDay: 100, dayLoadKwh: 30, nightLoadKwh: 20, batteryKwh: 40, assumptions: a });
    expect(n.reached).toBe(true);
    expect(n.highestBillPhp).toBe(40);
    expect(n.fixedChargesDate).toBe('2026-12');
    expect(n.billBeforePhp).toBeCloseTo(50 * 16.82 * 30 + 40, 2);
    // No battery under zero export: the night is always bought, so never near-zero.
    expect(nearZeroBill({ productionKwhPerDay: 100, dayLoadKwh: 30, nightLoadKwh: 20, batteryKwh: 0, assumptions: a }).reached).toBe(false);
  });
});
