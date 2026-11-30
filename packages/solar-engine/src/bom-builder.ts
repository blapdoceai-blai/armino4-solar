import { minQtyNote, priceLine, totalBom, type Bom, type BomLine, type PriceEntry } from './bom.js';
import { mountingQuantities, type MountingOptions, type PanelRow, DEFAULT_MOUNTING } from './mounting.js';
import { stringVocCold } from './strings.js';
import type { Assumptions, BatterySpec, InverterSpec, PanelSpec, StringDef } from './types.js';

/** Catalog item ids the builder prices. Map them to your supplier's ids if they differ. */
export const BOM_ITEMS = {
  rail: 'goomax-rail-2400',
  lFoot: 'goomax-lfoot-tek75',
  midClamp: 'goomax-mid-30',
  endClamp: 'goomax-end-30',
  splice: 'goomax-splice',
  lug: 'goomax-ground-lug',
  clip: 'goomax-earth-clip',
  dc6Red: 'leader-dc6-red-100m',
  dc6Black: 'leader-dc6-black-100m',
  mc4: 'mc4-6mm-pair',
} as const;

export interface BomBuilderInput {
  panel: PanelSpec;
  inverter: InverterSpec;
  battery?: BatterySpec;
  batteryCount: number;
  totalPanels: number;
  strings: StringDef[];
  rows: PanelRow[];
  prices: PriceEntry[];
  assumptions: Assumptions;
  mounting?: MountingOptions;
  /** One-way PV cable run per string, m (estimate; doc 04: ≈ 25 m). */
  pvRunPerStringM?: number;
}

const STANDARD_FUSES_A = [10, 12, 15, 16, 20, 25, 30, 32];

/** Doc 02 §5: string fuse ≥ 1.56 × Isc and ≤ panel max series fuse. Null when no standard size fits. */
export function stringFuseA(panel: PanelSpec): number | null {
  const min = 1.56 * panel.iscA;
  const f = STANDARD_FUSES_A.find((x) => x >= min);
  if (f == null) return null;
  if (panel.maxSeriesFuseA != null && f > panel.maxSeriesFuseA) return null;
  return f;
}

/** Doc 02 §5: battery current = inverter kW ÷ 48 V; 12 kW ≈ 250 A → 70 mm². */
export function batteryCableMm2(inverterKw: number): { currentA: number; mm2: number } {
  const currentA = (inverterKw * 1000) / 48;
  const table: [number, number][] = [
    [125, 35],
    [160, 50],
    [255, 70],
    [300, 95],
    [350, 120],
  ];
  const mm2 = table.find(([a]) => currentA <= a)?.[1] ?? 150;
  return { currentA, mm2 };
}

/**
 * Doc 07 screen 7: engine quantities (doc 02 §5, §8) + supplier prices.
 * Lines without a catalog price are "buy elsewhere" lines (unit price null) for the installer to fill in.
 * DC cable and MC4 counts are estimates from the string count and are editable.
 */
export function buildBom(i: BomBuilderInput): Bom {
  const p = i.prices;
  const lines: BomLine[] = [];
  const add = (l: BomLine) => {
    if (l.qty > 0) lines.push(l);
  };
  /** Priced when a supplier sells a part that meets `description` (one of `priceIds`); else bought elsewhere. */
  const elsewhere = (itemId: string, description: string, qty: number, section: BomLine['section'], priceIds: string[] = [itemId]): BomLine => {
    const pr = priceIds.map((id) => p.find((x) => x.itemId === id)).find(Boolean);
    return pr
      ? { itemId, description: `${pr.description} (${description})`, section, qty, unitPricePhp: pr.unitPricePhp, supplier: pr.supplier, source: 'engine', priceDate: pr.priceDate, ...minQtyNote(pr, qty) }
      : { itemId, description, section, qty, unitPricePhp: null, supplier: null, source: 'engine' };
  };

  // Main equipment
  add({ ...priceLine(i.panel.id, i.totalPanels, 'panels', p), description: `${i.panel.brand} ${i.panel.watts} W panel` });
  add({ ...priceLine(i.inverter.id, 1, 'inverter', p), description: i.inverter.model });
  if (i.battery) add({ ...priceLine(i.battery.id, i.batteryCount, 'battery', p), description: i.battery.model });

  // Mounting (§8)
  const m = mountingQuantities(i.rows, i.panel, i.mounting ?? DEFAULT_MOUNTING);
  add(priceLine(BOM_ITEMS.rail, m.rails, 'mounting', p));
  add(priceLine(BOM_ITEMS.splice, m.splices, 'mounting', p));
  add(priceLine(BOM_ITEMS.lFoot, m.lFeet, 'mounting', p));
  add(priceLine(BOM_ITEMS.midClamp, m.midClamps, 'mounting', p));
  add(priceLine(BOM_ITEMS.endClamp, m.endClamps, 'mounting', p));
  add(priceLine(BOM_ITEMS.lug, m.groundingLugs, 'mounting', p));
  add(priceLine(BOM_ITEMS.clip, m.earthingClips, 'mounting', p));

  // DC (estimates)
  const nStrings = i.strings.length;
  const runM = i.pvRunPerStringM ?? 25;
  const rolls = Math.ceil((nStrings * runM) / 100);
  add(priceLine(BOM_ITEMS.dc6Red, rolls, 'dc', p));
  add(priceLine(BOM_ITEMS.dc6Black, rolls, 'dc', p));
  add(priceLine(BOM_ITEMS.mc4, 4 * nStrings, 'dc', p));

  // Protection (§5) — usually bought from another supplier
  const mppts = new Set(i.strings.map((s) => s.mppt)).size;
  const maxVoc = Math.max(0, ...i.strings.map((s) => stringVocCold(s.series, i.panel, i.assumptions)));
  const fuse = stringFuseA(i.panel);
  add(elsewhere('pv-string-fuse', fuse ? `gPV string fuse ${fuse} A, 1000 V DC, with holder` : 'gPV string fuse — no standard size fits, check panel datasheet', 2 * nStrings, 'protection'));
  add(elsewhere('dc-isolator', 'DC isolator 1000 V, ≥ 32 A, 2-pole', mppts, 'protection'));
  const spdV = Math.ceil(1.2 * maxVoc);
  add(elsewhere('dc-spd', `DC SPD Type 2, Ucpv ≥ ${spdV} V, Imax 40 kA`, mppts, 'protection', [...(spdV <= 600 ? ['dc-spd-600v'] : []), ...(spdV <= 800 ? ['dc-spd-800v'] : [])]));
  if (i.battery && i.batteryCount > 0) {
    const cable = batteryCableMm2(i.inverter.acKw);
    add(elsewhere('battery-cable', `Battery cable ${cable.mm2} mm² flexible copper (≈ ${Math.round(cable.currentA)} A), red + black, < 2 m each, equal lengths — m`, 4 * i.batteryCount, 'protection'));
    add(elsewhere('battery-mccb', 'DC MCCB 2-pole 250 A at inverter', 1, 'protection'));
    add(elsewhere('battery-fuse', 'Class T / NH fuse 200 A with holder, per battery', i.batteryCount, 'protection'));
    if (i.batteryCount > 1) add(elsewhere('battery-busbar', 'Busbar 400 A for parallel battery packs', 1, 'protection'));
  }

  // AC (§5)
  add(elsewhere('ac-mcb-63', 'MCB 63 A 2-pole (grid and load ports)', 2, 'ac'));
  add(elsewhere('thhn-14', 'THHN 14 mm² (L + N) — m', 20, 'ac'));
  add(elsewhere('thhn-8-green', 'THHN 8.0 mm² green (equipment ground) — m', 20, 'earthing'));

  // Earthing (§5)
  add(elsewhere('ground-rod', 'Grounding rod 16 mm × 2.4 m', 3, 'earthing'));
  add(elsewhere('bare-cu-22', 'Bare copper 22 mm² (rods ≥ 2.4 m apart) — m', 10, 'earthing'));

  return totalBom(lines);
}
