import { describe, expect, it } from 'vitest';
import { batteryCableMm2, buildBom, catalog, proposeStrings, rowsFromArrays, stringFuseA } from '../src/index.js';
import { A, ARRAYS_28, PANEL, INVERTER, ROWS_28, SURFACES } from './fixtures.js';

const { PRICES, TIANNENG_16 } = catalog;

describe('BOM builder', () => {
  it('string fuse 25 A for the TCL 615 W (1.56 × 15.6 = 24.3 A, ≤ 30 A max fuse)', () => {
    expect(stringFuseA(PANEL)).toBe(25);
  });
  it('12 kW at 48 V ≈ 250 A → 70 mm² battery cable (doc 02 §5)', () => {
    const c = batteryCableMm2(12);
    expect(c.currentA).toBe(250);
    expect(c.mm2).toBe(70);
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
