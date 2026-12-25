import { minQtyNote, priceLine, totalBom, type Bom, type BomLine, type PriceEntry } from './bom.js';
import { mountingQuantities, type MountingOptions, type PanelRow, DEFAULT_MOUNTING } from './mounting.js';
import { stringVocCold } from './strings.js';
import { panelLabel } from './production.js';
import { INVERTER_CURRENTS } from './catalog/inverter-currents-2026-11-30.js';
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

/** PV cable from the PV disconnect box to the inverter, per string, m. */
const BOX_TO_INVERTER_M = 3;
/** Manual bypass (changeover) switch ratings, A. */
const BYPASS_A = [63, 80, 100, 125, 160, 200, 250];

/**
 * Tools and test instruments for the installation (buy or borrow). Not materials: they are not on the
 * purchasing list or in the price, only printed on the materials list as a checklist.
 */
export const INSTALL_TOOLS: { item: string; spec: string; note?: string }[] = [
  { item: 'MC4 crimp tool + spanners', spec: 'For 2.5–6 mm² MC4 contacts' },
  { item: 'Hydraulic lug crimper', spec: 'Hexagonal dies 16–120 mm²', note: 'For battery and AC lugs' },
  { item: 'Cable cutter', spec: 'Ratchet type, up to 120 mm²' },
  { item: 'DC clamp meter / multimeter', spec: 'CAT III 1,000 V DC', note: 'Check string Voc and polarity before connecting' },
  { item: 'Insulation tester (megger)', spec: '500 V / 1,000 V', note: 'Insulation test of PV strings' },
  { item: 'Earth resistance tester', spec: '3-pole', note: 'Confirm < 5 Ω' },
  { item: 'Torque screwdriver / wrench', spec: 'Per terminal specs', note: 'Loose battery lugs are a fire risk' },
];

const STANDARD_FUSES_A = [10, 12, 15, 16, 20, 25, 30, 32];

/** Doc 02 §5: string fuse ≥ 1.56 × Isc and ≤ panel max series fuse. Null when no standard size fits. */
export function stringFuseA(panel: PanelSpec): number | null {
  const min = 1.56 * panel.iscA;
  const f = STANDARD_FUSES_A.find((x) => x >= min);
  if (f == null) return null;
  if (panel.maxSeriesFuseA != null && f > panel.maxSeriesFuseA) return null;
  return f;
}

/**
 * Protection sizing from the datasheets (Billy 2026-11-30, replacing doc 02 §5's fixed 63 A / 14 mm²
 * and 200 A / 250 A / 70 mm², which were below 125% for a 12 kW Deye). PEC 2017 Art. 6.90 / 7.6:
 * conductors and overcurrent devices at 125% of the circuit's max continuous current; next standard
 * device size up. A licensed PEE confirms on the drawings.
 */
const nextUp = (sizes: number[], min: number) => sizes.find((x) => x >= min - 1e-9) ?? sizes[sizes.length - 1]!;

/** Flexible copper battery cable, 90 °C, in free air, at 40 °C ambient (base × 0.91), A. */
export const BATTERY_CABLE_A: [number, number][] = [
  [16, 91],
  [25, 123],
  [35, 154],
  [50, 188],
  [70, 244],
  [95, 298],
  [120, 349],
  [150, 400],
  [185, 455],
];
/** THHN copper, 75 °C terminal column (inverter and breaker terminals), A. */
export const THHN_A: [number, number][] = [
  [3.5, 25],
  [5.5, 35],
  [8, 50],
  [14, 65],
  [22, 85],
  [30, 100],
  [38, 115],
  [50, 130],
  [60, 150],
  [80, 175],
  [100, 200],
];
export const AC_BREAKERS_A = [16, 20, 25, 32, 40, 50, 63, 80, 100, 125];
export const DC_MCCB_A = [125, 160, 180, 200, 225, 250, 300, 350, 400, 500, 630];
export const CLASS_T_FUSES_A = [100, 110, 125, 150, 175, 200, 225, 250, 300, 350, 400];

/** The inverter's datasheet currents: its own spec fields first, then the currents table. */
export function inverterCurrents(inv: InverterSpec) {
  const t = INVERTER_CURRENTS[inv.id];
  return {
    maxAcOutputA: inv.maxAcOutputA ?? t?.maxAcOutputA,
    maxAcInputA: inv.maxAcInputA ?? t?.maxAcInputA,
    acPassThroughA: inv.acPassThroughA ?? t?.acPassThroughA,
    maxBatteryCurrentA: inv.maxBatteryCurrentA ?? t?.maxBatteryCurrentA,
  };
}

/** PEC 2017 Table 2.50.6.13 (copper equipment grounding conductor by OCPD rating), in PH sizes. */
const EGC_TABLE: [number, number][] = [
  [15, 2.0],
  [20, 3.5],
  [60, 5.5],
  [100, 8.0],
  [200, 14],
  [300, 22],
  [400, 30],
  [500, 38],
  [600, 50],
  [800, 60],
];

/** Equipment grounding conductor for an overcurrent device of `ocpdA`, mm² copper. */
export function egcMm2(ocpdA: number): number {
  return (EGC_TABLE.find(([a]) => a >= ocpdA - 1e-9) ?? EGC_TABLE[EGC_TABLE.length - 1]!)[1];
}

/** Battery circuit: the lower of the inverter's and the batteries' max current; cable, fuse and MCCB at 125%. */
export function batteryProtection(inv: InverterSpec, battery: BatterySpec | undefined, batteryCount: number) {
  const invA = inverterCurrents(inv).maxBatteryCurrentA ?? (inv.acKw * 1000) / 48;
  const perBatteryA = battery?.maxDischargeA ?? invA / Math.max(1, batteryCount);
  const currentA = Math.min(invA, perBatteryA * Math.max(1, batteryCount));
  const needA = 1.25 * currentA;
  const cable = BATTERY_CABLE_A.find(([, a]) => a >= needA - 1e-9) ?? BATTERY_CABLE_A[BATTERY_CABLE_A.length - 1]!;
  return {
    currentA,
    needA,
    mm2: cable[0],
    cableA: cable[1],
    mccbA: nextUp(DC_MCCB_A, needA),
    fuseA: nextUp(CLASS_T_FUSES_A, 1.25 * Math.min(perBatteryA, currentA)),
  };
}

/** @deprecated kept for older callers: cable for an inverter of this size without battery data. */
export function batteryCableMm2(inverterKw: number): { currentA: number; mm2: number } {
  const b = batteryProtection({ id: '', acKw: inverterKw } as InverterSpec, undefined, 1);
  return { currentA: b.currentA, mm2: b.mm2 };
}

/** Grid and load port circuits: the larger of the max AC output and input current, at 125%. */
export function acProtection(inv: InverterSpec) {
  const rated = (inv.acKw * 1000) / 230;
  const c = inverterCurrents(inv);
  const currentA = Math.max(c.maxAcOutputA ?? rated, c.maxAcInputA ?? rated);
  const needA = 1.25 * currentA;
  const wire = THHN_A.find(([, a]) => a >= needA - 1e-9) ?? THHN_A[THHN_A.length - 1]!;
  return { currentA, needA, breakerA: nextUp(AC_BREAKERS_A, needA), mm2: wire[0], wireA: wire[1], passThroughA: c.acPassThroughA };
}

/** Manual bypass (changeover) switch: at least the AC breaker, or the inverter's pass-through when higher. */
export const bypassSwitchA = (ac: { breakerA: number; passThroughA?: number }) => nextUp(BYPASS_A, Math.max(ac.breakerA, ac.passThroughA ?? 0));
/** Automatic transfer switch ratings (1SOLARMAN list, Suntree 2P), A. */
export const ATS_A = [63, 100, 125, 160, 200, 250];
/** The essential-loads transfer switch: ATS when the design asks for one, else the manual changeover. Same circuit, same minimum rating. */
export function transferSwitch(ac: { breakerA: number; passThroughA?: number }, a: Pick<Assumptions, 'transferSwitch'>) {
  const ats = a.transferSwitch === 'ats';
  return { ats, ratingA: ats ? nextUp(ATS_A, Math.max(ac.breakerA, ac.passThroughA ?? 0)) : bypassSwitchA(ac) };
}
/** RCCB of the essential-loads panel: 63 A frame or the AC breaker rating when higher. */
export const rccbRatingA = (ac: { breakerA: number }) => Math.max(63, ac.breakerA);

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
      ? { itemId, ...(pr.itemId !== itemId ? { pricedItemId: pr.itemId } : {}), description: `${pr.description} (${description})`, section, qty, unitPricePhp: pr.unitPricePhp, supplier: pr.supplier, source: 'engine', priceDate: pr.priceDate, ...minQtyNote(pr, qty) }
      : { itemId, description, section, qty, unitPricePhp: null, supplier: null, source: 'engine' };
  };

  // Main equipment
  add({ ...priceLine(i.panel.id, i.totalPanels, 'panels', p), description: `${panelLabel(i.panel)} panel` });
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
  // + 3 m per string from the PV disconnect box to the inverter (box-to-inverter PV cable)
  const rolls = Math.ceil((nStrings * (runM + BOX_TO_INVERTER_M)) / 100);
  add(priceLine(BOM_ITEMS.dc6Red, rolls, 'dc', p));
  add(priceLine(BOM_ITEMS.dc6Black, rolls, 'dc', p));
  add(priceLine(BOM_ITEMS.mc4, 4 * nStrings, 'dc', p));
  // Cable route roof → PV disconnect box (2 strings share a 25 mm conduit)
  const routes = Math.max(1, Math.ceil(nStrings / 2));
  if (nStrings > 0) {
    add(elsewhere('roof-conduit', `Conduit 25 mm (1"), UV-rated PVC or IMC, 3 m lengths (≈ ${runM} m roof-to-box run per route; adjust to the actual route)`, routes * (Math.ceil(runM / 3) + 1), 'dc'));
    add(elsewhere('conduit-fittings-25', 'Conduit fittings 25 mm: couplings, elbows, LB, connectors, straps (lot)', 1, 'dc'));
    add(elsewhere('flex-conduit-25', 'Liquid-tight flexible conduit 25 mm with connectors, in metres (at the array transition)', 3 * routes, 'dc'));
    add(elsewhere('roof-junction-box', 'Roof junction box IP65, ≈ 150 × 150 mm with glands (where PV cables enter the conduit)', routes, 'dc'));
    add(elsewhere('cable-ties', 'Cable ties, UV-resistant black nylon 300 mm, pc', 100 * nStrings, 'dc'));
    add(elsewhere('pv-cable-clips', 'Stainless steel PV cable clips for the rail edge, pc', Math.ceil((3.5 * i.totalPanels) / 10) * 10, 'dc'));
  }

  // Protection (§5) — usually bought from another supplier
  const mppts = new Set(i.strings.map((s) => s.mppt)).size;
  const maxVoc = Math.max(0, ...i.strings.map((s) => stringVocCold(s.series, i.panel, i.assumptions)));
  const fuse = stringFuseA(i.panel);
  // PV disconnect box (DC combiner): one per inverter, each string in and out on its own (no paralleling
  // unless the strings share an MPPT input). Mounted near the inverter, at eye level, shaded.
  if (nStrings > 0) {
    add(elsewhere('pv-combiner-box', `PV disconnect box: IP65 polycarbonate enclosure, ${nStrings}-in / ${nStrings}-out, ≈ 12-way DIN`, 1, 'protection'));
    add(elsewhere('din-rail', 'DIN rail 35 mm, galvanized', 1, 'protection'));
  }
  add(elsewhere('pv-string-fuse', fuse ? `gPV string fuse ${fuse} A, 1000 V DC, with holder (+ and − of each string)` : 'gPV string fuse — no standard size fits, check panel datasheet', 2 * nStrings, 'protection', fuse ? [`pv-string-fuse-${fuse}`] : []));
  if (fuse) add(elsewhere('pv-string-fuse-spare', `Spare gPV fuse ${fuse} A, 1000 V DC (one set of spares)`, 2 * nStrings, 'protection', [`pv-string-fuse-${fuse}`]));
  add(elsewhere('dc-isolator', 'DC isolator 1000 V, ≥ 32 A, 2-pole (1 per string)', nStrings, 'protection'));
  const spdV = Math.ceil(1.2 * maxVoc);
  add(elsewhere('dc-spd', `DC SPD Type 2, Ucpv ≥ ${spdV} V, Imax 40 kA`, mppts, 'protection', [...(spdV <= 600 ? ['dc-spd-600v'] : []), ...(spdV <= 800 ? ['dc-spd-800v'] : [])]));
  if (nStrings > 0) {
    add(elsewhere('cable-gland-m20', 'Cable glands M20 / PG13.5, IP68, for 6 mm² PV cable (2 in + 2 out per string)', 4 * nStrings, 'protection'));
    add(elsewhere('earth-terminal-bar', 'Earth terminal bar, brass 6-way, insulated mount (in the PV disconnect box)', 1, 'protection'));
    add(elsewhere('ferrules-6', 'Insulated ferrules / pin lugs for 6 mm², pack', 1, 'protection'));
    add(elsewhere('pv-labels', `Labels "PV DC — DANGER, ${Math.ceil(maxVoc / 50) * 50} V", string ID tags (PEC labeling), set`, 1, 'protection'));
  }

  // Inverter mounting and connections
  add(elsewhere('inverter-wall-backing', 'Inverter wall backing: fiber-cement board or steel plate, non-combustible', 1, 'inverter'));
  add(elsewhere('anchor-bolts-m10', 'Anchor bolts M8 or M10 expansion, pc (inverter ≈ 30–35 kg)', 6, 'inverter'));
  add(elsewhere('ct-extension-cable', 'CT extension cable CAT6 outdoor, shielded, in metres (only if the CT is far from the inverter)', 15, 'inverter'));
  if (i.battery && i.batteryCount > 0) {
    const b = batteryProtection(i.inverter, i.battery, i.batteryCount);
    const amps = `${Math.round(b.currentA)} A × 1.25 = ${Math.round(b.needA)} A`;
    add(elsewhere('battery-cable', `Battery cable ${b.mm2} mm² flexible copper (${amps}; ≈ ${b.cableA} A at 40 °C), red + black, < 2 m each, equal lengths, in metres`, 4 * i.batteryCount, 'protection', [`battery-cable-${b.mm2}`]));
    add(elsewhere('battery-mccb', `DC MCCB 2-pole ${b.mccbA} A at inverter (${amps})`, 1, 'protection', [`battery-mccb-${b.mccbA}`, ...(b.mccbA === 250 ? ['battery-mccb'] : [])]));
    add(elsewhere('battery-fuse', `Class T / NH fuse ${b.fuseA} A with holder, per battery (≥ 1.25 × battery max current)`, i.batteryCount, 'protection'));
    if (i.batteryCount > 1) add(elsewhere('battery-busbar', `Busbar ≥ ${Math.max(400, b.mccbA)} A for parallel battery packs`, 1, 'protection'));
    add(elsewhere('battery-rack', 'Battery rack / stand or wall bracket, elevated off the floor (skip if included with the battery)', i.batteryCount, 'battery'));
    add(elsewhere('battery-lugs', `Copper tube lugs ${b.mm2} mm², M8 and M10 hole (match the terminals), pc incl. spares`, Math.ceil((4 * i.batteryCount + 8) * 1.25), 'battery', [`battery-lug-${b.mm2}`]));
    add(elsewhere('heat-shrink-battery', `Heat-shrink tubing red and black for ${b.mm2} mm² lugs, set`, 1, 'battery'));
    add(elsewhere('battery-comms-cable', 'Battery comms cable CAT6 / manufacturer BMS cable (battery to inverter + links between batteries; often included)', i.batteryCount, 'battery'));
  }

  // AC (§5): grid and load ports, sized from the inverter's datasheet currents
  const ac = acProtection(i.inverter);
  const acAmps = `${Math.round(ac.currentA * 10) / 10} A × 1.25 = ${Math.round(ac.needA)} A`;
  const pass = ac.passThroughA ? `; whole house through the inverter: size to the main breaker, up to the ${ac.passThroughA} A pass-through` : '';
  add(elsewhere(`ac-mcb-${ac.breakerA}`, `MCB ${ac.breakerA} A 2-pole: solar feed, bypass feed and load-out (${acAmps}, essential-loads panel${pass})`, 3, 'ac'));
  add(elsewhere(`thhn-${ac.mm2}`, `THHN ${ac.mm2} mm² (L + N, ${ac.wireA} A at 75 °C), in metres`, 20, 'ac'));
  const ts = transferSwitch(ac, i.assumptions);
  add(elsewhere('solar-ac-panel', 'Solar AC panel: metal panelboard 12–18 way with main lugs (houses the grid/load breakers, bypass switch and AC SPD)', 1, 'ac'));
  if (ts.ats) {
    // Suppliers' lists have 2-pole ATS; a three-phase inverter needs a 4-pole one (switched neutral), bought elsewhere.
    const p4 = i.inverter.phase === 'three';
    add(elsewhere(p4 ? `ats-4p-${ts.ratingA}` : `ats-2p-${ts.ratingA}`, `Automatic transfer switch (ATS) ${p4 ? '4-pole' : '2-pole'} ${ts.ratingA} A, ${p4 ? '400' : '230'} V 60 Hz, break-before-make, with manual handle (normal = inverter backup, reserve = grid)`, 1, 'ac'));
  } else add(elsewhere('bypass-switch', `Manual bypass switch, 2-pole changeover (I-0-II) ${ts.ratingA} A (backup loads from the inverter OR straight from the grid during maintenance)`, 1, 'ac'));
  add(elsewhere('ac-spd', 'AC SPD Type 2, 2-pole (L+N), 275 V, Imax 40 kA (1 at the solar AC panel, 1 at the backup panel)', 2, 'ac'));
  add(elsewhere('backup-panel', 'Backup (essential) loads panel, panelboard 8–12 way (or reuse an existing subpanel)', 1, 'ac'));
  add(elsewhere('rccb', `RCCB 2-pole ${rccbRatingA(ac)} A, 30 mA, type A (backup panel main protection)`, 1, 'ac'));
  add(elsewhere('branch-mcb', 'Branch MCB 20–30 A for each backup circuit (lights, outlets, ref, pump, aircon)', 6, 'ac', ['ac-mcb-20']));
  add(elsewhere('ac-conduit-32', 'Conduit 32 mm (1-1/4") PVC or IMC with fittings, 3 m lengths (AC runs; adjust to the layout)', 6, 'ac'));
  add(elsewhere('compression-lugs-ac', `Compression lugs for ${ac.mm2} mm² wire (lot)`, 1, 'ac'));
  add(elsewhere('panel-labels', 'Panel labels "Dual power source" + breaker schedule (PEC), set', 1, 'ac'));
  // Equipment grounding conductors sized from each circuit's breaker (PEC Table 2.50.6.13), the same sizes
  // drawings E-3 and E-4 show: inverter, DC boxes and essential-loads panel by the AC breaker (8.0 mm² minimum),
  // battery rack and DC breaker by the battery MCCB (e.g. 300 A → 22 mm²).
  const egcAc = Math.max(8, egcMm2(ac.breakerA));
  add(
    egcAc === 8
      ? elsewhere('thhn-8-green', `THHN 8.0 mm² green (equipment ground: inverter, DC boxes, essential-loads panel; EGC for a ${ac.breakerA} A breaker), in metres`, 30, 'earthing')
      : elsewhere(`thhn-${egcAc}-green`, `THHN ${egcAc} mm² green (equipment ground: inverter, DC boxes, essential-loads panel; EGC for a ${ac.breakerA} A breaker), in metres`, 30, 'earthing', [`thhn-${egcAc}-green`, `thhn-${egcAc}`]),
  );
  if (i.battery && i.batteryCount > 0) {
    const bp = batteryProtection(i.inverter, i.battery, i.batteryCount);
    const egcBat = egcMm2(bp.mccbA);
    add(elsewhere('battery-egc', `THHN ${egcBat} mm² green (equipment ground: battery rack, cases and DC breaker to the main earth bar; EGC for the ${bp.mccbA} A battery MCCB), in metres`, 10, 'earthing', [`thhn-${egcBat}-green`, `thhn-${egcBat}`]));
  }

  // Earthing (§5)
  if (i.rows.length > 0) {
    add(elsewhere('array-bond-wire', 'THHN 8.0 mm² green array bonding wire (rail to rail and to the earthing system), in metres', 10 + 5 * i.rows.length, 'earthing', ['thhn-8-green', 'thhn-8']));
  }
  add(elsewhere('ground-rod', 'Grounding rod copper-bonded 16 mm (5/8") × 2.4 m, ≥ 2.4 m apart, bonded together', 3, 'earthing'));
  add(elsewhere('rod-clamp', 'Bronze acorn clamp for 16 mm rod', 3, 'earthing'));
  add(elsewhere('bare-cu-22', 'Bare copper 22 mm² (rods to main earth bar and between rods), in metres', 15, 'earthing'));
  add(elsewhere('main-earth-bar', 'Main earth bar, copper 10-way, insulated mounts (main equipotential point)', 1, 'earthing'));
  add(elsewhere('ground-pit', 'Ground inspection pit, concrete or PVC with cover (testing access)', 1, 'earthing'));
  add(elsewhere('ground-enhancement', 'Ground enhancement compound, bentonite or GEM 11 kg bag (if the soil is dry or rocky; target < 5 Ω)', 2, 'earthing'));

  // Roof penetrations and consumables
  if (m.lFeet > 0) add(elsewhere('roof-sealant', 'Roof sealant, neutral-cure silicone 300 ml tube (for roof penetrations)', Math.ceil(m.lFeet / 8), 'mounting'));
  add(elsewhere('consumables', 'Consumables: wire markers, electrical tape, heat-shrink (lot)', 1, 'other'));

  return totalBom(lines);
}
