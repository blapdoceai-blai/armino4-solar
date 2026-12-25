/**
 * Doc 07 acceptance test against doc 04 Rev D (2026-12-07): Deye SUN-12K-SG01LP1-EU-AM3-P,
 * 2 × Dyness 16 kWh, 28 × TCL 615 W, 3-MPPT string plan. Each number within ±2%.
 *
 * Panel values: the TCL TCL-MI615-DT210RP-66NS datasheet reading (catalog.TCL_615: Voc 49.2 V,
 * Vmp 41.8 V, Isc 15.6 A, Imp 14.72 A), chosen by Billy 2026-12-07 over doc 04's assumed values
 * (Voc 55.4 V, Vmp 46 V, Isc 14.3 A). Doc 04's string-table numbers (452 V, 28.6 A, 318 / 159 V hot)
 * therefore become 401.5 V, 31.2 A, 290.8 / 145.4 V hot. The 1 × 4 west-wall string is blocked by
 * PV-02 (below the 150 V MPPT minimum when hot), so Billy dropped the west wall (2026-12-07, doc 04 Rev D):
 * reference = 24 panels (Roof 1 16, Roof 2 4, carport 4), 14.76 kWp, MPPT 1 2 × 8, MPPT 2 1 × 8, MPPT 3 unused.
 *
 * TODO fixtures (not on file, not invented): Purchase_List_Recommended_Deye_Dyness_TCL.xlsx line items,
 * the exact Dyness 16 kWh model and its Deye compatibility letter, the battery short-circuit current,
 * the AM3-P PDF, ARMINO4_Safety_Compliance_Matrix.xlsx.
 */
import { describe, expect, it } from 'vitest';
import {
  catalog,
  consumptionFromBillPhp,
  dynessPowerbrick,
  buildBom,
  offers,
  turnkeyPricing,
  DEFAULT_PRICING,
  production,
  runSafetyChecks,
  secondBattery,
  summariseMppts,
  surplus,
  type CheckInput,
  type StringDef,
  type Surface,
} from '../src/index.js';
import type { PanelRow } from '../src/mounting.js';
import { DEYE_AM3_12K } from '../src/catalog/deye-am3-12k-2026-12-07.js';
import { A, BILL_PHP } from './fixtures.js';

const within2pct = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected) / Math.abs(expected)).toBeLessThanOrEqual(0.02);

/** TCL 615 W datasheet reading (Billy 2026-11-29; chosen for the reference test 2026-12-07). */
const PANEL = catalog.TCL_615;

/** Rev C surfaces: carport shares Roof 2's azimuth and tilt (Billy 2026-12-07). */
const SURFACES: Surface[] = [
  { id: 'roof1', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16 },
  { id: 'roof2', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, orientationGroup: 'roof2' },
  { id: 'westwall', name: 'West wall', type: 'wall', direction: 'W', orientationFactor: 0.5, maxPanels: 4 },
  { id: 'carport', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4, orientationGroup: 'roof2' },
];
const ARRAYS_24 = [
  { surfaceId: 'roof1', panels: 16 },
  { surfaceId: 'roof2', panels: 4 },
  { surfaceId: 'westwall', panels: 4 },
];
const ARRAYS_28 = [...ARRAYS_24, { surfaceId: 'carport', panels: 4 }];
/** Rev D reference design: west wall dropped. */
const ARRAYS_REF = [
  { surfaceId: 'roof1', panels: 16 },
  { surfaceId: 'roof2', panels: 4 },
  { surfaceId: 'carport', panels: 4 },
];

/** Doc 04 panel fit at 300 mm without the west wall: Roof 1 2 × 7 portrait + 2 landscape; Roof 2 3 portrait + 1 landscape; carport 4. */
const ROWS_REF: PanelRow[] = [
  { surfaceId: 'roof1', panels: 7, orientation: 'portrait' },
  { surfaceId: 'roof1', panels: 7, orientation: 'portrait' },
  { surfaceId: 'roof1', panels: 2, orientation: 'landscape' },
  { surfaceId: 'roof2', panels: 3, orientation: 'portrait' },
  { surfaceId: 'roof2', panels: 1, orientation: 'landscape' },
  { surfaceId: 'carport', panels: 4, orientation: 'portrait' },
];

/** Doc 04 Rev D string plan: one orientation per MPPT, west wall dropped. */
const STRINGS_REF: StringDef[] = [
  { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
  { surfaceId: 'roof1', series: 8, mppt: 1, input: 2 },
  { surfaceId: 'roof2', alsoSurfaceIds: ['carport'], series: 8, mppt: 2, input: 1 },
];
/** Rev C plan (with the 1 × 4 west wall on MPPT 3), kept to show why it was dropped. */
const STRINGS_REVC: StringDef[] = [...STRINGS_REF, { surfaceId: 'westwall', series: 4, mppt: 3, input: 1 }];

/** Dyness 16 kWh: repo candidate PowerBrick Max (16.08 kWh, 200 A). Exact model [TO SOURCE]. */
const DYNESS_16 = dynessPowerbrick.DYNESS_POWERBRICK_MAX;

const base = (over: Partial<CheckInput> = {}): CheckInput => ({
  supplyPhase: 'single',
  panel: PANEL,
  inverter: DEYE_AM3_12K,
  battery: DYNESS_16,
  batteryCount: 2,
  strings: STRINGS_REF,
  surfaces: SURFACES,
  totalPanels: 24,
  assumptions: A,
  ...over,
});
const find = (r: ReturnType<typeof runSafetyChecks>, code: string) => r.find((x) => x.code === code);

const c = consumptionFromBillPhp(BILL_PHP, A);

describe('doc 04 — consumption and energy balance (formula check, incl. the superseded west-wall designs)', () => {
  it('₱26,000 at ₱15.55 → 1,672 kWh/month, 56 kWh/day, night need 22.3 kWh', () => {
    within2pct(c.monthlyKwh, 1672);
    within2pct(c.dailyKwh, 56);
    within2pct(c.nightKwh, 22.3);
  });
  it('24 panels: 48.7 kWh/day, surplus 15.3; 28 panels: 57.6 kWh/day, surplus 24.1, 17.22 kWp', () => {
    const p24 = production(ARRAYS_24, SURFACES, PANEL, A);
    const p28 = production(ARRAYS_28, SURFACES, PANEL, A);
    within2pct(p24.dailyKwh, 48.7);
    within2pct(surplus(p24.dailyKwh, c.dayKwh), 15.3);
    expect(p28.kWp).toBeCloseTo(17.22, 2);
    within2pct(p28.dailyKwh, 57.6);
    within2pct(surplus(p28.dailyKwh, c.dayKwh), 24.1);
  });
  it('Rev D reference (24 panels, no west wall): 14.76 kWp, ≈ 53.1 kWh/day, surplus ≈ 19.7 kWh, ≈ 95% offset', () => {
    const p = production(ARRAYS_REF, SURFACES, PANEL, A);
    expect(p.kWp).toBeCloseTo(14.76, 2);
    within2pct(p.dailyKwh, 53.1);
    within2pct(surplus(p.dailyKwh, c.dayKwh), 19.7);
    within2pct((p.dailyKwh * 30) / c.monthlyKwh, 0.953);
  });
});

describe('Rev D — string plan on the Deye 12K AM3-P (TCL datasheet values)', () => {
  const m = summariseMppts(STRINGS_REVC, PANEL, A);
  const r = runSafetyChecks(base());
  const rC = runSafetyChecks(base({ strings: STRINGS_REVC, totalPanels: 28 }));

  it('8 × 615 W ≈ 401.5 V cold Voc passes the 500 V limit (MPPT 1 and 2)', () => {
    within2pct(m[0]!.vocColdV, 401.5);
    within2pct(m[1]!.vocColdV, 401.5);
    expect(find(r, 'VOC_COLD_MPPT1')?.status).toBe('pass');
    expect(find(r, 'VOC_COLD_MPPT2')?.status).toBe('pass');
  });
  it('MPPT 1: 2 strings ≈ 31.2 A Isc passes 54 A; MPPT 2 ≈ 15.6 A; MPPT 3 unused', () => {
    within2pct(m[0]!.iscTotalA, 31.2);
    within2pct(m[1]!.iscTotalA, 15.6);
    for (const k of [1, 2]) expect(find(r, `ISC_MPPT${k}`)?.status).toBe('pass');
    expect(find(r, 'ISC_MPPT3')).toBeUndefined();
  });
  it('8-panel strings ≈ 290.8 V hot Vmp pass the 150–425 V window', () => {
    within2pct(m[0]!.vmpHotV, 290.8);
    expect(find(r, 'VMP_HOT_MPPT1')?.status).toBe('pass');
    expect(find(r, 'VMP_HOT_MPPT2')?.status).toBe('pass');
  });
  it('Rev C 1 × 4 west wall ≈ 145.4 V hot is below the 150 V MPPT minimum: PV-02 Block (why it was dropped)', () => {
    within2pct(m[2]!.vmpHotV, 145.4);
    expect(find(rC, 'VMP_HOT_MPPT3')?.status).toBe('fail');
    expect(rC.filter((x) => x.status === 'fail').map((x) => x.code)).toEqual(['VMP_HOT_MPPT3']);
  });
  it('14.76 kWp passes the 19.2 kW max PV input (ratio 1.23)', () => {
    expect(find(r, 'PV_MAX_INPUT')?.status).toBe('pass');
    within2pct(14.76 / DEYE_AM3_12K.acKw, 1.23);
  });
  it('Roof 2 + carport in one series string passes (same azimuth and tilt confirmed)', () => {
    expect(find(r, 'ORIENTATION_MPPT2')?.status).toBe('pass');
    expect(find(r, 'STRINGS_COMPLETE')).toBeUndefined();
  });
  it('a plan with two orientations on one MPPT is blocked (old Rev B: Roof 2 ∥ west wall on MPPT 2)', () => {
    const old: StringDef[] = [
      STRINGS_REVC[0]!,
      STRINGS_REVC[1]!,
      { surfaceId: 'roof2', series: 4, mppt: 2, input: 1 },
      { surfaceId: 'westwall', series: 4, mppt: 2, input: 2 },
    ];
    const r2 = runSafetyChecks(base({ strings: old, totalPanels: 24 }));
    expect(find(r2, 'ORIENTATION_MPPT2')?.status).toBe('fail');
  });
  it('a series string across two orientations is blocked', () => {
    const bad: StringDef[] = [...STRINGS_REVC.slice(0, 2), { surfaceId: 'roof2', alsoSurfaceIds: ['westwall'], series: 8, mppt: 2, input: 1 }];
    const r3 = runSafetyChecks(base({ strings: bad, totalPanels: 20 }));
    expect(find(r3, 'ORIENTATION_MPPT2')?.status).toBe('fail');
  });
  it('no Block on the Rev D plan (compatibility stays Warn until the Deye record is on file)', () => {
    expect(r.filter((x) => x.status === 'fail').map((x) => x.code)).toEqual([]);
    expect(find(r, 'BATTERY_COMPAT')?.status).toBe('warn');
  });
});

describe('Rev D — inverter, battery and protection', () => {
  const r = runSafetyChecks(base());
  it('Deye 12K is accepted as single-phase 48 V LV (battery 40–60 V)', () => {
    expect(find(r, 'PHASE')?.status).toBe('pass');
    expect(find(r, 'BATTERY_CLASS')?.status).toBe('pass');
    expect(find(r, 'BATTERY_VOLTAGE')?.status).toBe('pass');
  });
  it('AC-01 picks an 80 A breaker (≥ 1.25 × 60 A = 75 A), not the old fixed 63 A', () => {
    const ac = find(r, 'AC01_AC_BREAKER')!;
    expect(ac.status).toBe('pass');
    expect(ac.value).toBe(80);
    expect(ac.limit).toBe(75);
    expect(find(r, 'AC02_AC_CONDUCTOR')?.status).toBe('pass');
  });
  it('BT-01 battery cable rated ≥ 1.25 × 220 A = 275 A', () => {
    const bt = find(r, 'BT01_BATTERY_CABLE')!;
    expect(bt.status).toBe('pass');
    expect(bt.limit).toBe(275);
  });
  it('BT-02 stays Warn until the battery short-circuit current is on file [TO SOURCE]', () => {
    expect(find(r, 'BT02_BATTERY_OCPD')?.status).toBe('warn');
  });
  it('PV-06: 1.56 × 15.6 A = 24.3 A gPV fuse fits under the 30 A module max series fuse', () => {
    expect(find(r, 'PV06_STRING_FUSE_MPPT1')?.status).toBe('pass');
  });
  it('GW12K-ET is flagged wrong for a single-phase home with a 48 V LV battery', () => {
    const g = runSafetyChecks(base({ inverter: catalog.GOODWE_GW12K_ET }));
    expect(find(g, 'PHASE')?.status).toBe('fail');
    expect(find(g, 'BATTERY_CLASS')?.status).toBe('fail');
  });
  it('Dyness 16 kWh passes the compatibility check only with a Deye compatibility record on file', () => {
    expect(find(r, 'BATTERY_COMPAT')?.status).not.toBe('pass');
    const withRecord = { ...DEYE_AM3_12K, compatibleBatteryIds: [DYNESS_16.id] };
    expect(find(runSafetyChecks(base({ inverter: withRecord })), 'BATTERY_COMPAT')?.status).toBe('pass');
  });
});

describe('2nd battery', () => {
  const run = (sur: number, price: number) =>
    secondBattery({ surplusKwh: sur, unitKwh: 16, unitPricePhp: price, nightNeedKwh: c.nightKwh, assumptions: A });
  const s24 = surplus(production(ARRAYS_24, SURFACES, PANEL, A).dailyKwh, c.dayKwh);
  const s28 = surplus(production(ARRAYS_28, SURFACES, PANEL, A).dailyKwh, c.dayKwh);
  const sRef = surplus(production(ARRAYS_REF, SURFACES, PANEL, A).dailyKwh, c.dayKwh);
  it('doc 04 formula check: not worth it at 24 panels with west wall; 28 panels shift ≈ 8.5 kWh/day ≈ ₱3,973/mo', () => {
    expect(run(s24, 119_190).verdict).toBe('not worth it');
    const r = run(s28, 119_190);
    within2pct(r.extraShiftedKwhPerDay, 8.5);
    within2pct(r.monthlySavingPhp, 3973);
    expect(r.verdict).toBe('worth it');
  });
  it('Rev D reference: shifts ≈ 4.3 kWh/day ≈ ₱2,011/mo; at ₱111,000 payback ≈ 4.6 yrs — not worth it', () => {
    const r = run(sRef, 111_000);
    within2pct(r.extraShiftedKwhPerDay, 4.31);
    within2pct(r.monthlySavingPhp, 2011);
    within2pct(r.paybackYears, 4.6);
    expect(r.verdict).toBe('not worth it');
  });
  it.todo('confirmed Dyness 16 kWh price on file → payback verdict [TO SOURCE: Dyness price]');
});

describe('Rev D purchasing list (engine quantities, Prime Tech 2026-11-28 + IAN Solar Dyness 2026-10-26)', () => {
  const dyness = offers.OFFERS_2026_12.find((o) => o.itemId === DYNESS_16.id)!;
  const bom = buildBom({
    panel: PANEL,
    inverter: DEYE_AM3_12K,
    battery: DYNESS_16,
    batteryCount: 2,
    totalPanels: 24,
    strings: STRINGS_REF,
    rows: ROWS_REF,
    prices: [...catalog.PRICES, dyness],
    assumptions: A,
  });
  const qty = (id: string) => bom.lines.find((l) => l.itemId === id)?.qty;

  it('quantities: 24 panels, 1 inverter, 2 batteries; mounting per doc 02 §8 for 6 rows', () => {
    expect(qty('tcl-615')).toBe(24);
    expect(qty('deye-sun-12k-sg01lp1-am3')).toBe(1);
    expect(qty('dyness-powerbrick-max')).toBe(2);
    expect([qty('goomax-rail-2400'), qty('goomax-splice'), qty('goomax-lfoot-tek75'), qty('goomax-mid-30'), qty('goomax-end-30'), qty('goomax-ground-lug'), qty('goomax-earth-clip')]).toEqual([34, 24, 64, 40, 26, 12, 40]);
    expect([qty('leader-dc6-red-100m'), qty('leader-dc6-black-100m'), qty('mc4-6mm-pair')]).toEqual([1, 1, 12]);
    expect(qty('ac-mcb-80')).toBe(3); // solar feed, bypass feed, load-out (Billy 2026-12-25, as on E-5)
  });
  it('priced lines total ₱425,610: panels ₱156,000, batteries ₱222,000, mounting ₱33,390, DC ₱14,220', () => {
    expect(bom.sectionTotals).toEqual({ panels: 156_000, battery: 222_000, mounting: 33_390, dc: 14_220 });
    expect(Object.values(bom.sectionTotals).reduce((a, b) => a + (b ?? 0), 0)).toBe(425_610);
  });
  it('the inverter and the protection, AC and earthing lines are unpriced (TODO, not guessed)', () => {
    expect(bom.unpricedLines.map((l) => l.itemId)).toContain('deye-sun-12k-sg01lp1-am3');
    // 14 protection/AC/earthing lines + the full balance of system (PV disconnect box, conduit, AC panel,
    // bypass, SPDs, backup panel, earthing hardware, battery and inverter accessories; Billy 2026-12-20)
    expect(bom.unpricedLines).toHaveLength(50);
  });
  it.todo('Deye SUN-12K-SG01LP1-EU-AM3-P price [TO SOURCE: supplier quote]');
  it.todo('protection, AC cable and earthing prices [TO SOURCE: supplier list]');
  it.todo('carport structure cost [TO SOURCE]');

  it('pricing build-up on the priced lines only: cost ≈ ₱697,907, selling ≈ ₱1,074,777; each unpriced ₱1 adds ≈ ₱1.72', () => {
    const q = (m: number) => turnkeyPricing({ materialsPhp: m, inverterPhp: 0, batteryPhp: 222_000, kWp: 14.76, batteryKwh: 32.16, terms: DEFAULT_PRICING });
    const p = q(425_610);
    expect(Math.abs(p.totalCostPhp - 697_907)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.sellingPricePhp - 1_074_777)).toBeLessThanOrEqual(1);
    [30_000, 461_189, 537_389, 46_200].forEach((x, k) => expect(Math.abs(p.milestones[k]!.amountPhp - x)).toBeLessThanOrEqual(1));
    expect(p.cashFlow.ok).toBe(true);
    expect(q(425_611).sellingPricePhp - p.sellingPricePhp).toBeCloseTo(1.72, 2);
  });
});
