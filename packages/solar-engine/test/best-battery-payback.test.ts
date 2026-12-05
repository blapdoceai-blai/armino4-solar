/**
 * Doc 04 Rev B: Best keeps the 2nd 16 kWh battery (Billy, Dec 5, 2026) and shows its own payback:
 * surplus 19.7 kWh × 0.95 = 18.7 kWh vs 14.4 kWh for one → ≈ 4.3 kWh/day more →
 * ₱110,000 ÷ (4.3 × ₱15.55 × 360) ≈ 4.6 years, "not worth it" by doc 02 §6.
 */
import { describe, expect, it } from 'vitest';
import { computeProject, nthBattery, secondBattery, extraBatteryPayback } from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const within2pct = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected) / Math.abs(expected)).toBeLessThanOrEqual(0.02);

// Doc 04: ₱26,000 bill at ₱15.55/kWh.
const input = { ...REV_B_INPUT, monthlyKwh: 26_000 / 15.55, assumptions: { ...REV_B_INPUT.assumptions, ratePhpPerKwh: 15.55 } };
const r = computeProject(input);
const by = (l: string) => r.options.find((o) => o.option.label === l)!;

describe('doc 04 Rev B — Best shows the 2nd battery payback', () => {
  it('Best keeps 2 × 16 kWh on 24 panels; Better uses 1', () => {
    expect(by('Best').option.production.panels).toBe(24);
    expect(by('Best').option.batteryCount).toBe(2);
    expect(by('Better').option.batteryCount).toBe(1);
    within2pct(by('Best').option.surplusKwh, 19.7);
  });
  it('2nd battery shifts ≈ 4.3 kWh/day → ≈ 4.6-year payback, not worth it', () => {
    const x = by('Best').extraBattery!;
    expect(x.count).toBe(2);
    expect(x.unitPricePhp).toBe(110_000);
    within2pct(x.extraShiftedKwhPerDay, 4.3);
    within2pct(x.paybackYears!, 4.6);
    expect(x.verdict).toBe('not worth it');
  });
  it('one-battery options carry no extra-battery payback', () => {
    expect(by('Good').extraBattery).toBeUndefined();
    expect(by('Better').extraBattery).toBeUndefined();
  });
});

describe('nthBattery', () => {
  const A = input.assumptions;
  const p = { surplusKwh: 19.7, unitKwh: 16, unitPricePhp: 110_000, nightNeedKwh: 22.3, assumptions: A };
  it('count 2 is the doc 02 §6 2nd-battery formula', () => {
    expect(nthBattery({ ...p, count: 2 })).toEqual(secondBattery(p));
  });
  it('a 3rd battery with the surplus already used shifts nothing', () => {
    const x = nthBattery({ ...p, count: 3 });
    expect(x.extraShiftedKwhPerDay).toBe(0);
    expect(x.paybackYears).toBe(Infinity);
  });
  it('no price → no payback or verdict', () => {
    const o = by('Best').option;
    const x = extraBatteryPayback(o, r.consumption.nightKwh, by('Best').bom.lines.map((l) => (l.section === 'battery' ? { ...l, unitPricePhp: null } : l)))!;
    expect(x.paybackYears).toBeNull();
    expect(x.verdict).toBeNull();
    within2pct(x.extraShiftedKwhPerDay, 4.3);
  });
});
