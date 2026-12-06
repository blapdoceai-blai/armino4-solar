import { describe, expect, it } from 'vitest';
import {
  catalog,
  consumptionFromBillPhp,
  consumptionFromBills,
  defaultOrientationFactor,
  maxSeries,
  minimumKwp,
  mountingQuantities,
  panelsForKwp,
  PEE_DISCLAIMER,
  proposeStrings,
  quoteTotals,
  runSafetyChecks,
  savings,
  sizeOptions,
  withAssumptions,
  type StringDef,
} from '../src/index.js';
import { A, PANEL, ROWS_28, STRINGS_24_DOC04, SURFACES } from './fixtures.js';

const { TCL_615, GOODWE_ES_UNIQ_12K, GOODWE_GW12K_ET, TIANNENG_16, AVOID_BRANDS } = catalog;
const c = consumptionFromBillPhp(26_000, A);

const checks = (strings: StringDef[], totalPanels: number, inverter = GOODWE_ES_UNIQ_12K) =>
  runSafetyChecks({
    supplyPhase: 'single',
    panel: TCL_615,
    inverter,
    battery: TIANNENG_16,
    batteryCount: 2,
    strings,
    surfaces: SURFACES,
    totalPanels,
    assumptions: A,
    avoidBrands: AVOID_BRANDS,
  });
const status = (r: ReturnType<typeof checks>, code: string) => r.find((x) => x.code === code)?.status;

describe('assumptions', () => {
  it('defaults: rate ₱16.82 (Nov 2026 bill), other values per doc 02 §1, all overridable', () => {
    expect(withAssumptions().ratePhpPerKwh).toBe(16.82);
    expect(withAssumptions().rateDate).toBe('2026-11');
    expect(A.ratePhpPerKwh).toBe(15.55);
    expect(A.peakSunHours * A.derating).toBeCloseTo(3.6);
    expect(withAssumptions({ nightShare: 0.5 }).nightShare).toBe(0.5);
  });
  it('wall orientation factors: W/E 0.5, N 0.3, roof 1', () => {
    expect(defaultOrientationFactor('wall', 'W')).toBe(0.5);
    expect(defaultOrientationFactor('wall', 'N')).toBe(0.3);
    expect(defaultOrientationFactor('roof', 'N')).toBe(1);
  });
});

describe('bills', () => {
  it('averages up to the 12 most recent bills, mixing kWh and ₱', () => {
    const bills = [
      { period: '2025-10', kwh: 9999 }, // 13th-oldest, ignored
      ...Array.from({ length: 11 }, (_, i) => ({ period: `m${i}`, kwh: 1600 })),
      { period: '2026-11', amountPhp: 15.55 * 2392 },
    ];
    expect(consumptionFromBills(bills, A).monthlyKwh).toBeCloseTo(1666, 6);
  });
  it('rejects an empty bill list', () => {
    expect(() => consumptionFromBills([], A)).toThrow();
  });
});

describe('PV sizing', () => {
  it('minimum kWp and panel count for 56 kWh/day', () => {
    expect(minimumKwp(c.dailyKwh, A)).toBeCloseTo(15.48, 1);
    expect(panelsForKwp(minimumKwp(c.dailyKwh, A), TCL_615)).toBe(26);
  });
});

describe('safety checks with the purchased equipment (TCL TCL-MI615-DT210RP-66NS 615 W + GoodWe ES Uniq 12 kW)', () => {
  it('doc 04 layout (2 strings paralleled per input) fails the 16 A per-input limit and mixes wall with roof', () => {
    const r = checks(STRINGS_24_DOC04, 24);
    expect(status(r, 'INPUT_CURRENT_MPPT1_IN1')).toBe('fail');
    expect(status(r, 'INPUT_CURRENT_MPPT2_IN1')).toBe('fail');
    expect(status(r, 'ORIENTATION_MPPT2')).toBe('fail');
  });
  it('Rev B layout (one string per input, carport instead of wall) passes the electrical checks', () => {
    const revB: StringDef[] = [
      { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
      { surfaceId: 'roof1', series: 8, mppt: 1, input: 2 },
      { surfaceId: 'roof2', series: 4, mppt: 2, input: 1 },
      { surfaceId: 'carport', series: 4, mppt: 2, input: 2 },
    ];
    const r = checks(revB, 24);
    const fails = r.filter((x) => x.status === 'fail').map((x) => x.code);
    expect(fails).toEqual(['BATTERY_COMPAT']); // only the open compatibility letter remains
    expect(status(r, 'ORIENTATION_MPPT2')).toBe('warn'); // carport direction not yet known
    expect(r.find((x) => x.code === 'VOC_COLD_MPPT1')?.value).toBeCloseTo(401.5, 1); // 8 × 49.2 × 1.02
  });
  it('confirmed compatibility clears the last red', () => {
    const inv = { ...GOODWE_ES_UNIQ_12K, compatibleBatteryIds: [TIANNENG_16.id] };
    const r = checks([{ surfaceId: 'roof1', series: 8, mppt: 1, input: 1 }], 8, inv);
    expect(r.filter((x) => x.status === 'fail')).toHaveLength(0);
  });
  it('uses the 560 V standby threshold, not 600 V, as the string limit', () => {
    expect(maxSeries(TCL_615, GOODWE_ES_UNIQ_12K, A)).toBe(11); // 11 × 50.18 = 552 V; 12 → 602 V
    const r = checks([{ surfaceId: 'roof1', series: 12, mppt: 1, input: 1 }], 12);
    expect(status(r, 'VOC_COLD_MPPT1')).toBe('fail');
  });
  it('never series all panels: 24 in one string fails', () => {
    const r = checks([{ surfaceId: 'roof1', series: 24, mppt: 1, input: 1 }], 24);
    expect(status(r, 'STRING_TOO_LONG')).toBe('fail');
  });
  it('flags unstrung panels, non-existent MPPTs and unequal parallel strings', () => {
    const r = checks(
      [
        { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
        { surfaceId: 'roof1', series: 7, mppt: 1, input: 2 },
        { surfaceId: 'roof2', series: 4, mppt: 3, input: 1 },
      ],
      24,
    );
    expect(status(r, 'STRINGS_COMPLETE')).toBe('fail');
    expect(status(r, 'PARALLEL_LENGTH_MPPT1')).toBe('fail');
    expect(status(r, 'MPPT_EXISTS')).toBe('fail');
  });
  it('GW12K-ET is wrong for single-phase + 48 V battery', () => {
    const r = checks([{ surfaceId: 'roof1', series: 8, mppt: 1, input: 1 }], 8, GOODWE_GW12K_ET);
    expect(status(r, 'PHASE')).toBe('fail');
    expect(status(r, 'BATTERY_CLASS')).toBe('fail');
  });
  it('flags avoid-list and non-Tier-1 panels', () => {
    const base = { supplyPhase: 'single' as const, inverter: GOODWE_ES_UNIQ_12K, strings: [], surfaces: SURFACES, totalPanels: 0, assumptions: A, avoidBrands: AVOID_BRANDS };
    expect(runSafetyChecks({ ...base, panel: { ...TCL_615, brand: 'Hosun' } }).find((x) => x.code === 'BRAND_PANEL')?.status).toBe('fail');
    expect(runSafetyChecks({ ...base, panel: { ...TCL_615, tier1: false } }).find((x) => x.code === 'BRAND_PANEL')?.status).toBe('warn');
  });
  it('PV above inverter max input fails', () => {
    const r = checks([], 40); // 24.6 kWp > 24 kWp
    expect(status(r, 'PV_MAX_INPUT')).toBe('fail');
  });
});

describe('string proposal', () => {
  it('reproduces the Rev B stringing for roof 1 + roof 2 + carport', () => {
    const { strings, unstrung } = proposeStrings(
      [
        { surfaceId: 'roof1', panels: 16 },
        { surfaceId: 'roof2', panels: 4 },
        { surfaceId: 'carport', panels: 4 },
      ],
      SURFACES,
      TCL_615,
      GOODWE_ES_UNIQ_12K,
      A,
    );
    expect(unstrung).toEqual([]);
    expect(strings.map((s) => `${s.surfaceId}:${s.series}@${s.mppt}.${s.input}`)).toEqual([
      'roof1:8@1.1',
      'roof1:8@1.2',
      'roof2:4@2.1',
      'carport:4@2.2',
    ]);
  });
  it('cannot place the west wall once both MPPTs are full (28-panel design is open in doc 04)', () => {
    const { unstrung } = proposeStrings(
      [
        { surfaceId: 'roof1', panels: 16 },
        { surfaceId: 'roof2', panels: 4 },
        { surfaceId: 'carport', panels: 4 },
        { surfaceId: 'westwall', panels: 4 },
      ],
      SURFACES,
      TCL_615,
      GOODWE_ES_UNIQ_12K,
      A,
    );
    expect(unstrung).toEqual([{ surfaceId: 'westwall', panels: 4 }]);
  });
});

describe('Good / Better / Best on the reference site', () => {
  const opts = sizeOptions({
    consumption: c,
    surfaces: SURFACES,
    panel: TCL_615,
    inverters: [GOODWE_GW12K_ET, GOODWE_ES_UNIQ_12K],
    battery: TIANNENG_16,
    supplyPhase: 'single',
    assumptions: A,
    avoidBrands: AVOID_BRANDS,
  });
  it('returns four options (Near-zero bill 4th), picks the single-phase LV inverter, never the ET', () => {
    expect(opts.map((o) => o.label)).toEqual(['Good', 'Better', 'Best', 'Near-zero']);
    for (const o of opts) expect(o.inverter.id).toBe(GOODWE_ES_UNIQ_12K.id);
  });
  it('Good lands on the Rev B design: 24 panels, ≈ 53.1 kWh/day, ≈ 95% offset', () => {
    const g = opts[0]!;
    expect(g.production.panels).toBe(24);
    expect(g.production.dailyKwh).toBeCloseTo(53.1, 1);
    expect(g.offset).toBeCloseTo(0.953, 2);
    expect(g.unstrung).toEqual([]);
  });
  it('the site limits Better/Best (2 MPPTs full) and Best adds a 2nd battery', () => {
    expect(opts[1]!.limitedBySite).toBe(true);
    expect(opts[2]!.batteryCount).toBe(2);
    expect(opts[2]!.batteryFillsOnAverageDay).toBe(false);
  });
  it('every option carries its assumptions', () => {
    for (const o of opts) expect(o.assumptions.ratePhpPerKwh).toBe(15.55);
  });
});

describe('mounting (doc 02 §8) for the 28-panel layout, TCL 2,413 mm panel', () => {
  const m = mountingQuantities(ROWS_28, PANEL);
  it('a landscape TCL panel (2,413 mm) is longer than one 2.4 m rail', () => {
    expect(m.rowLengthsMm).toEqual([8058, 8058, 4846, 3442, 2413, 4596, 4596]);
  });
  it('base quantities from the rules', () => {
    expect(m.base).toMatchObject({ rails: 38, splices: 24, lFeet: 66, midClamps: 42, endClamps: 28, groundingLugs: 14, earthingClips: 42 });
  });
  it('with 10% spares on small parts', () => {
    // Prime Tech purchase list (doc 04): 34 rails, 22 splices, 66 L-feet, 46 mid, 32 end, 14 lugs, 46 clips
    expect(m).toMatchObject({ rails: 38, splices: 26, lFeet: 73, midClamps: 46, endClamps: 31, groundingLugs: 14, earthingClips: 46, tekScrews: 146 });
  });
});

describe('savings and quote', () => {
  it('zero-export savings for the Rev B design with one 16 kWh battery', () => {
    const s = savings({ productionKwhPerDay: 53.136, dayLoadKwh: c.dayKwh, nightLoadKwh: c.nightKwh, batteryKwh: 16, installedCostPhp: 400_000, assumptions: A });
    expect(s.directKwhPerDay).toBeCloseTo(c.dayKwh, 6);
    expect(s.shiftedKwhPerDay).toBeCloseTo(14.4, 6);
    expect(s.monthlySavingPhp).toBeCloseTo((c.dayKwh + 14.4) * 15.55 * 30, 2);
    expect(s.paybackYears).toBeCloseTo(400_000 / (s.monthlySavingPhp * 12), 9);
  });
  it('quote totals: markup, labor, permits, contingency, validity', () => {
    const q = quoteTotals({ equipmentPhp: 550_340, markupPct: 0.2, laborPhp: 60_000, permitsPhp: 15_000, contingencyPct: 0.05, issuedOn: '2026-11-29', validityDays: 15 });
    expect(q.markupPhp).toBe(110_068);
    expect(q.subtotalPhp).toBe(735_408);
    expect(q.totalPhp).toBe(772_178.4);
    expect(q.validUntil).toBe('2026-12-14');
  });
  it('carries the PEE disclaimer text from the project rules', () => {
    expect(PEE_DISCLAIMER).toBe('Prepared for review — must be signed and sealed by a licensed PEE before permit submission.');
  });
});

describe('inverters of the same size', async () => {
  const { sofar, goodwe6k } = await import('../src/index.js');
  const { TCL_615, TIANNENG_16 } = catalog;
  const SOFAR_6K = sofar.SOFAR_INVERTERS.find((x) => x.acKw === 6)!;
  const GW_6K = goodwe6k.GOODWE_ES_UNIQ_6K;
  const run = (prices?: Record<string, number>) =>
    sizeOptions({
      consumption: consumptionFromBillPhp(9000, A),
      surfaces: SURFACES,
      panel: TCL_615,
      inverters: [GW_6K, SOFAR_6K],
      battery: TIANNENG_16,
      supplyPhase: 'single',
      assumptions: A,
      inverterPrices: prices,
    })[0]!.inverter.id;
  it('the cheaper one wins, whatever the list order', () => {
    expect(run({ [GW_6K.id]: 50800, [SOFAR_6K.id]: 44800 })).toBe(SOFAR_6K.id);
    expect(run({ [GW_6K.id]: 40000, [SOFAR_6K.id]: 44800 })).toBe(GW_6K.id);
  });
  it('an unpriced one comes after a priced one', () => {
    expect(run({ [SOFAR_6K.id]: 44800 })).toBe(SOFAR_6K.id);
  });
  it('a bigger priced inverter beats a smaller unpriced one', async () => {
    const { deye } = await import('../src/index.js');
    const id = sizeOptions({
      consumption: consumptionFromBillPhp(9000, A), surfaces: SURFACES, panel: TCL_615, inverters: [deye.DEYE_6K, deye.DEYE_8K, sofar.SOFAR_INVERTERS.find((x) => x.acKw === 10)!],
      battery: TIANNENG_16, supplyPhase: 'single', assumptions: A, inverterPrices: { 'sofar-hyd-10k-ls1': 67200 },
    })[0]!.inverter.id;
    expect(id).toBe('sofar-hyd-10k-ls1');
  });
});

describe('essential-loads backup checks', async () => {
  const { backupChecks, goodwe6k, dyness } = await import('../src/index.js');
  const inv = goodwe6k.GOODWE_ES_UNIQ_6K;
  const st = (load: number, n = 1) => backupChecks(inv, { ...A, backupLoadKw: load, backupLoads: [] }, dyness.DYNESS_DL5, n).map((r) => `${r.code}:${r.status}`);
  it('passes, warns over 80% and fails over the inverter rating', () => {
    expect(st(3)).toEqual(['BACKUP_INVERTER:pass', 'BACKUP_BATTERY:pass']);
    expect(st(5)).toContain('BACKUP_INVERTER:warn');
    expect(st(6.5)).toContain('BACKUP_INVERTER:fail');
  });
  it('fails when the batteries cannot discharge the load (1 × 51.2 V × 100 A = 5.1 kW)', () => {
    expect(st(5.5)).toContain('BACKUP_BATTERY:fail');
    expect(st(5.5, 2)).toContain('BACKUP_BATTERY:pass');
  });
  it('a design saved before the field uses 3 kW', () => {
    const { backupLoadKw: _, backupLoads: _l, ...old } = A;
    expect(backupChecks(inv, old as typeof A)[0]!.value).toBe(3);
  });
});

describe('MPPT current spreading (2026-11-30)', () => {
  it('spreads strings over free MPPTs instead of clipping on one (Deye 12K, 26 A per MPPT)', async () => {
    const { deye12 } = await import('../src/index.js');
    const { strings, unstrung } = proposeStrings([{ surfaceId: SURFACES[0]!.id, panels: 16 }], SURFACES, PANEL, deye12.DEYE_12K, A);
    expect(unstrung).toEqual([]);
    expect(strings.map((s) => [s.mppt, s.series])).toEqual([[1, 8], [2, 8]]);
  });
  it('puts 3 strings on 3 MPPTs (1+1+1), and 4 strings as 2+1+1 (Billy, 2026-11-30)', async () => {
    const { deye12 } = await import('../src/index.js');
    const three = proposeStrings([{ surfaceId: SURFACES[0]!.id, panels: 24 }], SURFACES, PANEL, deye12.DEYE_12K, A).strings;
    expect(three.map((s) => [s.mppt, s.series])).toEqual([[1, 8], [2, 8], [3, 8]]);
    const four = proposeStrings([{ surfaceId: SURFACES[0]!.id, panels: 20 }], SURFACES, PANEL, deye12.DEYE_12K, A).strings;
    const perMppt = [1, 2, 3].map((m) => four.filter((s) => s.mppt === m).length);
    expect(perMppt.sort()).toEqual([1, 1, 2]);
  });
});
