import { describe, expect, it } from 'vitest';
import * as E from '../src/index.js';

// The catalog the web app uses (apps/web/src/state.ts).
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

function job(monthlyKwh: number, surfaces = [surface('roof1', 16, 7), surface('roof2', 4, 4), surface('carport', 4, 4)]) {
  return {
    monthlyKwh,
    supplyPhase: 'single' as const,
    assumptions: { ...E.DEFAULT_ASSUMPTIONS },
    surfaces,
    inverters: INVERTERS,
    prices: OFFERS,
    avoidBrands: E.catalog.AVOID_BRANDS,
  };
}
const catalog = { panels: PANELS, batteries: BATTERIES };
const priced = E.pickPrices(OFFERS);
const price = (id: string) => priced.find((x) => x.itemId === id)?.unitPricePhp ?? null;

function designed(input: ReturnType<typeof job>, choices: E.TierChoices = {}) {
  const t = E.tierEquipment(input, catalog, choices, E.phWarrantyOf);
  const r = E.computeProject({ ...input, panel: t.Best.panel, battery: t.Best.battery, perOption: E.perOptionOf(t) });
  return { t, r };
}

describe('Good / Better / Best equipment tiers (Billy 2026-12-02)', () => {
  for (const kwh of [600, 1000, 1566]) {
    it(`${kwh} kWh: every option passes every safety check and uses its tier's equipment`, () => {
      const input = job(kwh);
      const { t, r } = designed(input);
      for (const o of r.options) expect(o.option.checks.filter((c) => c.status === 'fail').map((c) => c.code)).toEqual([]);
      const [good, better, best] = r.options.map((o) => o.option);

      // Best = the #1 recommendation, the same models the app recommended before the tiers.
      const inv = E.withCompatibility(INVERTERS, []);
      const topBattery = E.recommendBattery(BATTERIES, inv, 'single', priced)!;
      const topPanel = E.recommendPanelForJob({ ...input, battery: topBattery }, PANELS, E.phWarrantyOf)!.panel;
      expect(best!.panel.id).toBe(topPanel.id);
      expect(best!.battery.id).toBe(topBattery.id);
      expect(t.Best.headline).toBe('Top pick');

      // Better = the 2nd pick: another brand than Best for panel and battery.
      expect(t.Better.headline).toBe('2nd pick');
      expect(better!.panel.brand).not.toBe(best!.panel.brand);
      expect(better!.battery.brand).not.toBe(best!.battery.brand);

      // Good = the cheapest compatible: no priced, compatible battery costs less; no eligible panel is cheaper per watt.
      expect(t.Good.headline).toBe('Cheapest compatible');
      const okBatteries = BATTERIES.filter((b) => E.batteryFit(b, inv, 'single') !== 'fail' && price(b.id) != null);
      expect(price(good!.battery.id)).toBe(Math.min(...okBatteries.map((b) => price(b.id)!)));
      const rec = E.recommendPanelForJob({ ...input, battery: topBattery }, PANELS, E.phWarrantyOf)!;
      const okPanels = rec.ranked.filter((x) => !x.largeFormat && x.eligibility < 2 && x.unitPricePhp != null && x.panels > 0 && !x.shortOfMinQty);
      const goodPanel = rec.ranked.find((x) => x.panel.id === good!.panel.id)!;
      expect(goodPanel.phpPerW).toBe(Math.min(...okPanels.map((x) => x.phpPerW!)));
      expect(price(good!.inverter.id)).not.toBeNull();
      expect(t.Good.notes).toEqual([]);
    });
  }

  it('the purchasing list and the saved bundle carry each option its own panel and battery', () => {
    const { r } = designed(job(1566));
    for (const o of r.options) {
      expect(o.bom.lines.some((l) => l.itemId === o.option.panel.id && l.qty === o.option.production.panels)).toBe(true);
      expect(o.bom.lines.some((l) => l.itemId === o.option.battery.id && l.qty === o.option.batteryCount)).toBe(true);
    }
    const bundle = E.toDesignBundle(r, { clientId: 'c', siteId: 's', panel: r.options[2]!.option.panel, batteryId: r.options[2]!.option.battery.id, knownItemIds: () => true });
    bundle.designs.forEach((d, k) => {
      expect(d.arrays.every((a) => a.panel_key === r.options[k]!.option.panel.id)).toBe(true);
      expect(d.battery_key).toBe(r.options[k]!.option.battery.id);
    });
  });

  it('a model the installer picks for every option wins over the tiers', () => {
    const tcl = PANELS.find((x) => x.id === 'tcl-615')!;
    const { t, r } = designed(job(1566), { panel: tcl });
    expect(r.options.map((o) => o.option.panel.id)).toEqual(['tcl-615', 'tcl-615', 'tcl-615', 'tcl-615']);
    expect(t.Good.notes).toContain('panel is your pick');
    // The batteries still follow the tiers.
    expect(new Set(r.options.map((o) => o.option.battery.id)).size).toBeGreaterThan(1);
  });

  it('a pick for one option changes only that option', () => {
    const base = designed(job(1566));
    const other = BATTERIES.find((b) => b.id !== base.t.Good.battery.id && price(b.id) != null && E.batteryFit(b, INVERTERS, 'single') !== 'fail')!;
    const { t } = designed(job(1566), { perOption: { Good: { battery: other } } });
    expect(t.Good.battery.id).toBe(other.id);
    expect(t.Good.notes).toContain('battery is your pick');
    expect(t.Better.battery.id).toBe(base.t.Better.battery.id);
    expect(t.Best.battery.id).toBe(base.t.Best.battery.id);
  });

  it('without per-option equipment every option shares one panel and battery, as before', () => {
    const input = job(1566);
    const r = E.computeProject({ ...input, panel: E.catalog.TCL_615, battery: E.catalog.TIANNENG_16 });
    expect(r.options.map((o) => o.option.panel.id)).toEqual(['tcl-615', 'tcl-615', 'tcl-615', 'tcl-615']);
    expect(r.options.map((o) => o.option.battery.id)).toEqual(['tianneng-16kwh', 'tianneng-16kwh', 'tianneng-16kwh', 'tianneng-16kwh']);
  });
});
