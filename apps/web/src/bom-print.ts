import { acProtection, batteryProtection, egcMm2, type BomLine, type DesignOption } from '@armino4/solar-engine';

/**
 * Print layout of the materials lists (Billy 2026-12-20: "the final PDF print out is also the same as"
 * his professional bill of materials): numbered sections by part of the system, each with a short
 * intro line and a coloured header, and columns # / Item / Specification / Qty / Unit / Notes.
 * Pure presentation: the purchasing list lines are unchanged; this only names, groups and explains them.
 */

export type PrintGroupId = 'pv' | 'box' | 'inverter' | 'battery' | 'ac' | 'earthing' | 'other';

/** Header colours as in Billy's printout: tan for DC, blue for inverter/AC, green for earthing. */
const TAN = '#b8834a';
const BLUE = '#3f5fa8';
const GREEN = '#3e6b4f';

export interface PrintGroup {
  id: PrintGroupId;
  title: string;
  colour: string;
}

export const PRINT_GROUPS: PrintGroup[] = [
  { id: 'pv', title: 'PV array (roof)', colour: TAN },
  { id: 'box', title: 'PV disconnect box (DC combiner)', colour: TAN },
  { id: 'inverter', title: 'Hybrid inverter', colour: BLUE },
  { id: 'battery', title: 'Battery bank', colour: TAN },
  { id: 'ac', title: 'Main AC panel and AC wiring (single-phase 230 V)', colour: BLUE },
  { id: 'earthing', title: 'Earthing system', colour: GREEN },
  { id: 'other', title: 'Consumables and added items', colour: GREEN },
];

interface ItemInfo {
  group: PrintGroupId;
  item: string;
  unit: string;
  note?: string;
}

/** Short item name, unit and note per engine item id (exact id, or a prefix ending in '-'). */
const ITEMS: [string, ItemInfo][] = [
  ['goomax-rail-2400', { group: 'pv', item: 'Mounting rail', unit: 'pc', note: 'Aluminium rail; 2 rails per row of panels' }],
  ['goomax-splice', { group: 'pv', item: 'Rail splice kit', unit: 'set', note: 'Where rail lengths join' }],
  ['goomax-lfoot-tek75', { group: 'pv', item: 'L-foot / roof hook', unit: 'pc', note: 'Every ≈ 1.2 m along each rail, on purlins' }],
  ['goomax-mid-30', { group: 'pv', item: 'Mid clamp', unit: 'pc', note: 'Between panels' }],
  ['goomax-end-30', { group: 'pv', item: 'End clamp', unit: 'pc', note: 'Row ends' }],
  ['goomax-ground-lug', { group: 'pv', item: 'Grounding lug', unit: 'pc', note: '1 per rail run' }],
  ['goomax-earth-clip', { group: 'pv', item: 'Grounding clip / WEEB', unit: 'pc', note: 'Under mid clamps' }],
  ['roof-sealant', { group: 'pv', item: 'Sealant', unit: 'tube', note: 'For roof penetrations' }],
  ['leader-dc6-red-100m', { group: 'pv', item: 'PV cable (red)', unit: 'roll', note: 'String run + 3 m box to inverter per string' }],
  ['leader-dc6-black-100m', { group: 'pv', item: 'PV cable (black)', unit: 'roll', note: 'Same as above' }],
  ['mc4-6mm-pair', { group: 'pv', item: 'MC4 connector pair', unit: 'pair', note: 'String ends, row jumpers, inverter side + spares' }],
  ['roof-conduit', { group: 'pv', item: 'Conduit (roof run)', unit: 'length (3 m)', note: 'Adjust to actual route' }],
  ['conduit-fittings-25', { group: 'pv', item: 'Conduit fittings', unit: 'lot', note: 'Match conduit type' }],
  ['flex-conduit-25', { group: 'pv', item: 'Flexible conduit', unit: 'm', note: 'At array transition' }],
  ['roof-junction-box', { group: 'pv', item: 'Roof junction box', unit: 'pc', note: 'Where PV cables enter conduit' }],
  ['cable-ties', { group: 'pv', item: 'Cable ties', unit: 'pc' }],
  ['pv-cable-clips', { group: 'pv', item: 'Cable clips', unit: 'pc', note: 'Keeps cables off the roof' }],

  ['pv-combiner-box', { group: 'box', item: 'Enclosure', unit: 'pc' }],
  ['din-rail', { group: 'box', item: 'DIN rail', unit: 'pc', note: 'Usually included with the box' }],
  ['pv-string-fuse-spare', { group: 'box', item: 'Spare DC fuse', unit: 'pc' }],
  ['pv-string-fuse', { group: 'box', item: 'DC fuse + holder', unit: 'pc', note: '≥ 1.56 × Isc, ≤ panel max series fuse' }],
  ['dc-isolator', { group: 'box', item: 'DC isolator switch', unit: 'pc', note: 'Lockable; 1 per MPPT' }],
  ['dc-spd', { group: 'box', item: 'DC surge protector (SPD)', unit: 'pc', note: '1 per MPPT' }],
  ['cable-gland-m20', { group: 'box', item: 'Cable glands', unit: 'pc', note: '2 in + 2 out per string' }],
  ['earth-terminal-bar', { group: 'box', item: 'Earth terminal bar', unit: 'pc' }],
  ['ferrules-6', { group: 'box', item: 'Ferrules / pin lugs', unit: 'pack', note: 'For fuse holders and isolator' }],
  ['pv-labels', { group: 'box', item: 'Labels', unit: 'set', note: 'PEC labeling' }],

  ['inverter-wall-backing', { group: 'inverter', item: 'Wall backing', unit: 'pc' }],
  ['anchor-bolts-m10', { group: 'inverter', item: 'Anchor bolts', unit: 'pc', note: 'Inverter weighs ≈ 30–35 kg' }],
  ['ct-extension-cable', { group: 'inverter', item: 'CT extension cable', unit: 'm', note: 'If the CT is far from the inverter' }],

  ['battery-cable', { group: 'battery', item: 'Battery cable (red + black)', unit: 'm', note: 'Short (< 2 m) and equal lengths' }],
  ['battery-mccb', { group: 'battery', item: 'Inverter-side DC breaker', unit: 'pc' }],
  ['battery-fuse', { group: 'battery', item: 'Battery-side fuse', unit: 'set', note: 'Recommended even with the battery’s built-in breaker' }],
  ['battery-busbar', { group: 'battery', item: 'DC busbar', unit: 'set', note: 'Common point for the batteries' }],
  ['battery-rack', { group: 'battery', item: 'Battery rack / stand', unit: 'pc', note: 'Elevated off the floor' }],
  ['battery-lugs', { group: 'battery', item: 'Copper tube lugs', unit: 'pc', note: 'Match terminal sizes' }],
  ['heat-shrink-battery', { group: 'battery', item: 'Heat-shrink tubing', unit: 'set' }],
  ['battery-comms-cable', { group: 'battery', item: 'Battery comms cable', unit: 'pc', note: 'Battery to inverter + links between batteries' }],

  ['ac-mcb-', { group: 'ac', item: 'Grid and load breakers', unit: 'pc', note: 'Utility side to GRID port; LOAD port to backup bus' }],
  ['solar-ac-panel', { group: 'ac', item: 'Solar AC distribution panel', unit: 'pc', note: 'Houses the inverter breakers + bypass' }],
  ['bypass-switch', { group: 'ac', item: 'Manual bypass switch', unit: 'pc', note: 'Backup loads from the inverter OR direct from grid' }],
  ['ac-spd', { group: 'ac', item: 'AC SPD', unit: 'pc', note: '1 at the solar AC panel, 1 at the backup panel' }],
  ['backup-panel', { group: 'ac', item: 'Backup loads panel', unit: 'pc', note: 'Or reuse an existing subpanel' }],
  ['rccb', { group: 'ac', item: 'RCCB', unit: 'pc', note: 'Backup panel main protection' }],
  ['branch-mcb', { group: 'ac', item: 'Branch breakers', unit: 'pc', note: 'Per backup circuit' }],
  ['ac-conduit-32', { group: 'ac', item: 'Conduit (AC runs)', unit: 'length (3 m)', note: 'Adjust to the layout' }],
  ['compression-lugs-ac', { group: 'ac', item: 'Compression lugs', unit: 'lot' }],
  ['panel-labels', { group: 'ac', item: 'Panel labels', unit: 'set', note: 'Required by PEC' }],

  ['array-bond-wire', { group: 'earthing', item: 'Array bonding wire', unit: 'm', note: 'Rail-to-rail and to earthing system' }],
  ['battery-egc', { group: 'earthing', item: 'Battery earth wire', unit: 'm', note: 'Battery cases and DC breaker to earth' }],
  ['ground-rod', { group: 'earthing', item: 'Ground rod', unit: 'pc' }],
  ['rod-clamp', { group: 'earthing', item: 'Rod clamp', unit: 'pc' }],
  ['bare-cu-22', { group: 'earthing', item: 'Grounding electrode conductor', unit: 'm', note: 'Rods to main earth bar and between rods' }],
  ['main-earth-bar', { group: 'earthing', item: 'Main earth bar', unit: 'pc', note: 'Main equipotential point' }],
  ['ground-pit', { group: 'earthing', item: 'Ground inspection pit', unit: 'pc', note: 'For testing access' }],
  ['ground-enhancement', { group: 'earthing', item: 'Ground enhancement compound', unit: 'bag', note: 'If the soil is dry or rocky' }],

  ['consumables', { group: 'other', item: 'Wire markers, tape, heat-shrink', unit: 'lot' }],
];

const SECTION_GROUP: Record<BomLine['section'], PrintGroupId> = {
  panels: 'pv',
  mounting: 'pv',
  dc: 'pv',
  inverter: 'inverter',
  battery: 'battery',
  protection: 'box',
  ac: 'ac',
  earthing: 'earthing',
  other: 'other',
};

/** Takes the trailing unit words out of a description (the unit has its own column). */
export function specText(description: string): string {
  return description.replace(/,\s*(in metres|pc incl\. spares|pc|set|pack)\s*$/i, '').trim();
}

export interface PrintRow {
  line: BomLine;
  group: PrintGroupId;
  item: string;
  spec: string;
  unit: string;
  note: string;
}

/** Names, groups and explains one purchasing-list line for the printout. */
export function printRow(l: BomLine): PrintRow {
  const id = l.itemId;
  // Main equipment lines carry the product's own id
  if (l.section === 'panels') return { line: l, group: 'pv', item: 'Solar panel', spec: specText(l.description), unit: 'pc', note: 'Check datasheet: string Voc (cold) under the inverter max' };
  if (l.section === 'inverter' && !ITEMS.some(([k]) => k === id))
    return { line: l, group: 'inverter', item: 'Hybrid inverter', spec: specText(l.description), unit: 'pc', note: 'Check what comes in the box (CT, Wi-Fi dongle, temp sensor)' };
  if (l.section === 'battery' && !ITEMS.some(([k]) => k === id))
    return { line: l, group: 'battery', item: 'LiFePO4 battery', spec: specText(l.description), unit: 'pc', note: 'Must be on the inverter’s battery compatibility list' };
  const hit = ITEMS.find(([k]) => k === id) ?? ITEMS.find(([k]) => k.endsWith('-') && id.startsWith(k));
  if (hit) return { line: l, group: hit[1].group, item: hit[1].item, spec: specText(l.description), unit: hit[1].unit, note: hit[1].note ?? '' };
  // THHN: green = equipment ground, other colours = inverter AC wire
  if (/^thhn-.*-green$/.test(id)) return { line: l, group: 'earthing', item: 'Equipment ground wire', spec: specText(l.description), unit: 'm', note: 'All AC runs, inverter and PV box' };
  if (/^thhn-/.test(id)) return { line: l, group: 'ac', item: 'Inverter AC wire (L + N)', spec: specText(l.description), unit: 'm', note: 'Grid + load runs' };
  // Added by hand or unknown: the description is the item
  return { line: l, group: SECTION_GROUP[l.section] ?? 'other', item: specText(l.description), spec: '', unit: /in metres/i.test(l.description) ? 'm' : 'pc', note: l.source === 'manual' ? 'Added / edited by you' : '' };
}

/** The rows of each section, in print order, numbered sections only where there are rows. */
export function printSections(lines: BomLine[]): { group: PrintGroup; no: number; rows: PrintRow[] }[] {
  const rows = lines.filter((l) => l.qty > 0).map(printRow);
  let no = 0;
  return PRINT_GROUPS.map((g) => ({ group: g, rows: rows.filter((r) => r.group === g.id) }))
    .filter((s) => s.rows.length)
    .map((s) => ({ ...s, no: ++no }));
}

const round1 = (x: number) => Math.round(x * 10) / 10;

/** "17.4 kWp (28 × 620 W) · 10 kW hybrid inverter · 32 kWh LiFePO4 · single-phase 230 V" */
export function systemLine(o: DesignOption): string {
  const kwp = round1((o.production.panels * o.panel.watts) / 1000);
  const parts = [`${kwp} kWp (${o.production.panels} × ${o.panel.watts} W)`, `${o.inverter.acKw} kW hybrid inverter`];
  if (o.batteryCount > 0) parts.push(`${round1(o.batteryKwh)} kWh LiFePO4 (${o.batteryCount} × ${round1(o.batteryKwh / o.batteryCount)} kWh)`);
  parts.push('single-phase 230 V');
  return parts.join(' · ');
}

/** Short system size for the page footer: "17.4 kWp / 10 kW / 32 kWh". */
export function systemShort(o: DesignOption): string {
  const kwp = round1((o.production.panels * o.panel.watts) / 1000);
  return [`${kwp} kWp`, `${o.inverter.acKw} kW`, ...(o.batteryCount > 0 ? [`${round1(o.batteryKwh)} kWh`] : [])].join(' / ');
}

/** One line under each section title, from the design. */
export function sectionIntro(id: PrintGroupId, o?: DesignOption): string {
  const n = o?.strings.length ?? 0;
  const panels = o?.production.panels ?? 0;
  switch (id) {
    case 'pv':
      return o
        ? `${panels} panels in ${n} string${n === 1 ? '' : 's'}${n ? ` (${o.strings.map((s) => s.series).join(' + ')} in series)` : ''}; each string goes to its own inverter MPPT input. Mounting quantities assume a metal (rib/corrugated) roof.`
        : 'Mounting quantities assume a metal (rib/corrugated) roof.';
    case 'box':
      return `${n ? `${n} string${n === 1 ? '' : 's'} in, ${n} out` : 'Strings in and out'} (no paralleling unless strings share an MPPT input). Mount near the inverter, at eye level, shaded.`;
    case 'inverter':
      return "Check the manufacturer's spec sheet before buying (MPPT range, max battery current, approved batteries).";
    case 'battery':
      return 'Keep battery cables short (< 2 m) and equal length.';
    case 'ac':
      return 'The inverter has a GRID port (from the utility) and a LOAD port (to backup circuits). Include a manual bypass so the house stays on during inverter maintenance.';
    case 'earthing':
      return 'Bonds PV frames, rails, DC SPDs, inverter, batteries and AC SPDs to one earthing point. Target is under 5 ohms.';
    default:
      return 'Lines added or edited on the Purchasing list, and site consumables.';
  }
}

/** Wire size summary (circuit, wire, basis) from the design's datasheet currents. */
export function wireSummary(o: DesignOption): { circuit: string; wire: string; basis: string }[] {
  const ac = acProtection(o.inverter);
  const rows = [
    { circuit: 'PV strings (panel to PV box to inverter)', wire: 'PV1-F 6 mm² red/black', basis: `≈ ${round1(o.panel.iscA)} A per string, 1.5 kV DC rated` },
  ];
  if (o.batteryCount > 0) {
    const b = batteryProtection(o.inverter, o.battery, o.batteryCount);
    rows.push({ circuit: 'Battery to inverter', wire: `${b.mm2} mm² flexible copper`, basis: `${Math.round(b.currentA)} A × 1.25 = ${Math.round(b.needA)} A; ${b.mccbA} A DC breaker` });
  }
  rows.push({ circuit: 'Inverter GRID and LOAD ports', wire: `${ac.mm2} mm² THHN`, basis: `${ac.breakerA} A breakers (${round1(ac.currentA)} A × 1.25)` });
  rows.push({ circuit: 'Equipment grounding (PV, inverter, SPDs)', wire: `${Math.max(8, egcMm2(ac.breakerA))} mm² THHN green`, basis: `PEC Table 2.50.6.13 for a ${ac.breakerA} A breaker` });
  if (o.batteryCount > 0) {
    const b = batteryProtection(o.inverter, o.battery, o.batteryCount);
    rows.push({ circuit: 'Battery equipment grounding', wire: `${egcMm2(b.mccbA)} mm² THHN green`, basis: `PEC Table 2.50.6.13 for the ${b.mccbA} A battery breaker` });
  }
  rows.push({ circuit: 'Grounding electrode (rods)', wire: '22 mm² bare copper', basis: '< 5 ohms target' });
  return rows;
}
