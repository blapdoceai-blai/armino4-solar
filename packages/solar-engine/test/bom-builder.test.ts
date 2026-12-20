import { describe, expect, it } from 'vitest';
import { INSTALL_TOOLS, acProtection, batteryCableMm2, batteryProtection, buildBom, catalog, deye12, dyness, egcMm2, offers, pickPrices, proposeStrings, rowsFromArrays, stringFuseA } from '../src/index.js';
import { A, ARRAYS_28, PANEL, INVERTER, ROWS_28, SURFACES } from './fixtures.js';

const { PRICES, TIANNENG_16 } = catalog;

describe('BOM builder', () => {
  it('string fuse 25 A for the TCL TCL-MI615-DT210RP-66NS 615 W (1.56 × 15.6 = 24.3 A, ≤ 30 A max fuse)', () => {
    expect(stringFuseA(PANEL)).toBe(25);
  });
  it('12 kW at 48 V ≈ 250 A × 1.25 → 120 mm² battery cable without datasheet currents', () => {
    const c = batteryCableMm2(12);
    expect(c.currentA).toBe(250);
    expect(c.mm2).toBe(120);
  });
  it('Deye 12K + 1 Dyness Max20: 210 A × 1.25 → 95 mm², 300 A Class T, 300 A MCCB; AC 60 A × 1.25 → 80 A, 22 mm²', () => {
    const b = batteryProtection(deye12.DEYE_12K, dyness.DYNESS_POWERBRICK_MAX20, 1);
    expect(b.currentA).toBe(210);
    expect([b.mm2, b.fuseA, b.mccbA]).toEqual([95, 300, 300]);
    const ac = acProtection(deye12.DEYE_12K);
    expect(ac.currentA).toBe(60);
    expect([ac.breakerA, ac.mm2]).toEqual([80, 22]);
    expect(ac.passThroughA).toBe(100);
  });
  it('a 6 kW inverter gets a 40 A breaker and 5.5 mm², not the 12 kW 63 A', () => {
    const ac = acProtection({ ...deye12.DEYE_12K, id: 'unlisted-6k', acKw: 6 });
    expect([ac.breakerA, ac.mm2]).toEqual([40, 5.5]);
  });
  it('GoodWe ES Uniq 12K: 75 A from the grid → 100 A breaker, 30 mm²; 240 A battery → 300 A MCCB', () => {
    const ac = acProtection(catalog.GOODWE_ES_UNIQ_12K);
    expect([ac.breakerA, ac.mm2]).toEqual([100, 30]);
    expect(batteryProtection(catalog.GOODWE_ES_UNIQ_12K, undefined, 1).mccbA).toBe(300);
  });
  it('the BOM prices the sized breakers from 1SOLARMAN', () => {
    const prices = pickPrices([...catalog.PRICES, ...offers.OFFERS]);
    const bom = buildBom({ panel: PANEL, inverter: deye12.DEYE_12K, battery: dyness.DYNESS_POWERBRICK_MAX20, batteryCount: 1, totalPanels: 20, strings: [], rows: [], prices, assumptions: A });
    expect(bom.lines.find((l) => l.itemId === 'ac-mcb-80')).toMatchObject({ qty: 2, unitPricePhp: 810 });
    expect(bom.lines.find((l) => l.itemId === 'battery-mccb')).toMatchObject({ unitPricePhp: 4200, pricedItemId: 'battery-mccb-300' });
    expect(bom.lines.find((l) => l.itemId === 'battery-fuse')?.description).toContain('300 A');
    expect(bom.lines.find((l) => l.itemId === 'thhn-22')?.description).toContain('22 mm²');
  });
  it('even rows from surface counts', () => {
    expect(rowsFromArrays([{ surfaceId: 'r', panels: 16 }]).map((r) => r.panels)).toEqual([6, 5, 5]);
    expect(rowsFromArrays([{ surfaceId: 'r', panels: 14 }]).map((r) => r.panels)).toEqual([7, 7]);
  });
  it('28-panel reference: priced Prime Tech lines within ±2% of ₱550,340, with buy-elsewhere protection lines', () => {
    // 5 strings as in doc 04 (2×8 roof 1, 4 roof 2, 4 wall, 4 carport) → 2 + 2 rolls and 20 MC4 pairs
    const strings = [
      { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
      { surfaceId: 'roof1', series: 8, mppt: 1, input: 2 },
      { surfaceId: 'roof2', series: 4, mppt: 2, input: 1 },
      { surfaceId: 'westwall', series: 4, mppt: 2, input: 2 },
      { surfaceId: 'carport', series: 4, mppt: 2, input: 2 },
    ];
    const bom = buildBom({ panel: PANEL, inverter: INVERTER, battery: TIANNENG_16, batteryCount: 2, totalPanels: 28, strings, rows: ROWS_28, prices: PRICES, assumptions: A });
    expect(Math.abs(bom.totalPhp - 550_340) / 550_340).toBeLessThanOrEqual(0.02);
    expect(bom.lines.find((l) => l.itemId === 'mc4-6mm-pair')?.qty).toBe(20);
    expect(bom.lines.find((l) => l.itemId === 'leader-dc6-red-100m')?.qty).toBe(2);
    const elsewhere = bom.unpricedLines.map((l) => l.itemId);
    expect(elsewhere).toEqual(expect.arrayContaining(['pv-string-fuse', 'dc-isolator', 'dc-spd', 'battery-mccb', 'battery-fuse', 'battery-busbar', 'ground-rod']));
  });
  it('Rev B (24 panels, 1 battery) builds from proposed strings and simple rows', () => {
    const arrays = ARRAYS_28.filter((a) => a.surfaceId !== 'westwall');
    const { strings } = proposeStrings(arrays, SURFACES, PANEL, INVERTER, A);
    const bom = buildBom({ panel: PANEL, inverter: INVERTER, battery: TIANNENG_16, batteryCount: 1, totalPanels: 24, strings, rows: rowsFromArrays(arrays), prices: PRICES, assumptions: A });
    expect(bom.sectionTotals.panels).toBe(24 * 6500);
    expect(bom.sectionTotals.battery).toBe(110_000);
    expect(bom.lines.some((l) => l.itemId === 'battery-busbar')).toBe(false);
  });
});

describe('One Solar prices (2026-11-03)', () => {
  it('prices the battery cable by its size and the accessories One Solar sells', () => {
    const arrays = ARRAYS_28.filter((a) => a.surfaceId !== 'westwall');
    const { strings } = proposeStrings(arrays, SURFACES, PANEL, INVERTER, A);
    const prices = pickPrices([...PRICES, ...offers.OFFERS]);
    const bom = buildBom({ panel: PANEL, inverter: INVERTER, battery: dyness.DYNESS_DL5, batteryCount: 1, totalPanels: 24, strings, rows: rowsFromArrays(arrays), prices, assumptions: A });
    const cable = bom.lines.find((l) => l.itemId === 'battery-cable')!;
    const mm2 = batteryProtection(INVERTER, dyness.DYNESS_DL5, 1).mm2;
    expect(cable.description).toContain(`${mm2} mm²`);
    expect(cable.unitPricePhp).toBe(offers.OFFERS.filter((o) => o.itemId === `battery-cable-${mm2}`).reduce((m, o) => Math.min(m, o.unitPricePhp), Infinity));
    expect(bom.lines.find((l) => l.itemId === 'ground-rod')?.unitPricePhp).toBe(1200);
    expect(bom.lines.find((l) => l.itemId === 'thhn-8-green')?.unitPricePhp).toBe(100);
  });
  it('leaves a cable size no supplier sells as buy elsewhere', () => {
    const arrays = ARRAYS_28.filter((a) => a.surfaceId !== 'westwall');
    const { strings } = proposeStrings(arrays, SURFACES, PANEL, INVERTER, A);
    const bom = buildBom({ panel: PANEL, inverter: deye12.DEYE_16K, battery: dyness.DYNESS_POWERBRICK_MAX20, batteryCount: 2, totalPanels: 24, strings, rows: rowsFromArrays(arrays), prices: pickPrices([...PRICES, ...offers.OFFERS]), assumptions: A });
    expect(bom.lines.find((l) => l.itemId === 'battery-cable')?.unitPricePhp).toBeNull();
  });
});

describe('equipment grounding conductors match drawings E-3 / E-4 (PEC Table 2.50.6.13)', () => {
  const arrays = ARRAYS_28.filter((a) => a.surfaceId !== 'westwall');
  const { strings } = proposeStrings(arrays, SURFACES, PANEL, INVERTER, A);
  const prices = pickPrices([...PRICES, ...offers.OFFERS]);
  const bom = (battery: typeof TIANNENG_16 | undefined, inverter = INVERTER) =>
    buildBom({ panel: PANEL, inverter, battery, batteryCount: battery ? 1 : 0, totalPanels: 24, strings, rows: rowsFromArrays(arrays), prices, assumptions: A });

  it('Rev B (GoodWe ES Uniq 12K + Tianneng 16 kWh): 8.0 mm² for the 100 A AC side, 22 mm² for the 300 A battery MCCB', () => {
    const b = bom(TIANNENG_16);
    expect(b.lines.find((l) => l.itemId === 'thhn-8-green')?.description).toContain('100 A');
    const egc = b.lines.find((l) => l.itemId === 'battery-egc')!;
    expect(egc.description).toContain('22 mm²');
    expect(egc.description).toContain('300 A battery MCCB');
    expect(egc.section).toBe('earthing');
    expect(egc.qty).toBe(10);
    expect(egcMm2(batteryProtection(INVERTER, TIANNENG_16, 1).mccbA)).toBe(22);
    // priced from the per-metre THHN 22 mm² offer (any colour; green to confirm with the supplier)
    expect(egc.unitPricePhp).toBe(offers.OFFERS.filter((o) => o.itemId === 'thhn-22').reduce((m, o) => Math.min(m, o.unitPricePhp), Infinity));
  });
  it('no battery: no battery earth line', () => {
    expect(bom(undefined).lines.find((l) => l.itemId === 'battery-egc')).toBeUndefined();
  });
  it('an AC breaker above 100 A raises the AC/PV earth wire to 14 mm²', () => {
    const big = { ...INVERTER, id: 'big-ac', acKw: 24 };
    const ac = acProtection(big);
    expect(ac.breakerA).toBeGreaterThan(100);
    const line = bom(TIANNENG_16, big).lines.find((l) => l.section === 'earthing' && l.itemId.startsWith('thhn-') && l.itemId.endsWith('-green'))!;
    expect(line.itemId).toBe(`thhn-${egcMm2(ac.breakerA)}-green`);
    expect(egcMm2(ac.breakerA)).toBeGreaterThanOrEqual(14);
  });
});

describe('complete purchasing list (Billy 2026-12-20: match a full installer bill of materials)', () => {
  const arrays = ARRAYS_28.filter((a) => a.surfaceId !== 'westwall');
  const { strings } = proposeStrings(arrays, SURFACES, PANEL, INVERTER, A);
  const rows = rowsFromArrays(arrays);
  const bom = buildBom({ panel: PANEL, inverter: INVERTER, battery: TIANNENG_16, batteryCount: 1, totalPanels: 24, strings, rows, prices: pickPrices([...PRICES, ...offers.OFFERS]), assumptions: A });
  const line = (id: string) => bom.lines.find((l) => l.itemId === id);

  it('lists every part of the PV disconnect box, roof cable route, inverter, battery, AC panel and earthing', () => {
    const ids = bom.lines.map((l) => l.itemId);
    expect(ids).toEqual(
      expect.arrayContaining([
        // roof array and DC route
        'roof-sealant', 'roof-conduit', 'conduit-fittings-25', 'flex-conduit-25', 'roof-junction-box', 'cable-ties', 'pv-cable-clips',
        // PV disconnect box
        'pv-combiner-box', 'din-rail', 'pv-string-fuse', 'pv-string-fuse-spare', 'dc-isolator', 'dc-spd', 'cable-gland-m20', 'earth-terminal-bar', 'ferrules-6', 'pv-labels',
        // inverter
        'inverter-wall-backing', 'anchor-bolts-m10', 'ct-extension-cable',
        // battery
        'battery-cable', 'battery-mccb', 'battery-fuse', 'battery-rack', 'battery-lugs', 'heat-shrink-battery', 'battery-comms-cable',
        // AC
        'solar-ac-panel', 'bypass-switch', 'ac-spd', 'backup-panel', 'rccb', 'branch-mcb', 'ac-conduit-32', 'compression-lugs-ac', 'panel-labels',
        // earthing
        'array-bond-wire', 'ground-rod', 'rod-clamp', 'bare-cu-22', 'main-earth-bar', 'ground-pit', 'ground-enhancement', 'consumables',
      ]),
    );
  });
  it('scales with the design: glands and spare fuses per string, sealant per L-foot, lugs per battery', () => {
    const n = strings.length;
    expect(line('cable-gland-m20')?.qty).toBe(4 * n);
    expect(line('pv-string-fuse-spare')?.qty).toBe(2 * n);
    expect(line('cable-ties')?.qty).toBe(100 * n);
    expect(line('roof-sealant')?.qty).toBe(Math.ceil(line('goomax-lfoot-tek75')!.qty / 8));
    expect(line('battery-lugs')?.qty).toBe(15);
    expect(line('array-bond-wire')?.qty).toBe(10 + 5 * rows.length);
    expect(line('bypass-switch')?.description).toMatch(/≥?\s?\d+ A|\d+ A/);
  });
  it('prices from the parts suppliers sell (branch MCBs and bonding wire) and leaves the rest as buy elsewhere', () => {
    expect(line('branch-mcb')?.unitPricePhp).toBe(Math.min(...offers.OFFERS.filter((o) => o.itemId === 'ac-mcb-20').map((o) => o.unitPricePhp)));
    expect(line('array-bond-wire')?.unitPricePhp).toBe(100);
    expect(line('pv-combiner-box')?.unitPricePhp).toBeNull();
  });
  it('no battery: no battery accessories', () => {
    const nb = buildBom({ panel: PANEL, inverter: INVERTER, batteryCount: 0, totalPanels: 24, strings, rows, prices: PRICES, assumptions: A });
    expect(nb.lines.some((l) => ['battery-rack', 'battery-lugs', 'battery-comms-cable'].includes(l.itemId))).toBe(false);
  });
  it('tools are a checklist, never purchasing lines', () => {
    expect(INSTALL_TOOLS.length).toBe(7);
    expect(bom.lines.some((l) => /crimper|megger/i.test(l.description))).toBe(false);
  });
});
