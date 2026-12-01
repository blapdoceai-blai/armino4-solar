/**
 * Doc 07 acceptance test: with doc 04 inputs the engine must return each number within ±2%.
 * Phase 2 must not start until this file passes.
 */
import { describe, expect, it } from 'vitest';
import {
  catalog,
  consumptionFromBillPhp,
  mountingQuantities,
  nightCoverage,
  priceLine,
  production,
  runSafetyChecks,
  secondBattery,
  summariseMppts,
  surplus,
  totalBom,
} from '../src/index.js';
import {
  A,
  ARRAYS_24,
  ARRAYS_28,
  BILL_PHP,
  INVERTER,
  PANEL,
  PURCHASED_28,
  ROWS_28,
  STRINGS_24_DOC04,
  SURFACES,
} from './fixtures.js';

const within2pct = (actual: number, expected: number) => {
  expect(Math.abs(actual - expected) / Math.abs(expected)).toBeLessThanOrEqual(0.02);
};

const c = consumptionFromBillPhp(BILL_PHP, A);
const p24 = production(ARRAYS_24, SURFACES, PANEL, A);
const p28 = production(ARRAYS_28, SURFACES, PANEL, A);
const { ITEM, PRICES, TIANNENG_16, GOODWE_GW12K_ET } = catalog;

describe('doc 04 acceptance — consumption', () => {
  it('₱26,000 → 1,672 kWh/month, 56 kWh/day, night need 22.3 kWh', () => {
    within2pct(c.monthlyKwh, 1672);
    within2pct(c.dailyKwh, 56);
    within2pct(c.nightKwh, 22.3);
    within2pct(c.dayKwh, 33.4);
  });
  it('₱20,000 scenario → 1,286 kWh/month, 43 kWh/day', () => {
    const c20 = consumptionFromBillPhp(20_000, A);
    within2pct(c20.monthlyKwh, 1286);
    within2pct(c20.dailyKwh, 43);
  });
});

describe('doc 04 acceptance — energy balance', () => {
  it('24 panels: 48.7 kWh/day, surplus 15.3 kWh', () => {
    expect(p24.panels).toBe(24);
    within2pct(p24.dailyKwh, 48.7);
    within2pct(surplus(p24.dailyKwh, c.dayKwh), 15.3);
  });
  it('28 panels: 57.6 kWh/day, surplus 24.1 kWh, 17.2 kWp', () => {
    expect(p28.panels).toBe(28);
    within2pct(p28.kWp, 17.2);
    within2pct(p28.dailyKwh, 57.6);
    within2pct(surplus(p28.dailyKwh, c.dayKwh), 24.1);
  });
});

describe('doc 04 acceptance — strings (real TCL TCL-MI615-DT210RP-66NS 615 W datasheet, per Billy 2026-11-29)', () => {
  // Doc 04 lists ≈ 443 V / 28.6 A, which came from a panel with Voc ≈ 54.3 V, Isc 14.3 A.
  // With the TCL datasheet: 8 × 49.2 V × 1.02 = 401.5 V; 2 strings × 15.6 A = 31.2 A.
  const mppts = summariseMppts(STRINGS_24_DOC04, PANEL, A);
  it('8 × TCL TCL-MI615-DT210RP-66NS 615 W ≈ 401.5 V cold Voc — under 500 V and under the ES Uniq 560 V standby limit', () => {
    within2pct(mppts[0]!.vocColdV, 401.5);
    expect(mppts[0]!.vocColdV).toBeLessThan(500);
  });
  it('2 strings ≈ 31.2 A Isc; MPPT 2 (4 + 4) ≈ 200.7 V', () => {
    within2pct(mppts[0]!.iscTotalA, 31.2);
    within2pct(mppts[1]!.vocColdV, 200.7);
  });
  it('on the GoodWe ES Uniq 12 kW: cold Voc and Isc per MPPT (48 A) pass', () => {
    const r = runSafetyChecks({
      supplyPhase: 'single',
      panel: PANEL,
      inverter: INVERTER,
      strings: STRINGS_24_DOC04,
      surfaces: SURFACES,
      totalPanels: 24,
      assumptions: A,
    });
    const status = (code: string) => r.find((x) => x.code === code)?.status;
    expect(status('VOC_COLD_MPPT1')).toBe('pass');
    expect(status('ISC_MPPT1')).toBe('pass');
    expect(status('ISC_MPPT2')).toBe('pass');
  });
  it('31.2 A would fail the doc 02 example limit of 29 A per MPPT', () => {
    expect(mppts[0]!.iscTotalA).toBeGreaterThan(29);
  });
});

describe('doc 04 acceptance — wrong inverter flagged', () => {
  it('GW12K-ET is flagged as wrong for a single-phase home with a 48 V LV battery', () => {
    const r = runSafetyChecks({
      supplyPhase: 'single',
      panel: PANEL,
      inverter: GOODWE_GW12K_ET,
      battery: TIANNENG_16,
      batteryCount: 2,
      strings: STRINGS_24_DOC04,
      surfaces: SURFACES,
      totalPanels: 24,
      assumptions: A,
    });
    expect(r.find((x) => x.code === 'PHASE')?.status).toBe('fail');
    expect(r.find((x) => x.code === 'BATTERY_CLASS')?.status).toBe('fail');
  });
});

describe('doc 04 acceptance — 2nd battery', () => {
  const run = (sur: number) =>
    secondBattery({ surplusKwh: sur, unitKwh: 16, unitPricePhp: 110_000, nightNeedKwh: c.nightKwh, assumptions: A });
  it('24 panels: shifts ≈ 0.1 kWh/day — not worth it', () => {
    const r = run(surplus(p24.dailyKwh, c.dayKwh));
    expect(r.extraShiftedKwhPerDay).toBeLessThan(0.2);
    expect(r.verdict).toBe('not worth it');
  });
  it('28 panels: shifts ≈ 8.5 kWh/day, ≈ ₱3,973/mo, ≈ 2.3-yr payback — worth it', () => {
    const r = run(surplus(p28.dailyKwh, c.dayKwh));
    within2pct(r.extraShiftedKwhPerDay, 8.5);
    within2pct(r.monthlySavingPhp, 3973);
    within2pct(r.paybackYears, 2.3);
    expect(r.verdict).toBe('worth it');
  });
});

describe('doc 04 — night coverage (one 16 kWh at 70% SOC at 6 pm)', () => {
  it('9.6 kWh usable → 43% of night → runs out ≈ 11:10 pm', () => {
    const n = nightCoverage({ capacityKwh: 16, socAt6pm: 0.7, nightLoadKwh: c.nightKwh, assumptions: A });
    within2pct(n.usableKwh, 9.6);
    within2pct(n.nightShareCovered, 0.43);
    expect(n.runsOutAt).toBe('23:10');
  });
  it('essentials only (6.5 kWh) lasts the night; + 1 aircon (13.5 kWh) runs out ≈ 2:30 am', () => {
    expect(nightCoverage({ capacityKwh: 16, socAt6pm: 0.7, nightLoadKwh: 6.5, assumptions: A }).lastsNight).toBe(true);
    const ac = nightCoverage({ capacityKwh: 16, socAt6pm: 0.7, nightLoadKwh: 13.5, assumptions: A });
    expect(ac.runsOutAt).toMatch(/^02:(2|3)\d$/);
  });
});

describe('doc 04 acceptance — Prime Tech BOM for 28 panels = ₱550,340 (Nov 28, 2026 SRP)', () => {
  const manual = [
    priceLine(ITEM.dc6Red, PURCHASED_28.dc6RedRolls, 'dc', PRICES, 'manual'),
    priceLine(ITEM.dc6Black, PURCHASED_28.dc6BlackRolls, 'dc', PRICES, 'manual'),
    priceLine(ITEM.mc4, PURCHASED_28.mc4Pairs, 'dc', PRICES, 'manual'),
  ];
  const main = [
    priceLine(ITEM.panelTcl615, 28, 'panels', PRICES),
    priceLine(ITEM.inverterEsUniq12, 1, 'inverter', PRICES),
    priceLine(ITEM.battery16, 2, 'battery', PRICES),
  ];

  it('purchased quantities price to exactly ₱550,340 (₱488,000 equipment + ₱62,340 mounting & DC)', () => {
    const q = PURCHASED_28;
    const bom = totalBom([
      ...main,
      priceLine(ITEM.rail, q.rails, 'mounting', PRICES),
      priceLine(ITEM.splice, q.splices, 'mounting', PRICES),
      priceLine(ITEM.lFoot, q.lFeet, 'mounting', PRICES),
      priceLine(ITEM.midClamp, q.midClamps, 'mounting', PRICES),
      priceLine(ITEM.endClamp, q.endClamps, 'mounting', PRICES),
      priceLine(ITEM.lug, q.lugs, 'mounting', PRICES),
      priceLine(ITEM.clip, q.clips, 'mounting', PRICES),
      ...manual,
    ]);
    expect(bom.totalPhp).toBe(550_340);
    expect((bom.sectionTotals.panels ?? 0) + (bom.sectionTotals.inverter ?? 0) + (bom.sectionTotals.battery ?? 0)).toBe(488_000);
    expect(bom.unpricedLines).toHaveLength(0);
  });

  it('engine-computed mounting quantities (doc 02 §8) price within ±2% of ₱550,340', () => {
    const m = mountingQuantities(ROWS_28, PANEL);
    const bom = totalBom([
      ...main,
      priceLine(ITEM.rail, m.rails, 'mounting', PRICES),
      priceLine(ITEM.splice, m.splices, 'mounting', PRICES),
      priceLine(ITEM.lFoot, m.lFeet, 'mounting', PRICES),
      priceLine(ITEM.midClamp, m.midClamps, 'mounting', PRICES),
      priceLine(ITEM.endClamp, m.endClamps, 'mounting', PRICES),
      priceLine(ITEM.lug, m.groundingLugs, 'mounting', PRICES),
      priceLine(ITEM.clip, m.earthingClips, 'mounting', PRICES),
      ...manual,
    ]);
    within2pct(bom.totalPhp, 550_340);
  });
});
