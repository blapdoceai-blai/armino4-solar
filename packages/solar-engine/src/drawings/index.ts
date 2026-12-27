/**
 * Phase 2, module 7: the permit drawing set (doc 05, sheets E-1 to E-7), drawn from one saved design
 * option. Pure functions: each sheet is an A4-landscape SVG string in millimetres, so the web app can
 * preview it and print the set to PDF, and a server can render the same SVGs later.
 *
 * Modelled on Billy's hand-made Rev B set (drawings/rev-B-24p-carport, 2026-11-29). Every number comes
 * from the engine: strings and MPPTs (doc 02 §4), protection at 125 % of the datasheet currents
 * (PEC 2017 Art. 6.90, Billy 2026-11-30), wire sizes in THHN / PV1-F mm², and the safety checks.
 * Every sheet carries the PEE seal box and the disclaimer (project instructions, rule 3).
 */
import { utilityShort } from '../utilities.js';
import { backupLoadKwOf } from '../backup.js';
import { acProtection, batteryProtection, egcMm2, rccbRatingA, stringFuseA, transferSwitch } from '../bom-builder.js';
import { PV_CABLE_MM2 } from '../protection-sizes.js';

export { egcMm2, PV_CABLE_MM2 };
import { rowsFromArrays } from '../mounting.js';
import { panelLabel } from '../production.js';
import { PEE_DISCLAIMER } from '../quote.js';
import type { DesignOption } from '../sizing.js';
import { designDcLimitV, mpptLimits, stringVmpHot, stringVocCold, summariseMppts } from '../strings.js';
import type { BatterySpec, CheckResult, PanelSpec, StringDef, SupplyPhase, SurfaceType } from '../types.js';
import { COLORS, mm2, mpptColor, mpptLetter, n0, n1, PAGE_H, PAGE_W, Svg, wrap } from './svg.js';

export { PAGE_W, PAGE_H } from './svg.js';

export interface DrawingProject {
  clientName: string;
  siteAddress?: string | null;
  /** Installer company, shown as "Prepared by". */
  companyName?: string | null;
  /** Installer logo (https or data: URL, PNG/JPEG), printed at the top right of every sheet. */
  logoUrl?: string | null;
  /** Revision letter, e.g. "A". */
  revision: string;
  /** Issue date, YYYY-MM-DD. */
  date: string;
}

/** One-way cable lengths used for the voltage-drop table (E-7). Estimates until measured on site. */
export interface RunLengths {
  /** PV string, panels to inverter, m. Same default as the purchasing list (doc 04: ≈ 25 m). */
  pvStringM: number;
  /** Battery busbar / breaker to inverter, m. */
  batteryM: number;
  /** Inverter GRID and BACK-UP ports to the panels, m. */
  acM: number;
}

export const DEFAULT_RUNS: RunLengths = { pvStringM: 25, batteryM: 1.5, acM: 10 };

export interface DrawingSurface {
  id: string;
  name: string;
  type: SurfaceType;
  direction?: string;
  /** Panels per mounting row (Phase 1 lite layout). Default 7. */
  panelsPerRow?: number;
}

export interface DrawingSetInput {
  option: DesignOption;
  panel: PanelSpec;
  /** The option's battery model (absent or batteryCount 0: no battery sheet content). */
  battery?: BatterySpec;
  surfaces: DrawingSurface[];
  supplyPhase: SupplyPhase;
  project: DrawingProject;
  runs?: Partial<RunLengths>;
  /** Engineer overrides on red checks, by check code. Red checks without one mark every sheet "not for permit". */
  overrides?: Record<string, { by: string; reason: string }>;
}

export interface DrawingSheet {
  /** E-1 … E-7 (doc 05). */
  number: string;
  title: string;
  /** Complete <svg> element, 297 × 210 mm. */
  svg: string;
}

export const SHEET_TITLES: { number: string; title: string }[] = [
  { number: 'E-1', title: 'General notes, legend and equipment' },
  { number: 'E-2', title: 'Site plan and panel layout' },
  { number: 'E-3', title: 'PV string wiring diagram' },
  { number: 'E-4', title: 'Battery wiring diagram' },
  { number: 'E-5', title: 'AC single-line diagram' },
  { number: 'E-6', title: 'Earthing diagram' },
  { number: 'E-7', title: 'Load schedule, wire sizing and voltage drop' },
];


/** Flexible copper battery cable for `needA` (same table as the purchasing list), mm². */
const BATTERY_CABLE: [number, number][] = [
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
export function batteryCableFor(needA: number): { mm2: number; ampacityA: number } {
  const c = BATTERY_CABLE.find(([, a]) => a >= needA - 1e-9) ?? BATTERY_CABLE[BATTERY_CABLE.length - 1]!;
  return { mm2: c[0], ampacityA: c[1] };
}

/** Copper resistivity at 75 °C, Ω·mm²/m (0.01724 × (1 + 0.00393 × 55)). */
export const RHO_CU_75 = 0.021;

/** Voltage drop in % for a circuit: 2-wire DC / single-phase, or √3 for three-phase line-to-line. */
export function voltageDropPct(lengthM: number, currentA: number, areaMm2: number, voltageV: number, threePhase = false): number {
  const k = threePhase ? Math.sqrt(3) : 2;
  return ((k * lengthM * currentA * RHO_CU_75) / areaMm2 / voltageV) * 100;
}

/** DC surge protector voltage class for the string's cold Voc (Ucpv ≥ 1.2 × Voc). */
export function dcSpdClassV(vocColdV: number): number {
  const need = 1.2 * vocColdV;
  return [600, 800, 1000, 1500].find((v) => v >= need) ?? 1500;
}

/** PV1-F / H1Z2Z2-K 6 mm² single core in free air at 60 °C (typical cable datasheet), A. */
const PV_CABLE_A = 70;

/** Labelled strings: MPPT letter + order on that MPPT (A1, A2 on MPPT 1; B1 on MPPT 2). */
export interface NamedString extends StringDef {
  name: string;
  surfaceName: string;
  vocStcV: number;
  vocColdV: number;
  vmpHotV: number;
  vmpStcV: number;
  /** Other strings sharing the same input (paralleled in the DC box). */
  parallel: number;
}

export function namedStrings(input: Pick<DrawingSetInput, 'option' | 'panel' | 'surfaces'>): NamedString[] {
  const { option, panel, surfaces } = input;
  const a = option.assumptions;
  const sorted = [...option.strings].sort((x, y) => x.mppt - y.mppt || x.input - y.input);
  const count: Record<number, number> = {};
  return sorted.map((s) => {
    count[s.mppt] = (count[s.mppt] ?? 0) + 1;
    return {
      ...s,
      name: `${mpptLetter(s.mppt)}${count[s.mppt]}`,
      surfaceName: surfaces.find((x) => x.id === s.surfaceId)?.name ?? 'Surface',
      vocStcV: s.series * panel.vocV,
      vocColdV: stringVocCold(s.series, panel, a),
      vmpHotV: stringVmpHot(s.series, panel, a),
      vmpStcV: s.series * panel.vmpV,
      parallel: sorted.filter((t) => t.mppt === s.mppt && t.input === s.input).length,
    };
  });
}

interface Ctx {
  i: DrawingSetInput;
  runs: RunLengths;
  strings: NamedString[];
  blocking: CheckResult[];
  hasBattery: boolean;
  three: boolean;
  summary: string;
  total: number;
  /** The client's utility, short name (2026-12-07; Meralco when not set). */
  du: string;
}

function context(i: DrawingSetInput): Ctx {
  const o = i.option;
  const strings = namedStrings(i);
  const blocking = o.checks.filter((c) => c.status === 'fail' && !i.overrides?.[c.code]);
  const hasBattery = !!i.battery && o.batteryCount > 0 && !!o.inverter.batteryClass;
  const three = i.supplyPhase === 'three' || o.inverter.phase === 'three';
  const kWp = o.production.kWp;
  const summary =
    `Hybrid solar PV${hasBattery ? ' + battery' : ''} · ${o.production.panels} × ${panelLabel(i.panel)} (${n1(kWp)} kWp) · ${o.inverter.model}` +
    (hasBattery ? ` · ${o.batteryCount} × ${i.battery!.model}` : '') +
    ` · ${three ? 'three-phase 400 V' : 'single-phase 230 V'}`;
  return { i, runs: { ...DEFAULT_RUNS, ...i.runs }, strings, blocking, hasBattery, three, summary, total: SHEET_TITLES.length, du: utilityShort(o.assumptions) };
}

/** Drawing area (left of the notes column, above the title block). */
const AREA = { x: 8, y: 23, w: 200, h: 148 };
const NOTES = { x: 213, y: 26, w: 77 };
const TB_Y = 173;

function frame(c: Ctx, idx: number, subtitle: string): Svg {
  const { number, title } = SHEET_TITLES[idx]!;
  const s = new Svg();
  s.rect(0, 0, PAGE_W, PAGE_H, { fill: '#fff', stroke: 'none' });
  s.rect(5, 5, 287, 200, { width: 0.5 });
  s.text(8, 12.5, title, { size: 5, weight: 'bold' });
  s.para(8, 17, 190, subtitle, { size: 2.4, fill: COLORS.muted });
  s.line(5, 20, 292, 20, { width: 0.35 });
  s.line(210, 20, 210, TB_Y, { width: 0.25 });
  if (c.blocking.length) {
    s.rect(200, 7, 90, 11, { fill: '#fdecea', stroke: COLORS.disclaimer, width: 0.4 });
    s.text(245, 11.2, 'NOT FOR PERMIT: red safety checks open', { size: 2.4, anchor: 'middle', weight: 'bold', fill: COLORS.disclaimer });
    s.text(245, 15, wrap(c.blocking.map((b) => b.code).join(', '), 85, 1.9)[0]!, { size: 1.9, anchor: 'middle', fill: COLORS.disclaimer });
  }

  // Installer logo, top right (left of the red-checks banner when that shows).
  const p = c.i.project;
  if (p.logoUrl && /^(https:|data:image\/(png|jpeg);)/.test(p.logoUrl)) s.image(c.blocking.length ? 160 : 250, 6.5, 38, 12, p.logoUrl);

  // Title block
  s.line(5, TB_Y, 292, TB_Y, { width: 0.5 });
  const label = (x: number, t: string) => s.text(x, TB_Y + 3.3, t, { size: 1.7, fill: COLORS.muted });
  label(7, 'PROJECT');
  s.text(7, TB_Y + 7, p.clientName || 'Untitled project', { size: 2.8, weight: 'bold' });
  s.text(7, TB_Y + 10.5, p.siteAddress?.trim() ? p.siteAddress : 'Site address: ________________________________', { size: 2.1 });
  s.lines(7, TB_Y + 14, wrap(c.summary, 128, 1.9).slice(0, 3), { size: 1.9 }, 1.25);
  if (p.companyName) s.text(7, TB_Y + 23.6, `Prepared by ${p.companyName} · ARMINO4 Solar Edition`, { size: 1.9, fill: COLORS.muted });
  s.text(7, TB_Y + 27.8, PEE_DISCLAIMER, { size: 2.2, weight: 'bold', fill: COLORS.disclaimer });

  s.line(138, TB_Y, 138, 205);
  label(140, 'SHEET TITLE');
  s.lines(140, TB_Y + 7.5, wrap(title, 42, 2.6), { size: 2.6, weight: 'bold' });

  s.line(183, TB_Y, 183, 205);
  label(185, 'SHEET · REV · DATE');
  s.text(185, TB_Y + 9, number, { size: 4.2, weight: 'bold' });
  s.text(185, TB_Y + 14.5, `Rev ${p.revision}`, { size: 2.4 });
  s.text(185, TB_Y + 18.5, p.date, { size: 2.4 });

  s.line(208, TB_Y, 208, 205);
  label(210, 'PAGE');
  s.text(210, TB_Y + 9, `${idx + 1} of ${c.total}`, { size: 3 });

  s.line(226, TB_Y, 226, 205);
  label(228, 'PEE SEAL');
  s.rect(228, TB_Y + 4.5, 25, 25, { stroke: '#999', dash: '1 0.8' });
  label(256, 'SIGNATURE / NAME');
  const sig = (y: number, t: string) => {
    s.line(256, y, 290, y, { stroke: '#999' });
    s.text(256, y + 2.2, t, { size: 1.6, fill: COLORS.muted });
  };
  sig(TB_Y + 10.5, 'Signature over printed name (PEE)');
  sig(TB_Y + 17, 'PRC Reg. No. · validity');
  sig(TB_Y + 23.5, 'PTR No. · date · place');
  s.text(256, TB_Y + 30, 'Date signed: ____________', { size: 1.6, fill: COLORS.muted });
  return s;
}

function notes(s: Svg, y: number, heading: string, items: string[], opts: { numbered?: boolean; highlight?: boolean } = {}): number {
  s.text(NOTES.x, y, heading, { size: 2.6, weight: 'bold' });
  y += 3.6;
  items.forEach((t, k) => {
    const prefix = opts.numbered ? `${k + 1}. ` : '• ';
    const ls = wrap(t, NOTES.w - 4, 2.05);
    if (opts.highlight) s.rect(NOTES.x - 0.5, y - 2.1, NOTES.w + 0.5, ls.length * 2.65 + 0.6, { fill: COLORS.hold, stroke: 'none' });
    s.text(NOTES.x, y, prefix, { size: 2.05 });
    y = s.lines(NOTES.x + 3.2, y, ls, { size: 2.05 }, 1.28) + 0.7;
  });
  return y + 2.2;
}

type LegendItem = { color: string; dash?: string; label: string; width?: number };

/** Legend in two columns; `y` is the baseline of the last row when `fromBottom` is set. */
function legend(s: Svg, x: number, y: number, items: LegendItem[], fromBottom = false) {
  if (fromBottom) y -= (Math.ceil(items.length / 2) - 1) * 4;
  items.forEach((it, k) => {
    const cx = x + (k % 2) * 48;
    const cy = y + Math.floor(k / 2) * 4;
    s.line(cx, cy - 0.7, cx + 9, cy - 0.7, { stroke: it.color, dash: it.dash, width: it.width ?? 0.5 });
    s.text(cx + 11, cy, it.label, { size: 1.9 });
  });
}

/** Wrapped-cell table; returns the y below it. */
function table(s: Svg, x: number, y: number, widths: number[], rows: string[][], size = 1.9): number {
  const lead = 1.28;
  rows.forEach((r, ri) => {
    const cells = r.map((t, ci) => wrap(t, widths[ci]! - 2, size));
    const h = Math.max(...cells.map((c) => c.length)) * size * lead + 1.6;
    let cx = x;
    cells.forEach((ls, ci) => {
      s.rect(cx, y, widths[ci]!, h, { fill: ri === 0 ? '#eee' : '#fff', stroke: '#888', width: 0.2 });
      s.lines(cx + 1, y + size + 0.4, ls, { size, weight: ri === 0 ? 'bold' : 'normal' }, lead);
      cx += widths[ci]!;
    });
    y += h;
  });
  return y;
}

const surfaceName = (c: Ctx, id: string) => c.i.surfaces.find((x) => x.id === id)?.name ?? 'Surface';

// ---------------------------------------------------------------- E-1
function sheetGeneral(c: Ctx): string {
  const { option: o, panel: pv, battery } = c.i;
  const s = frame(c, 0, 'PEC 2017 · ratings from the datasheets · every number shows the assumption behind it');
  const ac = acProtection(o.inverter);
  const bp = c.hasBattery ? batteryProtection(o.inverter, battery, o.batteryCount) : null;

  s.text(AREA.x, AREA.y + 3, 'Design summary', { size: 2.8, weight: 'bold' });
  let y = table(s, AREA.x, AREA.y + 5, [42, 56], [
    ['Item', 'Value'],
    ['PV array', `${o.production.panels} panels · ${n1(o.production.kWp)} kWp`],
    ['Inverter', `${o.inverter.acKw} kW AC · ${o.inverter.phase}-phase`],
    ['PV / inverter ratio', `${(o.production.kWp / o.inverter.acKw).toFixed(2)} (max ${n1(o.inverter.maxPvKwp)} kWp)`],
    ['Battery', c.hasBattery ? `${o.batteryCount} × ${battery!.kwh} kWh = ${n1(o.batteryCount * battery!.kwh)} kWh` : 'none'],
    ['Strings', `${c.strings.length} on ${new Set(c.strings.map((x) => x.mppt)).size} MPPT(s)`],
    ['Production (est.)', `${n1(o.production.dailyKwh)} kWh/day · ${n0(o.production.monthlyKwh)} kWh/month`],
    ['Bill offset (option)', `${Math.round(o.offset * 100)} %`],
    ['Supply', c.three ? 'Three-phase 400/230 V, 60 Hz' : 'Single-phase 230 V, 60 Hz'],
  ]);

  s.text(AREA.x + 104, AREA.y + 3, 'Assumptions behind the numbers', { size: 2.8, weight: 'bold' });
  const a = o.assumptions;
  table(s, AREA.x + 104, AREA.y + 5, [52, 44], [
    ['Assumption', 'Value'],
    ['Peak sun hours × derating', `${a.peakSunHours} h × ${a.derating}`],
    ['Cold Voc factor', `× ${a.coldVocFactor}`],
    ['Hot cell temperature', `${a.hotCellTempC} °C`],
    ['MPPT minimum margin', `${Math.round(a.mpptMinMargin * 100)} %`],
    ['Backup (essential) load', `${backupLoadKwOf(a)} kW`],
    ['Protection sizing', '125 % of datasheet current'],
    ['PV run / battery / AC run', `${c.runs.pvStringM} m / ${c.runs.batteryM} m / ${c.runs.acM} m`],
  ]);

  y += 6;
  s.text(AREA.x, y, 'Equipment schedule', { size: 2.8, weight: 'bold' });
  const rows: string[][] = [
    ['Item', 'Make and model', 'Qty', 'Ratings (datasheet)'],
    [
      'PV module',
      panelLabel(pv),
      String(o.production.panels),
      `Pmax ${pv.watts} W · Voc ${pv.vocV} V · Vmp ${pv.vmpV} V · Isc ${pv.iscA} A · Imp ${pv.impA} A · ${n0(pv.lengthMm)} × ${n0(pv.widthMm)} mm${pv.tier1 ? ' · BNEF Tier 1' : ''}`,
    ],
    [
      'Inverter',
      o.inverter.model,
      '1',
      `${o.inverter.acKw} kW · ${o.inverter.mpptCount} MPPT · ${o.inverter.mpptRangeV[0]}–${o.inverter.mpptRangeV[1]} V MPPT · ${o.inverter.maxDcV} V max DC · AC ${n1(ac.currentA)} A max${
        o.inverter.batteryClass ? ` · ${o.inverter.batteryClass} battery` : ' · grid-tie'
      }${o.inverter.specsUnverified ? ' · SPECS UNVERIFIED' : ''}`,
    ],
  ];
  if (c.hasBattery)
    rows.push([
      'Battery',
      battery!.model,
      String(o.batteryCount),
      `${battery!.nominalV} V · ${battery!.ah} Ah · ${battery!.kwh} kWh${battery!.ip ? ` · ${battery!.ip}` : ''}${battery!.maxDischargeA ? ` · ${battery!.maxDischargeA} A max discharge` : ''}`,
    ]);
  rows.push(['AC protection', `MCB ${ac.breakerA} A ${c.three ? '4P' : '2P'}, curve C, 10 kA`, '2', 'Grid port and load (back-up) port']);
  if (bp) rows.push(['DC protection', `DC MCCB ${bp.mccbA} A 2P + Class T ${bp.fuseA} A per battery`, `${1 + o.batteryCount}`, `Battery circuit ${n0(bp.currentA)} A × 1.25 = ${n0(bp.needA)} A`]);
  y = table(s, AREA.x, y + 2, [24, 62, 10, 104], rows);

  y += 6;
  s.text(AREA.x, y, 'Legend', { size: 2.8, weight: 'bold' });
  legend(s, AREA.x, y + 5, [
    { color: COLORS.pos, label: 'DC positive (+)' },
    { color: COLORS.neg, label: 'DC negative (−)' },
    { color: COLORS.ac, label: 'AC circuit (L + N + PE)' },
    { color: COLORS.earth, label: 'Equipment earth (green)' },
    { color: COLORS.comms, dash: '1.2 0.8', label: 'Communication / metering' },
    { color: COLORS.electrode, label: 'Grounding electrode conductor', width: 0.8 },
  ]);
  s.text(AREA.x + 104, y, 'Sheet index', { size: 2.8, weight: 'bold' });
  SHEET_TITLES.forEach((t, k) => s.text(AREA.x + 104, y + 5 + k * 3, `${t.number}   ${t.title}`, { size: 2 }));

  let ny = notes(s, NOTES.y, 'General notes', [
    'All work per the Philippine Electrical Code (PEC 2017) Part 1, including Art. 6.90 (solar photovoltaic systems), and the manufacturers’ installation manuals.',
    'Conductors copper. AC: THHN/THWN-2, 75 °C terminals. DC strings: PV1-F / H1Z2Z2-K 6 mm², UV-rated, red (+) and black (−).',
    'Overcurrent devices and conductors sized at 125 % of the maximum continuous current from the datasheets; next standard size up.',
    'Equipment grounding conductors per PEC Table 2.50.6.13. The inverter is transformerless: do not earth PV+ or PV−.',
    'Single system earth: all electrodes bonded to the existing service electrode (E-6). Target < 5 Ω.',
    'Label every panel board "DUAL POWER SOURCE" with a breaker schedule; label DC boxes "PV DC — live in daylight".',
    `Interconnection with ${c.du} (net-metering or zero-export) per the DU application; no export until approved.`,
    'Roof, wall and carport structures checked by a licensed civil/structural engineer for dead load and typhoon wind uplift (NSCP 2015).',
    'Field-verify all lengths, roof dimensions, shading and the existing main breaker and busbar ratings before installation.',
  ], { numbered: true });
  const open = o.checks.filter((x) => x.status !== 'pass');
  if (open.length)
    notes(
      s,
      ny,
      'Open safety-check items',
      open.slice(0, 8).map((x) => `${x.status === 'fail' ? (c.i.overrides?.[x.code] ? 'RED, overridden by ' + c.i.overrides[x.code]!.by : 'RED') : 'AMBER'} ${x.code}: ${x.message}`),
      { highlight: true },
    );
  return wrapSvg(s);
}

// ---------------------------------------------------------------- E-2
function sheetLayout(c: Ctx): string {
  const { option: o, panel: pv } = c.i;
  const s = frame(c, 1, `${o.production.panels} × ${panelLabel(pv)} = ${n1(o.production.kWp)} kWp · plan view, schematic · panel rows as entered on the project screen`);
  const GAP = 20;
  const EDGE = 300;
  const arrays = o.arrays.filter((a) => a.panels > 0);
  // Strings fill each surface's panels in order.
  const plans = arrays.map((a) => {
    const surf = c.i.surfaces.find((x) => x.id === a.surfaceId);
    const rows = rowsFromArrays([a], surf?.panelsPerRow ?? 7);
    const across = Math.max(...rows.map((r) => r.panels));
    const wMm = across * pv.widthMm + (across - 1) * GAP + 2 * EDGE;
    const hMm = rows.length * pv.lengthMm + (rows.length - 1) * GAP + 2 * EDGE;
    const labels: { name: string; mppt: number }[] = [];
    for (const st of c.strings.filter((x) => x.surfaceId === a.surfaceId)) for (let k = 1; k <= st.series; k++) labels.push({ name: `${st.name}-${k}`, mppt: st.mppt });
    return { a, surf, rows, wMm, hMm, labels };
  });
  const cols = Math.min(3, Math.max(1, plans.length));
  const gridRows = Math.ceil(plans.length / cols);
  const cellW = AREA.w / cols;
  const cellH = (AREA.h - 16) / Math.max(1, gridRows);
  const scale = Math.min(...plans.map((p) => Math.min((cellW - 12) / p.wMm, (cellH - 16) / p.hMm)), 0.012);

  plans.forEach((p, k) => {
    const cx = AREA.x + (k % cols) * cellW;
    const cy = AREA.y + Math.floor(k / cols) * cellH;
    const strs = c.strings.filter((x) => x.surfaceId === p.a.surfaceId);
    s.text(cx, cy + 4, `${p.surf?.name ?? 'Surface'} · ${p.a.panels} panels · ${strs.map((x) => x.name).join(' + ') || 'not strung'}${strs.length ? ` → MPPT ${[...new Set(strs.map((x) => x.mppt))].join(', ')}` : ''}`, {
      size: 2.1,
      weight: 'bold',
    });
    const meta = [p.surf?.type ?? '', p.surf?.direction && p.surf.direction !== 'unknown' ? `faces ${p.surf.direction}` : 'direction TBC'].filter(Boolean).join(' · ');
    s.text(cx, cy + 7, meta, { size: 1.8, fill: COLORS.muted });
    const ox = cx + 6;
    const oy = cy + 9;
    s.rect(ox, oy, p.wMm * scale, p.hMm * scale, { fill: '#f4f4f4', stroke: '#444', width: 0.3 });
    let idx = 0;
    p.rows.forEach((r, ri) => {
      for (let j = 0; j < r.panels; j++) {
        const x = ox + (EDGE + j * (pv.widthMm + GAP)) * scale;
        const y = oy + (EDGE + ri * (pv.lengthMm + GAP)) * scale;
        const lab = p.labels[idx++];
        const col = lab ? mpptColor(lab.mppt) : { fill: '#fff', stroke: '#999' };
        s.rect(x, y, pv.widthMm * scale, pv.lengthMm * scale, { fill: col.fill, stroke: col.stroke, width: 0.25 });
        const fs = Math.min(1.7, (pv.widthMm * scale) / 3.2);
        s.text(x + (pv.widthMm * scale) / 2, y + (pv.lengthMm * scale) / 2 + fs / 3, lab?.name ?? '—', { size: fs, anchor: 'middle' });
      }
    });
    // Dimensions
    const w = p.wMm * scale;
    const h = p.hMm * scale;
    s.line(ox, oy + h + 2, ox + w, oy + h + 2, { stroke: COLORS.muted, width: 0.2 });
    s.text(ox + w / 2, oy + h + 4.6, `${n0(p.wMm)}`, { size: 1.8, anchor: 'middle', fill: COLORS.muted });
    s.line(ox - 2, oy, ox - 2, oy + h, { stroke: COLORS.muted, width: 0.2 });
    s.raw(`<text x="${ox - 3}" y="${oy + h / 2}" font-size="1.8" fill="${COLORS.muted}" text-anchor="middle" transform="rotate(-90 ${ox - 3} ${oy + h / 2})">${n0(p.hMm)}</text>`);
  });
  for (const u of o.unstrung.filter((x) => x.panels > 0)) s.text(AREA.x, AREA.y + AREA.h - 10, `Not strung: ${u.panels} panel(s) on ${surfaceName(c, u.surfaceId)}`, { size: 2, fill: COLORS.disclaimer });

  // Scale bar (5 m)
  const bar = 5000 * scale;
  const by = AREA.y + AREA.h - 4;
  s.rect(AREA.x, by - 1.2, bar / 2, 1.2, { fill: '#000', stroke: '#000', width: 0.2 });
  s.rect(AREA.x + bar / 2, by - 1.2, bar / 2, 1.2, { fill: '#fff', stroke: '#000', width: 0.2 });
  s.text(AREA.x, by + 2.4, '0', { size: 1.8 });
  s.text(AREA.x + bar, by + 2.4, '5 m', { size: 1.8, anchor: 'middle' });
  s.text(AREA.x + bar + 6, by, `Scale 1:${n0(1 / scale)} on A4 · dimensions in mm = minimum clear area (panels + ${GAP} mm gaps + ${EDGE} mm edge clearance)`, { size: 1.9, fill: COLORS.muted });

  const mppts = [...new Set(c.strings.map((x) => x.mppt))];
  legend(
    s,
    AREA.x + 120,
    AREA.y + AREA.h - 12,
    mppts.map((m) => ({ color: mpptColor(m).stroke, label: `MPPT ${m} (strings ${mpptLetter(m)}…)`, width: 1.5 })),
  );

  let y = notes(s, NOTES.y, 'Panel', [
    `${panelLabel(pv)}: ${n0(pv.lengthMm)} × ${n0(pv.widthMm)} mm, drawn in portrait rows.`,
    `Label A1-3 = string A1, panel 3 in series. Colour = MPPT.`,
  ]);
  y = notes(s, y, 'Energy (assumptions)', [
    `${o.production.panels} × ${pv.watts / 1000} kWp × ${o.assumptions.peakSunHours} h × ${o.assumptions.derating} ≈ ${n1(o.production.dailyKwh)} kWh/day (orientation factors applied per surface).`,
  ]);
  notes(s, y, 'Check on site', [
    'Actual slope length, purlin spacing and roof direction.',
    'Shading from parapets, tanks, trees and neighbours (9 am–3 pm).',
    'Carport or wall frames: structural engineer’s check and building permit; keep ≥ 2.1 m clear height under bifacial panels.',
    'Strings of different surfaces on one MPPT must be the same length (E-3).',
  ], { numbered: true });
  return wrapSvg(s);
}

// ---------------------------------------------------------------- E-3
function sheetStrings(c: Ctx): string {
  const { option: o, panel: pv } = c.i;
  const inv = o.inverter;
  const a = o.assumptions;
  const s = frame(
    c,
    2,
    `${o.production.panels} × ${panelLabel(pv)} · ${c.strings.length} strings · ` +
      [...new Set(c.strings.map((x) => x.mppt))].map((m) => `${[...new Set(c.strings.filter((x) => x.mppt === m).map((x) => x.surfaceName))].join(' + ')} → MPPT ${m}`).join(', '),
  );
  const n = c.strings.length;
  const rowH = Math.min(30, (AREA.h - 10) / Math.max(1, n));
  const maxShown = 12;
  const pw = 8;
  const pg = 1.6;
  const fuse = stringFuseA(pv);
  const maxVoc = Math.max(0, ...c.strings.map((x) => x.vocColdV));
  const spd = dcSpdClassV(maxVoc);
  const boxX = 150;
  const invX = 176;
  const mppts = summariseMppts(o.strings, pv, a);

  c.strings.forEach((st, k) => {
    const y0 = AREA.y + 2 + k * rowH;
    s.text(AREA.x, y0 + 2.4, `String ${st.name} · ${st.surfaceName}`, { size: 2.2, weight: 'bold' });
    s.text(AREA.x + 40, y0 + 2.4, `${st.series} in series · Voc ${n0(st.vocStcV)} V (cold ${n0(st.vocColdV)} V) · Vmp ${n0(st.vmpStcV)} V (hot ${n0(st.vmpHotV)} V) · Isc ${pv.iscA} A`, {
      size: 1.9,
      fill: COLORS.muted,
    });
    const py = y0 + 4.5;
    const ph = Math.min(7, rowH - 11);
    const show = st.series <= maxShown ? [...Array(st.series).keys()].map((x) => x + 1) : [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, -1, st.series];
    show.forEach((num, j) => {
      const x = AREA.x + j * (pw + pg);
      if (num === -1) {
        s.text(x + pw / 2, py + ph / 2 + 0.8, '…', { size: 3, anchor: 'middle' });
        return;
      }
      s.rect(x, py, pw, ph, { fill: mpptColor(st.mppt).fill, stroke: '#333', width: 0.25 });
      s.text(x + pw / 2, py + ph / 2 + 0.7, String(num), { size: 2, anchor: 'middle' });
      if (j > 0) s.line(x - pg, py + ph + 1.2, x, py + ph + 1.2, { stroke: '#666', width: 0.2 });
    });
    const endX = AREA.x + show.length * (pw + pg) - pg;
    const yp = py + ph + 3;
    const yn = py + ph + 5.4;
    // + from the first panel, − from the last
    s.path([[AREA.x, py + ph / 2], [AREA.x - 1.5, py + ph / 2], [AREA.x - 1.5, yp], [boxX, yp]], { stroke: COLORS.pos, width: 0.45 });
    s.path([[endX, py + ph / 2], [endX + 1.5, py + ph / 2], [endX + 1.5, yn], [boxX, yn]], { stroke: COLORS.neg, width: 0.45 });
    s.text(endX + 4, yp - 0.6, `PV1-F ${PV_CABLE_MM2} mm² +`, { size: 1.7, fill: COLORS.pos });
    s.text(endX + 4, yn + 2.2, `PV1-F ${PV_CABLE_MM2} mm² −`, { size: 1.7 });
    // In the DC box: gPV fuses on + and − of every string (as on the materials list), isolator, then to the inverter
    let x = boxX + 2;
    if (fuse) {
      s.rect(x, yp - 1, 4, 2, { fill: '#fff' });
      s.rect(x, yn - 1, 4, 2, { fill: '#fff' });
      s.text(x + 2, yn + 3, `gPV ${fuse} A`, { size: 1.5, anchor: 'middle' });
      x += 5;
    }
    s.line(boxX, yp, x, yp, { stroke: COLORS.pos, width: 0.45 });
    s.line(boxX, yn, x, yn, { stroke: COLORS.neg, width: 0.45 });
    s.rect(x, yp - 1.6, 6, yn - yp + 3.2, { fill: '#fff' });
    s.text(x + 3, (yp + yn) / 2 + 0.6, 'ISO', { size: 1.6, anchor: 'middle' });
    s.line(x + 6, yp, invX, yp, { stroke: COLORS.pos, width: 0.45 });
    s.line(x + 6, yn, invX, yn, { stroke: COLORS.neg, width: 0.45 });
    s.text(invX - 1, yp - 0.6, `PV${mppts.findIndex((m) => m.mppt === st.mppt) >= 0 ? `${st.mppt}.${st.input}` : ''}`, { size: 1.7, anchor: 'end', weight: 'bold' });
  });

  // DC boxes, one per MPPT, with SPD
  for (const m of mppts) {
    const ks = c.strings.map((x, k) => (x.mppt === m.mppt ? k : -1)).filter((k) => k >= 0);
    const top = AREA.y + 2 + ks[0]! * rowH + 2.5;
    const bottom = AREA.y + 2 + ks[ks.length - 1]! * rowH + rowH - 2;
    s.rect(boxX - 2, top, 22, bottom - top, { stroke: mpptColor(m.mppt).stroke, dash: '1.5 1', width: 0.35 });
    s.text(boxX + 9, top + 2.6, `DC box ${mpptLetter(m.mppt)} (MPPT ${m.mppt})`, { size: 1.7, anchor: 'middle', weight: 'bold' });
    s.box(boxX + 12, bottom - 6, 7, 4, [`SPD T2`], {}, 1.4);
    s.earth(boxX + 15.5, bottom - 2, COLORS.earth);
  }

  // Inverter
  const limit = designDcLimitV(inv);
  const invTop = AREA.y + 4;
  const invH = Math.max(60, n * rowH - 8);
  s.rect(invX, invTop, 31, invH, { fill: '#fff8e1', stroke: '#8d6e00', width: 0.4 });
  const invLines = [
    ...wrap(inv.model, 29, 2),
    '',
    `${inv.mpptCount} MPPT · ${inv.mpptRangeV[0]}–${inv.mpptRangeV[1]} V`,
    `${limit < inv.maxDcV ? `${limit} V standby · ` : ''}${inv.maxDcV} V max DC`,
    ...[...Array(inv.mpptCount).keys()].map((k) => {
      const l = mpptLimits(inv, k + 1);
      return `MPPT ${k + 1}: ${l.inputs} in · ${l.maxInputCurrentA} A / ${l.maxIscA} A Isc`;
    }),
    inv.maxInputCurrentPerInputA ? `${inv.maxInputCurrentPerInputA} A per string input` : '',
    `max PV ${n1(inv.maxPvKwp)} kWp`,
    inv.specsUnverified ? 'SPECS UNVERIFIED' : '',
  ].filter((x, k, arr) => x !== '' || (k > 0 && arr[k - 1] !== ''));
  invLines.forEach((t, k) => s.text(invX + 15.5, invTop + 4 + k * 2.6, t, { size: k < 2 ? 1.9 : 1.7, anchor: 'middle', weight: k === 0 ? 'bold' : 'normal' }));
  s.earth(invX + 15.5, invTop + invH, COLORS.earth);

  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.pos, label: 'positive (+)' },
    { color: COLORS.neg, label: 'negative (−)' },
  ], true);

  const ratio = o.production.kWp / inv.acKw;
  const checkLines = mppts.flatMap((m) => {
    const lim = mpptLimits(inv, m.mppt);
    const maxIn = Math.max(...m.perInput.map((p) => p.impA));
    return [
      `MPPT ${m.mppt}: cold Voc ${n0(m.vocColdV)} V ≤ ${limit} V ${m.vocColdV <= limit ? '✓' : '✗'} · hot Vmp ${n0(m.vmpHotV)} V ≥ ${inv.mpptRangeV[0]} V ${m.vmpHotV >= inv.mpptRangeV[0] ? '✓' : '✗'}`,
      `MPPT ${m.mppt}: Imp ${n1(m.impTotalA)} A ≤ ${lim.maxInputCurrentA} A, Isc ${n1(m.iscTotalA)} A ≤ ${lim.maxIscA} A${inv.maxInputCurrentPerInputA ? `, ${n1(maxIn)} A per input ≤ ${inv.maxInputCurrentPerInputA} A` : ''}`,
    ];
  });
  let y = notes(s, NOTES.y, 'Safety checks (doc 02 §4)', [
    `Cold Voc = series × ${pv.vocV} V × ${a.coldVocFactor}; hot Vmp at ${a.hotCellTempC} °C cell.`,
    ...checkLines,
    `PV / inverter: ${n1(o.production.kWp)} kWp ÷ ${inv.acKw} kW = ${ratio.toFixed(2)} (max ${n1(inv.maxPvKwp)} kWp).`,
  ], { numbered: true });
  const paralleled = c.strings.some((x) => x.parallel > 1);
  y = notes(s, y, 'Protection', [
    fuse
      ? `gPV string fuse ${fuse} A, 1000 V DC, in + and − of every string${paralleled ? ' (required: strings are paralleled)' : ''} (≥ 1.56 × Isc = ${n1(1.56 * pv.iscA)} A${pv.maxSeriesFuseA ? `, ≤ ${pv.maxSeriesFuseA} A panel max series fuse` : ''}).`
      : `gPV string fuse in + and − of every string: no standard size between 1.56 × Isc = ${n1(1.56 * pv.iscA)} A and the panel's max series fuse; check the datasheet.`,
    `DC isolator per string, ≥ 1000 V DC, ≥ 32 A, lockable.`,
    `DC SPD Type 2 per MPPT, Ucpv ≥ 1.2 × ${n0(maxVoc)} = ${n0(1.2 * maxVoc)} V → ${spd} V DC class. Earth lead < 0.5 m.`,
    `Cable PV1-F ${PV_CABLE_MM2} mm² (≈ ${PV_CABLE_A} A free air) ≥ 1.56 × Isc = ${n1(1.56 * pv.iscA)} A per string ✓. Voltage drop on E-7.`,
  ]);
  notes(s, y, 'Commissioning', [
    'With isolators OFF, measure each string’s Voc and polarity. Strings of equal length should read within ≈ 5 V.',
    'Record Voc, Isc and insulation resistance on the commissioning sheet.',
  ]);
  return wrapSvg(s);
}

// ---------------------------------------------------------------- E-4
function sheetBattery(c: Ctx): string {
  const { option: o, battery } = c.i;
  const inv = o.inverter;
  if (!c.hasBattery) {
    const s = frame(c, 3, 'This option has no battery');
    s.text(AREA.x + AREA.w / 2, AREA.y + AREA.h / 2, 'No battery in this design option. Sheet kept for numbering.', { size: 3, anchor: 'middle', fill: COLORS.muted });
    return wrapSvg(s);
  }
  const b = battery!;
  const nb = o.batteryCount;
  const bp = batteryProtection(inv, b, nb);
  const perA = Math.min(b.maxDischargeA ?? bp.currentA / nb, bp.currentA);
  const branch = batteryCableFor(1.25 * perA);
  const egc = egcMm2(bp.mccbA);
  const s = frame(
    c,
    3,
    `${nb} × ${b.model}${nb > 1 ? ' in parallel on a busbar pair' : ''} · one 2-pole ${bp.mccbA} A DC breaker · ${b.nominalV} V DC to ${inv.model}`,
  );

  const shown = nb <= 4 ? [...Array(nb).keys()] : [0, 1, 2, nb - 1];
  const bw = 34;
  const gap = 8;
  const bx0 = AREA.x + 6;
  const by = AREA.y + 14;
  const bh = 20;
  const busP = by + bh + 22;
  const busN = busP + 26;
  const busEnd = bx0 + shown.length * (bw + gap) - gap + 6;
  const brX = busEnd + 12;
  const invX = 168;

  shown.forEach((k, j) => {
    const x = bx0 + j * (bw + gap);
    if (nb > 4 && j === 3) s.text(x - gap / 2, by + bh / 2, '…', { size: 4, anchor: 'middle' });
    s.box(x, by, bw, bh, [`Battery ${k + 1}${nb > 1 ? (k === 0 ? ' · MASTER' : ' · SLAVE') : ''}`, ...wrap(b.model, bw - 2, 1.7), `${b.nominalV} V · ${b.ah} Ah`, nb > 1 ? `address ${k + 1}` : 'built-in BMS'], { fill: '#eef3fb' }, 1.7);
    const xp = x + 8;
    const xn = x + bw - 8;
    // + with Class T fuse
    s.line(xp, by + bh, xp, by + bh + 6, { stroke: COLORS.pos, width: 0.5 });
    s.rect(xp - 1.5, by + bh + 6, 3, 6, { fill: '#fff' });
    s.text(xp + 2.5, by + bh + 9, `${bp.fuseA} A`, { size: 1.7 });
    s.text(xp + 2.5, by + bh + 11.3, 'Class T', { size: 1.7 });
    s.line(xp, by + bh + 12, xp, busP, { stroke: COLORS.pos, width: 0.5 });
    s.line(xn, by + bh, xn, busN, { stroke: COLORS.neg, width: 0.5 });
    s.text(xp - 1, busP - 2, `${branch.mm2} mm²`, { size: 1.6, anchor: 'end', fill: COLORS.pos });
    s.text(xn - 1, busN - 2, `${branch.mm2} mm²`, { size: 1.6, anchor: 'end' });
    s.earth(x + bw / 2, by + bh, COLORS.earth);
  });
  if (nb > 1) {
    s.rect(bx0 - 2, busP - 1, busEnd - bx0 + 2, 2, { fill: '#f6d5d5', stroke: COLORS.pos, width: 0.3 });
    s.text(bx0, busP + 4, `+ busbar · copper · ≥ ${Math.max(400, bp.mccbA)} A · insulated cover`, { size: 1.8 });
    s.rect(bx0 - 2, busN - 1, busEnd - bx0 + 2, 2, { fill: '#e0e0e0', stroke: '#000', width: 0.3 });
    s.text(bx0, busN + 4, `− busbar · copper · ≥ ${Math.max(400, bp.mccbA)} A · insulated cover`, { size: 1.8 });
  }
  // Breaker
  s.box(brX, busP - 4, 22, busN - busP + 8, ['DC breaker', '2-pole MCCB', `${bp.mccbA} A · ≥ 80 V DC`, 'lockable OFF'], {}, 1.8);
  s.line(busEnd - 6, busP, brX, busP, { stroke: COLORS.pos, width: 0.6 });
  s.line(busEnd - 6, busN, brX, busN, { stroke: COLORS.neg, width: 0.6 });
  s.line(brX + 22, busP, invX, busP, { stroke: COLORS.pos, width: 0.6 });
  s.line(brX + 22, busN, invX, busN, { stroke: COLORS.neg, width: 0.6 });
  s.text(brX + 23, busP - 1, `${bp.mm2} mm² ≈ ${c.runs.batteryM} m`, { size: 1.7, fill: COLORS.pos });
  s.text(brX + 23, busN - 1, `${bp.mm2} mm²`, { size: 1.7 });
  // Inverter
  s.box(invX, by + 6, 36, busN - by + 6, [...wrap(inv.model, 34, 1.9), '', `${inv.batteryClass} battery · ${inv.batteryVoltageRangeV ? `${inv.batteryVoltageRangeV[0]}–${inv.batteryVoltageRangeV[1]} V` : ''}`, `max ${n0(bp.currentA)} A charge / discharge`, '', 'BAT+ / BAT−', 'BMS (CAN / RS485)'], { fill: '#fff8e1', stroke: '#8d6e00' }, 1.8);
  s.earth(invX + 18, busN + 12, COLORS.earth);
  // Comms
  s.path([[bx0 + bw / 2, by], [bx0 + bw / 2, by - 6], [invX + 30, by - 6], [invX + 30, by + 6]], { stroke: COLORS.comms, dash: '1.2 0.8', width: 0.4 });
  s.text(bx0 + bw / 2 + 2, by - 7, `${nb > 1 ? 'master ' : ''}BMS COMM → inverter BMS port · protocol and pin-out per both manuals`, { size: 1.8, fill: COLORS.comms });
  if (nb > 1) s.text(bx0 + bw + 1, by + bh / 2, 'link', { size: 1.6, fill: COLORS.comms });

  s.text(AREA.x, busN + 14, `Earth: battery cases and rack, DC breaker enclosure and inverter chassis → main earth bar, ${mm2(egc)} green (EGC for a ${bp.mccbA} A OCPD, PEC Table 2.50.6.13).`, {
    size: 1.9,
    fill: COLORS.earth,
  });
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.pos, label: 'positive (+)' },
    { color: COLORS.neg, label: 'negative (−)' },
    { color: COLORS.comms, dash: '1.2 0.8', label: 'communication' },
    { color: COLORS.earth, label: `earth (${mm2(egc)})` },
  ], true);

  const compat = o.checks.find((x) => x.code === 'BATTERY_COMPAT');
  let y = notes(s, NOTES.y, 'Sizing basis (125 %, datasheets)', [
    `Battery circuit: lower of the inverter max (${n0(bp.currentA)} A) and ${nb} × battery max → ${n0(bp.currentA)} A × 1.25 = ${n0(bp.needA)} A.`,
    `Main cable ${mm2(bp.mm2)} flexible copper (≈ ${bp.cableA} A at 40 °C) · DC MCCB ${bp.mccbA} A 2-pole.`,
    `Each battery: ${n0(perA)} A × 1.25 = ${n0(1.25 * perA)} A → ${mm2(branch.mm2)} branch cable and Class T ${bp.fuseA} A fuse. Check the fuse ≤ the battery BMS breaker.`,
  ]);
  y = notes(s, y, 'Open before purchase', [
    compat?.status === 'pass' ? `Compatibility: ${compat.message}` : `Written inverter ↔ battery compatibility including CAN protocol${nb > 1 ? ` and ${nb} packs in parallel` : ''}. ${compat?.message ?? ''}`,
    b.ip && /IP2/.test(b.ip) ? `${b.ip}: indoor only. Rack sized for the pack weight on the datasheet.` : 'Mount per the battery manual; keep clear of direct sun.',
  ], { highlight: compat?.status !== 'pass' });
  notes(s, y, 'Wiring', [
    nb > 1 ? 'Battery → busbar cables equal length (± 5 cm). Match voltages within 0.1 V before paralleling.' : 'Battery to breaker cable as short as possible (< 2 m).',
    'Tinned copper tube lugs, hydraulic crimp, heat-shrink; torque to spec.',
    'ON: battery switches → DC breaker → inverter. OFF: reverse.',
  ]);
  return wrapSvg(s);
}

// ---------------------------------------------------------------- E-5
function sheetAc(c: Ctx): string {
  const { option: o } = c.i;
  const inv = o.inverter;
  const ac = acProtection(inv);
  const egc = egcMm2(ac.breakerA);
  const poles = c.three ? '4P' : '2P';
  const cond = c.three ? `${mm2(ac.mm2)} 3L+N + ${mm2(egc)} G` : `${mm2(ac.mm2)} L+N + ${mm2(egc)} G`;
  const backupA = (backupLoadKwOf(o.assumptions) * 1000) / (c.three ? Math.sqrt(3) * 400 : 230);
  const rccbA = rccbRatingA(ac);
  const ts = transferSwitch(ac, o.assumptions);
  const s = frame(c, 4, `${c.du} → main panel → inverter GRID port · inverter BACK-UP port → ${ts.ats ? 'ATS' : 'changeover'} → essential-loads panel · every run = ${c.three ? '3L + N + PE' : 'L + N + PE'}`);
  const W = { stroke: COLORS.ac, width: 0.55 };

  // Utility side
  s.box(AREA.x, AREA.y + 12, 26, 13, [c.du, 'service drop', c.three ? '400/230 V 3-ph' : '230 V 1-ph'], { fill: '#eee' }, 1.9);
  s.line(AREA.x + 13, AREA.y + 25, AREA.x + 13, AREA.y + 40, W);
  s.box(AREA.x, AREA.y + 40, 26, 11, ['kWh meter', `${c.du} (net / bi-dir.)`], { fill: '#eee' }, 1.9);
  s.line(AREA.x + 13, AREA.y + 51, AREA.x + 13, AREA.y + 70, W);
  s.circle(AREA.x + 13, AREA.y + 62, 2, { stroke: COLORS.comms });
  s.text(AREA.x + 16, AREA.y + 62.6, 'CT', { size: 1.8, fill: COLORS.comms });

  // Main panel
  const mp = { x: AREA.x + 32, y: AREA.y + 50, w: 46, h: 62 };
  s.rect(mp.x, mp.y, mp.w, mp.h, { width: 0.4 });
  s.text(mp.x, mp.y - 1.5, 'Main panel (existing) · N–E bond here', { size: 2, weight: 'bold' });
  s.line(AREA.x + 13, AREA.y + 70, mp.x + 4, AREA.y + 70, W);
  s.box(mp.x + 4, mp.y + 16, 15, 7, ['Main ' + poles, 'existing, size TBC'], {}, 1.6);
  const ways = [
    [`Solar feed ${poles} ${ac.breakerA} A`, '→ inverter GRID'],
    [`Bypass feed ${poles} ${ac.breakerA} A`, ts.ats ? '→ ATS reserve' : '→ changeover II'],
    ['Non-backup loads', 'everything not on the brownout list'],
  ];
  ways.forEach((w, k) => s.box(mp.x + 24, mp.y + 4 + k * 14, 20, 9, w, {}, 1.6));
  s.line(mp.x + 19, mp.y + 19.5, mp.x + 22, mp.y + 19.5, { width: 0.4 });
  s.line(mp.x + 22, mp.y + 8, mp.x + 22, mp.y + 4 + 2 * 14 + 4.5, { width: 0.6 });
  ways.forEach((_, k) => s.line(mp.x + 22, mp.y + 8.5 + k * 14, mp.x + 24, mp.y + 8.5 + k * 14, { width: 0.4 }));
  s.earth(mp.x + 8, mp.y + mp.h, COLORS.earth);

  // Inverter
  const iv = { x: mp.x + mp.w + 16, y: AREA.y + 34, w: 36, h: 58 };
  s.box(iv.x, iv.y, iv.w, iv.h, [...wrap(inv.model, 34, 1.9), `${inv.acKw} kW · ${inv.phase}-phase`, '', 'GRID port', `max ${n1(ac.currentA)} A`, '', 'BACK-UP (load) port', ac.passThroughA ? `pass-through ${ac.passThroughA} A` : '', '', '(PV: E-3 · battery: E-4)'], { fill: '#fff8e1', stroke: '#8d6e00' }, 1.8);
  const feedY = mp.y + 8.5;
  s.path([[mp.x + 44, feedY], [iv.x - 8, feedY], [iv.x - 8, iv.y + 20], [iv.x, iv.y + 20]], W);
  s.text(mp.x + 46, feedY - 1, cond, { size: 1.7, fill: COLORS.ac });
  s.box(iv.x - 13, iv.y + 3, 10, 7, ['AC SPD T2', c.three ? '4P 275 V' : '2P 275 V'], {}, 1.5);
  s.line(iv.x - 8, iv.y + 10, iv.x - 8, iv.y + 20, { stroke: COLORS.earth, width: 0.25, dash: '0.8 0.6' });

  // Load out → changeover
  const co = { x: iv.x + iv.w + 20, y: iv.y + 32, w: 22, h: 16 };
  s.box(iv.x + iv.w + 3, iv.y + 38, 14, 7, [`Load out`, `${poles} ${ac.breakerA} A`], {}, 1.6);
  s.line(iv.x + iv.w, iv.y + 41.5, iv.x + iv.w + 3, iv.y + 41.5, W);
  s.line(iv.x + iv.w + 17, iv.y + 41.5, co.x, iv.y + 41.5, W);
  s.box(co.x, co.y, co.w, co.h, ts.ats ? ['ATS (automatic)', `${poles} ${ts.ratingA} A`, 'normal = inverter', 'reserve = grid'] : ['Changeover', `${poles} ${ts.ratingA} A I-0-II`, 'break-before-make', 'I = inverter · II = grid'], {}, 1.6);
  const bypassY = mp.y + 4 + 14 + 4.5;
  s.path([[mp.x + 44, bypassY], [mp.x + 48, bypassY], [mp.x + 48, mp.y + mp.h + 6], [co.x + co.w / 2, mp.y + mp.h + 6], [co.x + co.w / 2, co.y + co.h]], W);
  s.text(mp.x + 50, mp.y + mp.h + 5, `${cond} (grid direct, maintenance bypass)`, { size: 1.7, fill: COLORS.ac });

  // Backup panel
  const bk = { x: co.x - 8, y: AREA.y + 4, w: 40, h: 46 };
  s.rect(bk.x, bk.y, bk.w, bk.h, { width: 0.4 });
  s.text(bk.x, bk.y - 1.5, 'Essential-loads panel · N and PE separate', { size: 1.9, weight: 'bold' });
  s.box(bk.x + 2, bk.y + 3, 17, 7, [`RCCB ${poles} ${rccbA} A`, '30 mA type A'], {}, 1.5);
  s.box(bk.x + 21, bk.y + 3, 17, 7, ['AC SPD T2', c.three ? '4P 275 V' : '2P 275 V'], {}, 1.5);
  ['Lights', 'Outlets', 'Ref', 'Wi-Fi / CCTV', 'Water pump', 'Spare'].forEach((t, k) => s.box(bk.x + 2 + (k % 2) * 19, bk.y + 13 + Math.floor(k / 2) * 9, 17, 7, [`MCB __ A`, t], {}, 1.5));
  s.text(bk.x + 2, bk.y + bk.h - 2, `essential loads ≤ ${backupLoadKwOf(o.assumptions)} kW (≈ ${n0(backupA)} A)`, { size: 1.6, fill: COLORS.muted });
  s.line(co.x + co.w / 2, co.y, co.x + co.w / 2, bk.y + bk.h, W);
  s.text(co.x + co.w / 2 + 1, co.y - 3, cond, { size: 1.7, fill: COLORS.ac });

  // N–PE relay hold point
  s.rect(iv.x + 1, iv.y + iv.h + 6, 26, 11, { fill: COLORS.hold, stroke: COLORS.disclaimer, dash: '1 0.7' });
  s.lines(iv.x + 14, iv.y + iv.h + 9.6, ['N–PE bond relay', 'only if the inverter has none', 'closes on grid loss'], { size: 1.6, anchor: 'middle', fill: COLORS.disclaimer });

  // Smart meter
  s.box(AREA.x, AREA.y + AREA.h - 24, 34, 12, ['Smart meter + CT', 'RS485 → inverter METER port', '(confirm in the box)'], { fill: '#e3f2fd', stroke: COLORS.comms }, 1.7);
  s.path([[AREA.x + 13, AREA.y + 64], [AREA.x + 4, AREA.y + 64], [AREA.x + 4, AREA.y + AREA.h - 24]], { stroke: COLORS.comms, dash: '1.2 0.8', width: 0.35 });
  s.path([[AREA.x + 34, AREA.y + AREA.h - 18], [iv.x + 32, AREA.y + AREA.h - 18], [iv.x + 32, iv.y + iv.h]], { stroke: COLORS.comms, dash: '1.2 0.8', width: 0.35 });
  s.text(AREA.x + 36, AREA.y + AREA.h - 19, 'RS485 / CAT6 to inverter meter port · enables zero-export', { size: 1.7, fill: COLORS.comms });
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.ac, label: `new solar AC wiring (${c.three ? '3L+N+G' : 'L+N+G'})` },
    { color: COLORS.comms, dash: '1.2 0.8', label: 'metering / comms' },
  ], true);

  const grid75 = ac.currentA > ac.breakerA;
  let y = notes(s, NOTES.y, 'Sizing basis (125 %, datasheets)', [
    `Inverter max AC current ${n1(ac.currentA)} A (larger of output and grid input) × 1.25 = ${n1(ac.needA)} A → ${poles} MCB ${ac.breakerA} A, curve C, 10 kA.`,
    `THHN ${mm2(ac.mm2)} = ${ac.wireA} A at 75 °C ≥ ${n1(ac.needA)} A ✓.`,
    `EGC ${mm2(egc)} for a ${ac.breakerA} A OCPD (PEC Table 2.50.6.13).`,
    `${ts.ats ? 'The ATS' : 'Changeover'} is break-before-make, so the inverter output can never be paralleled with ${c.du}.`,
  ]);
  y = notes(s, y, 'Hold points', [
    'Backup neutral earthing: in outage mode the inverter opens grid L and N. Confirm it bonds N–PE inside; if not, fit the external N–PE relay so the 30 mA RCCB can trip.',
    `Existing main breaker and busbar: size unknown. The main must be ≥ the ${ac.breakerA} A solar feed and the busbar must take the back-fed current (120 % rule) unless export is held at zero.`,
    ...(ac.passThroughA ? [`Whole-house pass-through (${ac.passThroughA} A): if the whole house runs through the inverter, size the feed to the main breaker instead.`] : []),
    ...(grid75 ? [`Grid draw ${n1(ac.currentA)} A exceeds ${ac.breakerA} A: limit grid charging in the inverter settings.`] : []),
  ], { numbered: true, highlight: true });
  notes(s, y, 'Labels', ['All panels "DUAL POWER SOURCE" with a breaker schedule (PEC).', `Apply to ${c.du} for net-metering or zero-export before energising export.`]);
  return wrapSvg(s);
}

// ---------------------------------------------------------------- E-6
function sheetEarthing(c: Ctx): string {
  const { option: o } = c.i;
  const ac = acProtection(o.inverter);
  const bp = c.hasBattery ? batteryProtection(o.inverter, c.i.battery, o.batteryCount) : null;
  const egcPv = Math.max(8, egcMm2(ac.breakerA));
  const egcBat = bp ? egcMm2(bp.mccbA) : 0;
  const s = frame(c, 5, 'One common earth for PV, DC, battery and AC · every metal part bonds to one main earth bar, then to the ground rods');
  const G = { stroke: COLORS.earth, width: 0.5 };

  const arrays = o.arrays.filter((a) => a.panels > 0);
  const aw = Math.min(48, (AREA.w - 10) / Math.max(1, arrays.length) - 6);
  const meb = AREA.y + 88;
  arrays.forEach((a, k) => {
    const x = AREA.x + 6 + k * (aw + 6);
    const surf = c.i.surfaces.find((u) => u.id === a.surfaceId);
    s.box(x, AREA.y + 8, aw, 11, [`${surf?.name ?? 'Surface'} array`, `${a.panels} panels · rails + frames${surf?.type === 'carport' ? ' + steel' : ''}`], { fill: '#eef3fb' }, 1.8);
    s.line(x + aw / 2, AREA.y + 19, x + aw / 2, AREA.y + 34, G);
    s.text(x + aw / 2 + 1, AREA.y + 27, `${mm2(egcPv)} green`, { size: 1.7, fill: COLORS.earth });
  });
  s.line(AREA.x + 6 + aw / 2, AREA.y + 34, AREA.x + 6 + (arrays.length - 1) * (aw + 6) + aw / 2, AREA.y + 34, G);

  const mppts = [...new Set(c.strings.map((x) => x.mppt))];
  const eq: { name: string; sub: string; egc: number; hl?: boolean }[] = [
    ...mppts.map((m) => ({ name: `DC box ${mpptLetter(m)}`, sub: 'PE bar + DC SPD', egc: egcPv })),
    { name: 'Inverter', sub: 'chassis PE terminal', egc: egcPv },
    ...(bp ? [{ name: 'Battery rack', sub: 'rack + cases + DC breaker', egc: egcBat, hl: true }] : []),
    { name: 'Main panel', sub: 'PE bus · N–E bond', egc: 0 },
    { name: 'Essential-loads panel', sub: 'PE bar + AC SPD', egc: egcPv },
  ];
  const ew = Math.min(30, (AREA.w - 8) / eq.length - 3);
  s.line(AREA.x + 6 + aw / 2, AREA.y + 34, AREA.x + 6 + aw / 2, AREA.y + 46, G);
  eq.forEach((e, k) => {
    const x = AREA.x + 4 + k * (ew + 3);
    s.box(x, AREA.y + 46, ew, 10, [e.name, e.sub], { fill: e.hl ? '#fff3cd' : '#fff' }, 1.6);
    s.line(x + ew / 2, AREA.y + 56, x + ew / 2, meb, G);
    s.text(x + ew / 2 + 1, AREA.y + 72, e.egc ? `${mm2(e.egc)} green` : 'PE bus → MEB', { size: 1.6, fill: COLORS.earth, weight: e.hl ? 'bold' : 'normal' });
  });
  const mebW = eq.length * (ew + 3) + 2;
  s.rect(AREA.x + 2, meb, mebW, 5, { fill: '#e8c9a0', stroke: '#6d4c41', width: 0.4 });
  s.text(AREA.x + 2 + mebW / 2, meb + 3.4, 'MAIN EARTH BAR (MEB) · copper · near the main panel / inverter', { size: 1.9, anchor: 'middle', weight: 'bold' });

  const E = { stroke: COLORS.electrode, width: 0.9 };
  const rodY = meb + 26;
  const mid = AREA.x + 2 + mebW / 2;
  const xs = [mid - 50, mid, mid + 50];
  s.line(mid, meb + 5, mid, meb + 14, E);
  s.text(mid + 1.5, meb + 10, '22 mm² bare copper (GEC)', { size: 1.7, fill: COLORS.electrode });
  s.line(xs[0]!, meb + 14, xs[2]!, meb + 14, E);
  xs.forEach((x, k) => {
    s.line(x, meb + 14, x, rodY + 10, { stroke: COLORS.electrode, width: 1.6 });
    s.text(x, rodY + 14, `Rod ${k + 1}`, { size: 1.9, anchor: 'middle', weight: 'bold' });
  });
  s.text((xs[0]! + xs[1]!) / 2, rodY + 3, '≥ 2.4 m', { size: 1.8, anchor: 'middle' });
  s.text((xs[1]! + xs[2]!) / 2, rodY + 3, '≥ 2.4 m', { size: 1.8, anchor: 'middle' });
  s.text(mid, rodY + 18, '3 × copper-bonded rods 16 mm (5/8") × 2.4 m, bronze clamps · bond to the existing service electrode', { size: 1.8, anchor: 'middle' });
  legend(s, AREA.x, AREA.y + AREA.h - 1, [
    { color: COLORS.earth, label: 'equipment earth' },
    { color: COLORS.electrode, label: 'grounding electrode system (22 mm²)', width: 0.9 },
  ], true);

  notes(s, NOTES.y, 'Rules', [
    'Target < 5 Ω, measured with a 3-pole tester in the dry season. If higher, add a rod or enhancement compound.',
    `One system only. Any extra rod (e.g. a carport footing) bonds to this same system and to the existing ${c.du} service electrode.`,
    'Do NOT earth PV+ or PV−. The inverter is transformerless, so only frames and enclosures are earthed.',
    'Bond every rail run with a lug, and every panel with bonding clips under the clamps (anodizing blocks contact).',
    'SPD earth leads < 0.5 m and straight.',
    'N–E bond only in the main service panel. The essential-loads panel keeps N and PE apart, except via the inverter’s N–PE relay in outage mode (E-5).',
    `EGC sizes per PEC Table 2.50.6.13: ${mm2(egcPv)} for PV and ${ac.breakerA} A AC circuits${bp ? `, ${mm2(egcBat)} for the ${bp.mccbA} A battery circuit` : ''}. GEC 22 mm² bare copper.`,
  ], { numbered: true });
  return wrapSvg(s);
}

// ---------------------------------------------------------------- E-7
function sheetLoads(c: Ctx): string {
  const { option: o, panel: pv } = c.i;
  const ac = acProtection(o.inverter);
  const bp = c.hasBattery ? batteryProtection(o.inverter, c.i.battery, o.batteryCount) : null;
  const vAc = c.three ? 400 : 230;
  const egcAc = egcMm2(ac.breakerA);
  const backupA = (backupLoadKwOf(o.assumptions) * 1000) / (c.three ? Math.sqrt(3) * 400 : 230);
  const poles = c.three ? '4P' : '2P';
  const s = frame(c, 6, 'New circuits added by the solar system · conductor ampacity and voltage drop · lengths are estimates until measured on site');

  s.text(AREA.x, AREA.y + 3, 'Load schedule (new solar circuits)', { size: 2.8, weight: 'bold' });
  const sched: string[][] = [
    ['Ckt', 'Description', 'Load', 'Volts', 'Amps (design)', 'Protection', 'Conductor', 'EGC'],
    ['1', `Solar feed: main panel → inverter GRID port`, `${n0(o.inverter.acKw * 1000)} VA`, `${vAc}`, `${n1(ac.currentA)} × 1.25 = ${n1(ac.needA)}`, `MCB ${poles} ${ac.breakerA} A`, `THHN ${mm2(ac.mm2)}`, mm2(egcAc)],
    ['2', `Inverter BACK-UP port → ${o.assumptions.transferSwitch === 'ats' ? 'ATS' : 'changeover'} → essential-loads panel`, `${n0(backupLoadKwOf(o.assumptions) * 1000)} VA (essential)`, `${vAc}`, `${n1(backupA)} (max ${n1(ac.currentA)})`, `MCB ${poles} ${ac.breakerA} A`, `THHN ${mm2(ac.mm2)}`, mm2(egcAc)],
    ['3', `Bypass feed: main panel → ${o.assumptions.transferSwitch === 'ats' ? 'ATS reserve' : 'changeover II'}`, 'as ckt 2', `${vAc}`, `${n1(ac.currentA)}`, `MCB ${poles} ${ac.breakerA} A`, `THHN ${mm2(ac.mm2)}`, mm2(egcAc)],
  ];
  if (bp)
    sched.push(['4', `Battery DC: ${o.batteryCount} × ${c.i.battery!.kwh} kWh → inverter`, `${n0(bp.currentA * c.i.battery!.nominalV)} W`, `${c.i.battery!.nominalV} DC`, `${n0(bp.currentA)} × 1.25 = ${n0(bp.needA)}`, `DC MCCB 2P ${bp.mccbA} A`, `flex Cu ${mm2(bp.mm2)}`, mm2(egcMm2(bp.mccbA))]);
  sched.push([
    bp ? '5' : '4',
    `PV DC strings (${c.strings.length}), each to its own inverter input`,
    `${n0(o.production.kWp * 1000)} Wp`,
    `≤ ${n0(Math.max(...c.strings.map((x) => x.vocColdV)))} DC`,
    `Isc ${pv.iscA} × 1.56 = ${n1(1.56 * pv.iscA)}`,
    c.strings.some((x) => x.parallel > 1) ? `gPV ${stringFuseA(pv) ?? '—'} A + isolator` : 'DC isolator',
    `PV1-F ${PV_CABLE_MM2} mm²`,
    mm2(Math.max(8, egcAc)),
  ]);
  let y = table(s, AREA.x, AREA.y + 5, [9, 50, 22, 13, 30, 26, 26, 14], sched, 1.8);

  y += 6;
  s.text(AREA.x, y, 'Voltage drop (copper at 75 °C, ρ = 0.021 Ω·mm²/m)', { size: 2.8, weight: 'bold' });
  const vdRows: string[][] = [['Circuit', 'Current A', 'Length m (one way)', 'Size', 'Voltage V', 'Drop V', 'Drop %', 'Limit']];
  const pushVd = (name: string, i: number, l: number, a: number, v: number, three: boolean, limit: number) => {
    const pct = voltageDropPct(l, i, a, v, three);
    vdRows.push([name, n1(i), n1(l), mm2(a), n0(v), n1((pct / 100) * v), `${pct.toFixed(2)} %`, `${limit} % ${pct <= limit ? '✓' : '✗'}`]);
  };
  for (const st of c.strings) pushVd(`PV string ${st.name} (${st.surfaceName}), at hot Vmp`, pv.impA * st.parallel, c.runs.pvStringM, PV_CABLE_MM2, st.vmpHotV, false, 3);
  if (bp) pushVd('Battery → inverter', bp.currentA, c.runs.batteryM, bp.mm2, c.i.battery!.nominalV, false, 2);
  pushVd('Inverter GRID port ↔ main panel', ac.currentA, c.runs.acM, ac.mm2, vAc, c.three, 3);
  pushVd('Inverter BACK-UP port → essential loads', Math.min(backupA, ac.currentA), c.runs.acM, ac.mm2, vAc, c.three, 3);
  table(s, AREA.x, y + 2, [62, 17, 22, 15, 17, 16, 18, 23], vdRows.slice(0, 14), 1.8);

  let ny = notes(s, NOTES.y, 'Method', [
    `Drop % = ${c.three ? '√3 (AC 3-ph) or 2' : '2'} × L × I × ρ ÷ A ÷ V × 100.`,
    'Limits: 3 % per PV or AC circuit, 2 % on the 48 V battery circuit, 5 % total feeder + branch (PEC recommendation).',
    'PV strings use Imp at hot-day Vmp (worst case). AC uses the inverter’s max current.',
  ]);
  ny = notes(s, ny, 'Assumed lengths (change in the app)', [
    `PV string run ${c.runs.pvStringM} m one way (same as the purchasing list).`,
    `Battery ${c.runs.batteryM} m · AC runs ${c.runs.acM} m.`,
    'Measure on site and re-issue if any circuit fails.',
  ]);
  notes(s, ny, 'Existing house', [
    'Attach the existing load schedule of the main panel. The main breaker and service entrance must carry the house load plus the solar feed (E-5 hold point 2).',
  ], { highlight: true });
  return wrapSvg(s);
}

function wrapSvg(s: Svg): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PAGE_W}mm" height="${PAGE_H}mm" viewBox="0 0 ${PAGE_W} ${PAGE_H}" font-family="Arial, Helvetica, sans-serif">${s.toString()}</svg>`;
}

/** The full permit set E-1 … E-7 for one design option. */
export function drawingSet(input: DrawingSetInput): DrawingSheet[] {
  const c = context(input);
  const svgs = [sheetGeneral(c), sheetLayout(c), sheetStrings(c), sheetBattery(c), sheetAc(c), sheetEarthing(c), sheetLoads(c)];
  return SHEET_TITLES.map((t, k) => ({ ...t, svg: svgs[k]! }));
}

/**
 * One printable HTML document with every sheet on its own A4 landscape page (white background).
 * The browser's print dialog saves it as a PDF.
 */
export function drawingSetHtml(input: DrawingSetInput): string {
  const sheets = drawingSet(input);
  const title = `Permit drawings · ${input.project.clientName || 'Untitled project'} · ${input.option.label} · Rev ${input.project.revision}`;
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title.replace(/[<>&]/g, '')}</title><style>
@page { size: A4 landscape; margin: 0; }
html, body { margin: 0; padding: 0; background: #fff; }
.sheet { width: 297mm; height: 210mm; page-break-after: always; break-after: page; overflow: hidden; }
.sheet:last-child { page-break-after: auto; break-after: auto; }
.sheet svg { display: block; width: 297mm; height: 210mm; }
</style></head><body>${sheets.map((x) => `<div class="sheet">${x.svg}</div>`).join('')}</body></html>`;
}
