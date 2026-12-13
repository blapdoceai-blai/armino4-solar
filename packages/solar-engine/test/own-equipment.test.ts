import { describe, expect, it } from 'vitest';
import * as E from '../src/index.js';

// The catalog the web app uses (apps/web/src/state.ts), as in tiers.test.ts.
const OFFERS = [...E.catalog.PRICES, ...E.offers.OFFERS];
const PANELS = [E.catalog.TCL_615, ...E.datasheets.DATASHEET_PANELS, ...E.dah.DAH_PANELS, ...E.jinko590.JINKO_590_PANELS, ...E.datasheets202612.DATASHEET_PANELS_2026_12];
const INVERTERS = [
  ...E.goodwe6k.GOODWE_6K_INVERTERS,
  ...E.datasheets.DATASHEET_INVERTERS,
  E.catalog.GOODWE_ES_UNIQ_12K,
  ...E.sofar.SOFAR_INVERTERS,
  ...E.deye.DEYE_INVERTERS,
  ...E.deye12.DEYE_SG01LP1_INVERTERS,
  ...E.deye202612.DEYE_2026_12_INVERTERS,
  E.catalog.GOODWE_GW12K_ET,
];
const BATTERIES = [E.catalog.TIANNENG_16, E.catalog.TIANNENG_5, ...E.dyness.DYNESS_BATTERIES, ...E.dynessPowerbrick.DYNESS_POWERBRICKS, ...E.sofar.SOFAR_BATTERIES];
const surface = (id: string, maxPanels: number, panelsPerRow: number) => ({ id, name: id, type: 'roof' as const, direction: 'unknown' as const, orientationFactor: 1, maxPanels, panelsPerRow });

/** The reference residence (doc 04 Rev B site, 1,566 kWh) designed the way the web app does it. */
function job(monthlyKwh = 1566, surfaces = [surface('roof1', 16, 7), surface('roof2', 4, 4), surface('carport', 4, 4)]): E.ProjectInput {
  const input = {
    monthlyKwh,
    supplyPhase: 'single' as const,
    assumptions: { ...E.DEFAULT_ASSUMPTIONS },
    surfaces,
    inverters: INVERTERS,
    prices: OFFERS,
    avoidBrands: E.catalog.AVOID_BRANDS,
  };
  const t = E.tierEquipment(input, { panels: PANELS, batteries: BATTERIES }, {}, E.phWarrantyOf);
  return { ...input, panel: t.Best.panel, battery: t.Best.battery, perOption: E.perOptionOf(t) };
}
const check = (own: Parameters<typeof E.checkOwnEquipment>[0]['own'], label: E.OptionLabel = 'Better', j = job()) =>
  E.checkOwnEquipment({ job: j, label, own, batteries: BATTERIES });
const failTexts = (r: E.OwnEquipmentResult) => r.findings.filter((f) => f.level === 'fail').map((f) => f.text);

describe("check the client's own equipment (Billy 2026-12-13)", () => {
  it("the app's own equipment gives the app's design back, with no red", () => {
    const j = job();
    const app = E.computeProject({ ...j, labels: ['Better'] }).options[0]!.option;
    const r = check({ panel: app.panel, inverter: app.inverter, battery: app.battery }, 'Better', j);
    expect(r.option.production.panels).toBe(app.production.panels);
    expect(r.option.inverter.id).toBe(app.inverter.id);
    expect(r.verdict).not.toBe('no');
    expect(failTexts(r)).toEqual([]);
    expect(r.wiring).toBe(E.ownWiringText(app.strings));
  });

  it('Dyness PowerBrick on the Deye 12K SG01LP1: works on the numbers, but compatibility is yellow, never green', () => {
    const r = check({ inverter: E.deye12.DEYE_12K, battery: E.dynessPowerbrick.DYNESS_POWERBRICK_PLUS });
    expect(failTexts(r)).toEqual([]);
    expect(r.verdict).toBe('confirm');
    const compat = r.findings.find((f) => /compatib/i.test(f.text));
    expect(compat?.level).toBe('warn');
    expect(compat?.fix).toMatch(/confirm in writing/);
  });

  it('a Deye on short surfaces: smaller system, and says the 4-panel surfaces are below its MPPT minimum', () => {
    const r = check({ inverter: E.deye.DEYE_6K }, 'Best');
    expect(r.verdict).not.toBe('works');
    const f = r.findings.find((x) => /Smaller system/.test(x.text))!;
    expect(f.level).toBe('warn');
    expect(f.text).toMatch(/roof2, carport have too few panels for a string/);
    expect(r.option.production.panels).toBeLessThan(r.appOption.production.panels);
  });

  it('an inverter with too few string inputs: smaller system, with a bigger one of the same brand for the full design', () => {
    const site = job(1566, [surface('roof1', 16, 8), surface('roof2', 12, 6)]);
    const r = check({ inverter: E.deye.DEYE_6K }, 'Best', site);
    const f = r.findings.find((x) => /Smaller system/.test(x.text))!;
    expect(f.text).toContain('2 string inputs');
    expect(f.use?.kind).toBe('inverter');
    const fix = INVERTERS.find((x) => x.id === f.use!.id)!;
    expect(fix.brand).toBe('Deye');
    const full = check({ inverter: fix }, 'Best', site);
    expect(full.option.production.kWp).toBeGreaterThanOrEqual(r.appOption.production.kWp * 0.95);
  });

  it('an inverter whose PV limit is under the array: red, with the most panels it takes and a bigger inverter to use', () => {
    const small: E.InverterSpec = { ...E.deye.DEYE_8K, id: 'small-pv', model: 'Deye SUN-8K (small PV)', maxPvKwp: 8 };
    const r = check({ inverter: small }, 'Best');
    expect(r.verdict).toBe('no');
    const f = r.findings.find((x) => /Too many panels/.test(x.text))!;
    expect(f.level).toBe('fail');
    expect(f.fix).toContain(`${Math.floor(8000 / r.option.panel.watts)} panels`);
    expect(f.use?.kind).toBe('inverter');
    const fixed = check({ inverter: INVERTERS.find((x) => x.id === f.use!.id)! }, 'Best');
    expect(failTexts(fixed).filter((t) => /Too many panels/.test(t))).toEqual([]);
  });

  it('a 24 V battery inverter with a 48 V battery: red, use a battery it takes or another inverter', () => {
    const inv24: E.InverterSpec = { ...E.deye.DEYE_6K, id: 'deye-sun-3k-sg04lp1-24', model: 'Deye SUN-3K-SG04LP1-24-EU-SM1', batteryVoltageRangeV: [20, 30] };
    const r = check({ inverter: inv24, battery: E.dynessPowerbrick.DYNESS_POWERBRICK_PLUS });
    expect(r.verdict).toBe('no');
    expect(failTexts(r).some((t) => /24 V battery/.test(t))).toBe(true);
    // No green compatibility line when the voltage itself is wrong.
    expect(r.findings.some((f) => f.level === 'ok' && /compatibility list/.test(f.text))).toBe(false);
  });

  it('a three-phase inverter on a single-phase house: red', () => {
    const three = INVERTERS.find((x) => x.phase === 'three' && x.batteryClass === 'HV') ?? { ...E.catalog.GOODWE_GW12K_ET, phase: 'three' as const };
    const r = check({ inverter: three });
    expect(r.verdict).toBe('no');
    expect(failTexts(r).some((t) => /phase/.test(t))).toBe(true);
  });

  it('a typed 650 W panel: yellow until its datasheet is checked, with the string range on the inverter', () => {
    const p650: E.PanelSpec = {
      id: 'typed-650',
      brand: 'Sunbright',
      model: 'SB-650 (typed specs)',
      watts: 650,
      vocV: 49.5,
      vmpV: 41.2,
      iscA: 16.6,
      impA: 15.8,
      lengthMm: 2384,
      widthMm: 1303,
      tier1: false,
      specsUnverified: true,
    };
    const r = check({ panel: p650, inverter: E.deye12.DEYE_12K });
    expect(r.verdict).not.toBe('works');
    expect(r.findings.some((f) => f.level === 'warn' && /not checked/i.test(f.text))).toBe(true);
    expect(r.findings.some((f) => f.level === 'warn' && /Tier 1/.test(f.text))).toBe(true);
    const lim = E.designDcLimitV(E.deye12.DEYE_12K);
    expect(r.stringRange.max).toBe(Math.floor(lim / (49.5 * E.DEFAULT_ASSUMPTIONS.coldVocFactor)));
    for (const s of r.option.strings) expect(s.series).toBeLessThanOrEqual(r.stringRange.max);
  });

  it('only a battery typed: the app picks the inverter for it', () => {
    const r = check({ battery: E.dynessPowerbrick.DYNESS_POWERBRICK_PLUS });
    expect(r.option.battery.id).toBe('dyness-powerbrick-plus');
    expect(r.option.checks.find((c) => c.code === 'BATTERY_CLASS')?.status).toBe('pass');
  });
});

