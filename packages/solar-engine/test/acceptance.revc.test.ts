/**
 * Doc 07 acceptance test against doc 04 Rev C (2026-12-07): Deye SUN-12K-SG01LP1-EU-AM3-P,
 * 2 × Dyness 16 kWh, 28 × TCL 615 W, 3-MPPT string plan. Each number within ±2%.
 *
 * Panel values here are doc 04's ASSUMED values (Voc 55.4 V, Isc 14.3 A, Vmp 46 V, Imp 13.6 A,
 * Vmp −0.30 %/°C), which is what doc 04 Rev C computes with. The repo also holds a TCL datasheet
 * reading (catalog.TCL_615: Voc 49.2 V, Vmp 41.8 V, Isc 15.6 A, Billy 2026-11-29); the last block
 * runs the same plan on it, because the west-wall string result changes. Which one is current is
 * an open question for Billy.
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
  production,
  runSafetyChecks,
  secondBattery,
  summariseMppts,
  surplus,
  type CheckInput,
  type PanelSpec,
  type StringDef,
  type Surface,
} from '../src/index.js';
import { DEYE_AM3_12K } from '../src/catalog/deye-am3-12k-2026-12-07.js';
import { A, BILL_PHP } from './fixtures.js';

const within2pct = (actual: number, expected: number) =>
  expect(Math.abs(actual - expected) / Math.abs(expected)).toBeLessThanOrEqual(0.02);

/** Doc 04 Rev C assumed TCL 615 W values [TO SOURCE: TCL datasheet]. */
const PANEL_DOC04: PanelSpec = {
  id: 'tcl-615-doc04-assumed',
  brand: 'TCL',
  model: 'TCL 615 W (doc 04 assumed values)',
  watts: 615,
  vocV: 55.4,
  vmpV: 46,
  iscA: 14.3,
  impA: 13.6,
  tempCoeffVmpPct: -0.3,
  maxSeriesFuseA: 25, // doc 02 §5 (620 W class panel) — TODO(datasheet)
  lengthMm: 2384,
  widthMm: 1134,
  tier1: true,
  specsUnverified: true,
};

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

/** Doc 04 Rev C string plan: one orientation per MPPT. */
const STRINGS_REVC: StringDef[] = [
  { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
  { surfaceId: 'roof1', series: 8, mppt: 1, input: 2 },
  { surfaceId: 'roof2', alsoSurfaceIds: ['carport'], series: 8, mppt: 2, input: 1 },
  { surfaceId: 'westwall', series: 4, mppt: 3, input: 1 },
];

/** Dyness 16 kWh: repo candidate PowerBrick Max (16.08 kWh, 200 A). Exact model [TO SOURCE]. */
const DYNESS_16 = dynessPowerbrick.DYNESS_POWERBRICK_MAX;

const base = (over: Partial<CheckInput> = {}): CheckInput => ({
  supplyPhase: 'single',
  panel: PANEL_DOC04,
  inverter: DEYE_AM3_12K,
  battery: DYNESS_16,
  batteryCount: 2,
  strings: STRINGS_REVC,
  surfaces: SURFACES,
  totalPanels: 28,
  assumptions: A,
  ...over,
});
const find = (r: ReturnType<typeof runSafetyChecks>, code: string) => r.find((x) => x.code === code);

const c = consumptionFromBillPhp(BILL_PHP, A);

describe('Rev C — consumption and energy balance', () => {
  it('₱26,000 at ₱15.55 → 1,672 kWh/month, 56 kWh/day, night need 22.3 kWh', () => {
    within2pct(c.monthlyKwh, 1672);
    within2pct(c.dailyKwh, 56);
    within2pct(c.nightKwh, 22.3);
  });
  it('24 panels: 48.7 kWh/day, surplus 15.3; 28 panels: 57.6 kWh/day, surplus 24.1, 17.22 kWp', () => {
    const p24 = production(ARRAYS_24, SURFACES, PANEL_DOC04, A);
    const p28 = production(ARRAYS_28, SURFACES, PANEL_DOC04, A);
    within2pct(p24.dailyKwh, 48.7);
    within2pct(surplus(p24.dailyKwh, c.dayKwh), 15.3);
    expect(p28.kWp).toBeCloseTo(17.22, 2);
    within2pct(p28.dailyKwh, 57.6);
    within2pct(surplus(p28.dailyKwh, c.dayKwh), 24.1);
  });
});

describe('Rev C — string plan on the Deye 12K AM3-P', () => {
  const m = summariseMppts(STRINGS_REVC, PANEL_DOC04, A);
  const r = runSafetyChecks(base());

  it('8 × 615 W ≈ 452 V cold Voc passes the 500 V limit (MPPT 1 and 2)', () => {
    within2pct(m[0]!.vocColdV, 452);
    within2pct(m[1]!.vocColdV, 452);
    expect(find(r, 'VOC_COLD_MPPT1')?.status).toBe('pass');
    expect(find(r, 'VOC_COLD_MPPT2')?.status).toBe('pass');
  });
  it('MPPT 1: 2 strings ≈ 28.6 A Isc passes 54 A; MPPT 2 and 3 ≈ 14.3 A', () => {
    within2pct(m[0]!.iscTotalA, 28.6);
    within2pct(m[1]!.iscTotalA, 14.3);
    within2pct(m[2]!.iscTotalA, 14.3);
    for (const k of [1, 2, 3]) expect(find(r, `ISC_MPPT${k}`)?.status).toBe('pass');
  });
  it('8-string Vmp ≈ 318 V hot passes; 4-panel west wall ≈ 159 V hot is flagged PV-02 Warn', () => {
    within2pct(m[0]!.vmpHotV, 318);
    within2pct(m[2]!.vmpHotV, 159);
    expect(find(r, 'VMP_HOT_MPPT1')?.status).toBe('pass');
    expect(find(r, 'VMP_HOT_MPPT3')?.status).toBe('warn');
  });
  it('17.22 kWp passes the 19.2 kW max PV input (ratio 1.44)', () => {
    expect(find(r, 'PV_MAX_INPUT')?.status).toBe('pass');
    within2pct(17.22 / DEYE_AM3_12K.acKw, 1.44);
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
    const r3 = runSafetyChecks(base({ strings: bad, totalPanels: 24 }));
    expect(find(r3, 'ORIENTATION_MPPT2')?.status).toBe('fail');
  });
  it('no Block (fail) results on the Rev C plan (compatibility stays Warn until the Deye record is on file)', () => {
    expect(r.filter((x) => x.status === 'fail').map((x) => x.code)).toEqual([]);
    expect(find(r, 'BATTERY_COMPAT')?.status).toBe('warn');
  });
});

describe('Rev C — inverter, battery and protection', () => {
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
  it('PV-06: 1.56 × 14.3 A = 22.3 A gPV fuse fits under the 25 A module max', () => {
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

describe('Rev C — 2nd battery', () => {
  const run = (sur: number, price: number) =>
    secondBattery({ surplusKwh: sur, unitKwh: 16, unitPricePhp: price, nightNeedKwh: c.nightKwh, assumptions: A });
  const s24 = surplus(production(ARRAYS_24, SURFACES, PANEL_DOC04, A).dailyKwh, c.dayKwh);
  const s28 = surplus(production(ARRAYS_28, SURFACES, PANEL_DOC04, A).dailyKwh, c.dayKwh);
  it('not worth it at 24 panels', () => {
    expect(run(s24, 119_190).verdict).toBe('not worth it');
  });
  it('28 panels: shifts ≈ 8.5 kWh/day ≈ ₱3,973/mo; worth it only up to ≈ ₱119,190', () => {
    const r = run(s28, 119_190);
    within2pct(r.extraShiftedKwhPerDay, 8.5);
    within2pct(r.monthlySavingPhp, 3973);
    within2pct(r.monthlySavingPhp * 12, 47_676);
    expect(r.verdict).toBe('worth it');
    expect(run(s28, 130_000).verdict).not.toBe('worth it');
  });
  it.todo('Dyness 16 kWh price on file → payback verdict [TO SOURCE: Dyness price]');
});

describe('Rev C — purchase list', () => {
  it.todo('BOM for 28 panels = ₱677,940 line by line [TO SOURCE: Purchase_List_Recommended_Deye_Dyness_TCL.xlsx]');
  // Pricing build-up (₱677,940 → ₱1,000,035 → ₱1,540,053; milestones) is covered in pricing.test.ts.
});

describe('Rev C plan on the TCL datasheet values already in the repo (catalog.TCL_615)', () => {
  const r = runSafetyChecks(base({ panel: catalog.TCL_615 }));
  it('cold Voc ≈ 401 V and Isc pass', () => {
    expect(find(r, 'VOC_COLD_MPPT1')?.status).toBe('pass');
    expect(find(r, 'ISC_MPPT1')?.status).toBe('pass');
  });
  it('west-wall 4-panel string drops below the 150 V MPPT minimum when hot (PV-02 Block)', () => {
    const v = find(r, 'VMP_HOT_MPPT3')!;
    expect(Number(v.value)).toBeLessThan(150);
    expect(v.status).toBe('fail');
  });
});
