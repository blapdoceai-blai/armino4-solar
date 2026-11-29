import { describe, expect, it } from 'vitest';
import { catalog, computeProject, DEFAULT_ASSUMPTIONS, toDesignBundle, withCompatibility, type ProjectInput } from '../src/index.js';

/** Rev B site with database-style ids (the same ids the SQL test fixture uses). */
export const REV_B_INPUT: ProjectInput = {
  monthlyKwh: 1566,
  supplyPhase: 'single',
  assumptions: { ...DEFAULT_ASSUMPTIONS },
  surfaces: [
    { id: '5f000000-0000-0000-0000-000000000001', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16, panelsPerRow: 7 },
    { id: '5f000000-0000-0000-0000-000000000002', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
    { id: '5f000000-0000-0000-0000-000000000003', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
  ],
  panel: catalog.TCL_615,
  battery: catalog.TIANNENG_16,
  inverters: [catalog.GOODWE_ES_UNIQ_12K, catalog.GOODWE_GW12K_ET],
  prices: catalog.PRICES,
  avoidBrands: catalog.AVOID_BRANDS,
};

describe('computeProject', () => {
  it('gives Good / Better / Best for the Rev B site, with Better = 24 panels', () => {
    const r = computeProject(REV_B_INPUT);
    expect(r.options.map((o) => o.option.label)).toEqual(['Good', 'Better', 'Best']);
    expect(r.options[1]!.option.production.panels).toBe(24);
    expect(r.options.every((o) => o.option.checks.some((c) => c.code === 'BATTERY_COMPAT' && c.status === 'fail'))).toBe(true);
  });

  it('a written compatibility confirmation clears BATTERY_COMPAT', () => {
    const r = computeProject({ ...REV_B_INPUT, compatibility: [{ inverterId: 'goodwe-gw12k-es-c10', batteryId: 'tianneng-16kwh' }] });
    for (const o of r.options) expect(o.option.checks.find((c) => c.code === 'BATTERY_COMPAT')?.status).toBe('pass');
    expect(withCompatibility(REV_B_INPUT.inverters)[0]!.compatibleBatteryIds).toEqual([]);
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
