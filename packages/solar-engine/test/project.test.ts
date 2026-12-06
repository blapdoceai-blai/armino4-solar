import { describe, expect, it } from 'vitest';
import { sofar, batteryAlternatives, billRecommendation, catalog, computeProject, dyness, recommendBattery, recommendPanel, toDesignBundle, suitableInverters, withCompatibility } from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';


describe('computeProject', () => {
  it('gives Good / Better / Best for the Rev B site, with Better = 24 panels', () => {
    const r = computeProject(REV_B_INPUT);
    expect(r.options.map((o) => o.option.label)).toEqual(['Good', 'Better', 'Best', 'Near-zero']);
    expect(r.options[1]!.option.production.panels).toBe(24);
    expect(r.options.every((o) => o.option.checks.some((c) => c.code === 'BATTERY_COMPAT' && c.status === 'fail'))).toBe(true);
  });

  it('a written compatibility confirmation clears BATTERY_COMPAT', () => {
    const r = computeProject({ ...REV_B_INPUT, compatibility: [{ inverterId: 'goodwe-gw12k-es-c10', batteryId: 'tianneng-16kwh' }] });
    for (const o of r.options) expect(o.option.checks.find((c) => c.code === 'BATTERY_COMPAT')?.status).toBe('pass');
    expect(withCompatibility(REV_B_INPUT.inverters)[0]!.compatibleBatteryIds).toEqual([]);
  });

  it('Dyness batteries: a yellow compatibility check with GoodWe, red with others', () => {
    const r = computeProject({ ...REV_B_INPUT, battery: dyness.DYNESS_POWERBOX_G3 });
    for (const o of r.options) {
      const c = o.option.checks.find((x) => x.code === 'BATTERY_COMPAT');
      expect(c?.status).toBe('warn');
      expect(o.option.checks.some((x) => x.status === 'fail')).toBe(false);
    }
    const other = { ...REV_B_INPUT.inverters[0]!, brand: 'Other' };
    const r2 = computeProject({ ...REV_B_INPUT, inverters: [other], battery: dyness.DYNESS_DL5 });
    expect(r2.options[0]!.option.checks.find((x) => x.code === 'BATTERY_COMPAT')?.status).toBe('fail');
  });

  it('recommends the compatible battery first, then priced, then cheapest per unit', () => {
    const P = catalog.PRICES;
    expect(recommendPanel([catalog.TCL_615], P)?.id).toBe('tcl-615');
    const all = [catalog.TIANNENG_5, catalog.TIANNENG_16, ...dyness.DYNESS_BATTERIES];
    const inv = [catalog.GOODWE_ES_UNIQ_12K, catalog.GOODWE_GW12K_ET];
    // Yellow Dyness beats red Tianneng even without a price (it then needs one before the quote).
    expect(recommendBattery(all, inv, 'single', P)?.brand).toBe('Dyness');
    // Among compatible ones, a priced model wins, even when it costs more than Tianneng.
    const priced = [...P, { itemId: 'dyness-powerbox-g3', description: 'x', unitPricePhp: 190000, supplier: 's', priceDate: '2026-11-30' }];
    expect(recommendBattery(all, inv, 'single', priced)?.id).toBe('dyness-powerbox-g3');
    // A written confirmation makes Tianneng green, and green beats yellow.
    const confirmed = withCompatibility(inv, [{ inverterId: catalog.GOODWE_ES_UNIQ_12K.id, batteryId: 'tianneng-16kwh' }]);
    expect(recommendBattery(all, confirmed, 'single', priced)?.id).toBe('tianneng-16kwh');
    // The red remark lists the better-fitting batteries, priced first.
    const alt = batteryAlternatives(catalog.TIANNENG_16, all, inv, 'single', priced);
    expect(alt[0]!.battery.id).toBe('dyness-powerbox-g3');
    expect(alt.every((x) => x.fit === 'warn' && x.battery.brand === 'Dyness')).toBe(true);
    expect(batteryAlternatives(catalog.TIANNENG_16, all, confirmed, 'single', priced)).toEqual([]);
  });

  it('recommends panels from the bill first, then the surfaces limit it', () => {
    const rec = billRecommendation(REV_B_INPUT);
    expect(rec.map((r) => r.label)).toEqual(['Good', 'Better', 'Best', 'Near-zero']);
    for (const r of rec) expect(r.panels).toBeGreaterThan(4);
    expect(rec[0]!.panels).toBeLessThanOrEqual(rec[1]!.panels);
    // One NW wall with room for 4: the design is limited to what fits.
    const wall = { id: 'w', name: 'Wall', type: 'wall' as const, direction: 'NW' as const, orientationFactor: 0.3, maxPanels: 4, panelsPerRow: 4 };
    const r = computeProject({ ...REV_B_INPUT, surfaces: [wall] });
    expect(r.options[1]!.option.production.panels).toBe(4);
    expect(r.options[1]!.option.limitedBySite).toBe(true);
    // No surfaces yet: a preliminary design on the ideal roof matches the bill recommendation.
    const pre = computeProject({ ...REV_B_INPUT, surfaces: [], planWithoutSurfaces: true });
    expect(pre.preliminary).toBe(true);
    expect(pre.options.map((o) => o.option.production.panels)).toEqual(rec.map((x) => x.panels));
    expect(computeProject({ ...REV_B_INPUT, surfaces: [] }).preliminary).toBeUndefined();
  });

  it('one large surface spreads over both MPPTs', () => {
    const wall = { id: 'w', name: 'Wall', type: 'wall' as const, direction: 'NW' as const, orientationFactor: 0.3, maxPanels: 28, panelsPerRow: 7 };
    const r = computeProject({ ...REV_B_INPUT, surfaces: [wall] });
    const best = r.options[2]!.option;
    expect(best.production.panels).toBe(28);
    expect(new Set(best.strings.map((x) => x.mppt))).toEqual(new Set([1, 2]));
    expect(best.unstrung).toEqual([]);
    expect(best.checks.filter((c) => c.status === 'fail').map((c) => c.code)).toEqual(['BATTERY_COMPAT']);
  });

  it('applies installer BOM edits and extra lines', () => {
    const base = computeProject(REV_B_INPUT).options[0]!.bom.totalPhp;
    const r = computeProject({
      ...REV_B_INPUT,
      bomEdits: { 'Good:tcl-615': { unitPricePhp: 7000 } },
      bomExtra: { Good: [{ itemId: 'extra-1', description: 'Conduit', section: 'other', qty: 2, unitPricePhp: 500, supplier: null, source: 'manual' }] },
    });
    expect(r.options[0]!.bom.totalPhp).toBeCloseTo(base + 19 * 500 + 1000, 2);
  });
});

describe('toDesignBundle', () => {
  const priced = new Set(catalog.PRICES.map((p) => p.itemId));
  const bundle = toDesignBundle(computeProject(REV_B_INPUT), {
    clientId: 'c0000000-0000-0000-0000-00000000000a',
    siteId: '5e000000-0000-0000-0000-000000000001',
    panel: catalog.TCL_615,
    batteryId: catalog.TIANNENG_16.id,
    knownItemIds: (id) => priced.has(id),
  });

  it('maps strings with cold Voc and keeps unpriced lines without a catalog key', () => {
    const better = bundle.designs[1]!;
    expect(better.strings.map((s) => s.series_count)).toEqual([8, 8, 4, 4]);
    expect(better.strings[0]!.voc).toBeCloseTo(401.5, 1);
    expect(better.bom_lines.find((l) => l.description.startsWith('gPV string fuse'))?.item_key).toBeNull();
    expect(better.bom_lines.find((l) => l.item_key === 'tcl-615')?.qty).toBe(24);
  });

  it('matches the SQL test fixture (supabase/tests/fixtures/rev_b_bundle.json)', async () => {
    await expect(JSON.stringify(bundle, null, 2) + '\n').toMatchFileSnapshot('../../../supabase/tests/fixtures/rev_b_bundle.json');
  });
});

describe('fixed inverter choice', () => {
  it('auto picks from the inverters that suit the supply and battery; a fixed choice is used for every option', () => {
    const auto = computeProject(REV_B_INPUT);
    expect(auto.options.every((o) => o.option.inverter.id === 'goodwe-gw12k-es-c10')).toBe(true);
    expect(suitableInverters(REV_B_INPUT.inverters, 'single', REV_B_INPUT.battery).map((x) => x.id)).toEqual(['goodwe-gw12k-es-c10']);

    const fixed = computeProject({ ...REV_B_INPUT, inverterId: 'goodwe-gw12k-et' });
    for (const o of fixed.options) {
      expect(o.option.inverter.id).toBe('goodwe-gw12k-et');
      const codes = o.option.checks.filter((c) => c.status === 'fail').map((c) => c.code);
      expect(codes).toContain('PHASE');
      expect(codes).toContain('BATTERY_CLASS');
    }
    expect(computeProject({ ...REV_B_INPUT, inverterId: 'no-such-id' }).options[0]!.option.inverter.id).toBe('goodwe-gw12k-es-c10');
  });
});

describe('saved BOM lines point at the item whose price they use (6 Dec 2026 run-through)', () => {
  it('a sized DC MCCB priced from One Solar is saved as battery-mccb-225, not the generic battery-mccb', () => {
    const prices = [...catalog.PRICES.filter((p) => !p.itemId.startsWith('battery-mccb')), { itemId: 'battery-mccb-225', description: 'Suntree DC-2P-MCCB-96V-225A', unitPricePhp: 3500, supplier: 'One Solar (Main Quezon City)', priceDate: '2026-11-03' }, ...['125', '160', '180', '200', '250', '300'].map((a) => ({ itemId: `battery-mccb-${a}`, description: `MCCB ${a} A`, unitPricePhp: 9000, supplier: 'X', priceDate: '2026-11-03' }))];
    const known = new Set([...catalog.PRICES.map((p) => p.itemId), ...prices.map((p) => p.itemId), 'battery-mccb']);
    const result = computeProject({ ...REV_B_INPUT, prices });
    const bundle = toDesignBundle(result, { clientId: 'c', siteId: 's', panel: catalog.TCL_615, batteryId: catalog.TIANNENG_16.id, knownItemIds: (id) => known.has(id) });
    for (const [i, o] of result.options.entries()) {
      const line = o.bom.lines.find((l) => l.itemId === 'battery-mccb')!;
      const saved = bundle.designs[i]!.bom_lines.find((l) => l.description === line.description)!;
      expect(line.unitPricePhp).not.toBeNull();
      expect(saved.item_key).toBe(line.pricedItemId ?? 'battery-mccb');
      expect(saved.item_key).toMatch(/^battery-mccb-\d+$/);
    }
  });
});

describe('BATTERY_COMPAT wording', () => {
  it('a same-brand pair not yet on the maker\'s list says both are that brand (not "SOFAR\'s datasheet lists SOFAR")', () => {
    const r = computeProject({ ...REV_B_INPUT, battery: sofar.SOFAR_16KWH, inverters: sofar.SOFAR_INVERTERS });
    const c = r.options[0]!.option.checks.find((x) => x.code === 'BATTERY_COMPAT')!;
    expect(c.status).toBe('warn');
    expect(c.message).toContain('are both SOFAR');
    expect(c.message).not.toContain("SOFAR's datasheet lists SOFAR");
  });
});
