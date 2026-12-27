/**
 * Schematic diagram of one design option (Billy 2026-12-25): a one-page line diagram an installer can read
 * on a phone, plus the list of breakers and protection to fit in every box or panel.
 *
 * The values are the ones on the permit sheets (E-3 to E-6): protection at 125 % of the datasheet currents,
 * from the same functions the purchasing list uses. Nothing is sized here. Pure functions, no prices.
 */
import { backupLoadKwOf } from '../backup.js';
import { acProtection, batteryProtection, egcMm2, inverterCurrents, rccbRatingA, stringFuseA, transferSwitch } from '../bom-builder.js';
import { panelLabel } from '../production.js';
import { PEE_DISCLAIMER } from '../quote.js';
import { utilityShort } from '../utilities.js';
import { batteryCableFor, dcSpdClassV, namedStrings, PV_CABLE_MM2, type DrawingSetInput, type NamedString } from './index.js';
import { COLORS, esc, mm2, mpptColor, n0, n1, Svg, wrap } from './svg.js';

export interface SchematicDevice {
  item: string;
  /** Rating to buy, e.g. "2P 100 A, curve C, 10 kA". */
  rating: string;
  qty: string;
  /** Conductor on this device, when it has one. */
  wire?: string;
  /** The numbers behind the size. */
  why: string;
}

export interface SchematicBox {
  id: 'pv' | 'battery' | 'solarAc' | 'main' | 'backup' | 'earth';
  title: string;
  devices: SchematicDevice[];
}

export interface Schematic {
  title: string;
  subtitle: string;
  /** Complete <svg> element (white background). */
  svg: string;
  /** Terminal-by-terminal wiring of the ATS, when the design uses one. */
  atsSvg?: string;
  /** What the ATS does and what to check. */
  atsNotes: string[];
  boxes: SchematicBox[];
  /** To confirm on site before buying or energising. */
  holdPoints: string[];
  /** Codes of red checks without an engineer override: the diagram is stamped. */
  blocking: string[];
}

/** Every value shown, worked out once for the diagram and the lists. */
function values(i: DrawingSetInput) {
  const o = i.option;
  const inv = o.inverter;
  const strings = namedStrings(i);
  const mppts = [...new Set(strings.map((s) => s.mppt))];
  const hasBattery = !!i.battery && o.batteryCount > 0 && !!inv.batteryClass;
  const three = i.supplyPhase === 'three' || inv.phase === 'three';
  const ac = acProtection(inv);
  const bat = hasBattery ? i.battery! : null;
  const bp = bat ? batteryProtection(inv, bat, o.batteryCount) : null;
  const perBatteryA = bp ? Math.min(bat!.maxDischargeA ?? bp.currentA / o.batteryCount, bp.currentA) : 0;
  const maxVoc = Math.max(0, ...strings.map((s) => s.vocColdV));
  const egcAc = Math.max(8, egcMm2(ac.breakerA));
  const cur = inverterCurrents(inv);
  return {
    o,
    inv,
    strings,
    mppts,
    three,
    ac,
    bat,
    bp,
    perBatteryA,
    branchMm2: batteryCableFor(1.25 * perBatteryA).mm2,
    fuse: stringFuseA(i.panel),
    maxVoc,
    dcSpdV: dcSpdClassV(maxVoc),
    egcAc,
    egcBat: bp ? egcMm2(bp.mccbA) : 0,
    poles: three ? '4P' : '2P',
    volts: three ? '400/230 V' : '230 V',
    cond: three ? '3L + N' : 'L + N',
    ...transferSwitch(ac, o.assumptions),
    rccbA: rccbRatingA(ac),
    backupKw: backupLoadKwOf(o.assumptions),
    du: utilityShort(o.assumptions),
    /** DC breaker voltage: 80 V for a 48 V battery, 125 % of nominal above that. */
    mccbV: bat ? (bat.nominalV <= 60 ? 80 : Math.ceil((1.25 * bat.nominalV) / 10) * 10) : 0,
    acKnown: cur.maxAcOutputA != null || cur.maxAcInputA != null,
    batKnown: cur.maxBatteryCurrentA != null,
  };
}
type V = ReturnType<typeof values>;

function boxes(i: DrawingSetInput, v: V): SchematicBox[] {
  const { ac, bp, bat, poles } = v;
  const n = v.strings.length;
  const isc = i.panel.iscA;
  const acWire = `THHN ${mm2(ac.mm2)} (${v.cond}) + ${mm2(v.egcAc)} green`;
  const acWhy = `${n1(ac.currentA)} A max inverter AC current × 1.25 = ${n1(ac.needA)} A${v.acKnown ? '' : ' (estimated from the kW, datasheet current missing)'}`;
  const spdAc = `Type 2, ${poles}, 275 V, 40 kA`;
  const out: SchematicBox[] = [];
  out.push({
    id: 'pv',
    title: 'PV disconnect box (DC)',
    devices: [
      {
        item: 'String fuse, gPV with holder',
        rating: v.fuse ? `${v.fuse} A, 1000 V DC` : 'No standard size fits, check the panel datasheet',
        qty: `${2 * n} (+ and − of ${n} string${n === 1 ? '' : 's'})`,
        wire: `PV1-F ${mm2(PV_CABLE_MM2)}`,
        why: `1.56 × ${isc} A Isc = ${n1(1.56 * isc)} A${i.panel.maxSeriesFuseA ? `, panel allows up to ${i.panel.maxSeriesFuseA} A` : ''}`,
      },
      { item: 'DC isolator, lockable', rating: '≥ 32 A, ≥ 1000 V DC, 2-pole', qty: `${n} (1 per string)`, why: 'Isolates each string before work on the inverter' },
      {
        item: 'DC surge protector (SPD)',
        rating: `Type 2, ${v.dcSpdV} V DC, 40 kA`,
        qty: `${v.mppts.length} (1 per MPPT)`,
        wire: 'Earth lead under 0.5 m',
        why: `1.2 × ${n0(v.maxVoc)} V cold string voltage = ${n0(1.2 * v.maxVoc)} V`,
      },
    ],
  });
  if (bp && bat) {
    const nb = v.o.batteryCount;
    const need = `${n0(bp.currentA)} A × 1.25 = ${n0(bp.needA)} A${v.batKnown ? '' : ' (estimated from the kW, datasheet current missing)'}`;
    out.push({
      id: 'battery',
      title: 'Battery protection (DC)',
      devices: [
        { item: 'Battery breaker, DC MCCB', rating: `2P ${bp.mccbA} A, ≥ ${v.mccbV} V DC, lockable`, qty: '1', wire: `${mm2(bp.mm2)} flexible copper, under 2 m`, why: need },
        ...(nb > 1 ? [{ item: 'Busbar pair, covered', rating: `≥ ${Math.max(400, bp.mccbA)} A`, qty: '1 set', why: `${nb} batteries in parallel` }] : []),
        {
          item: 'Battery fuse, Class T with holder',
          rating: `${bp.fuseA} A`,
          qty: `${nb} (1 per battery, on +)`,
          wire: `${mm2(v.branchMm2)} per battery${nb > 1 ? ', equal lengths' : ''}`,
          why: `${n0(v.perBatteryA)} A per battery × 1.25 = ${n0(1.25 * v.perBatteryA)} A`,
        },
      ],
    });
  }
  out.push(
    {
      id: 'solarAc',
      title: 'Solar AC panel (new)',
      devices: [
        { item: 'Load-out breaker, MCB', rating: `${poles} ${ac.breakerA} A, curve C, 10 kA`, qty: '1', wire: acWire, why: acWhy },
        {
          item: v.ats ? 'Automatic transfer switch (ATS)' : 'Changeover switch I-0-II',
          rating: v.ats ? `${poles} ${v.ratingA} A, ${v.three ? 400 : 230} V 60 Hz, break-before-make, manual handle` : `${poles} ${v.ratingA} A, break-before-make`,
          qty: '1',
          wire: acWire,
          why: `${v.ats ? 'Normal = inverter, reserve = grid.' : 'I = inverter, II = grid direct.'} At least the ${ac.breakerA} A breaker${(ac.passThroughA ?? 0) > ac.breakerA ? ` and the ${ac.passThroughA} A pass-through` : ''}`,
        },
        { item: 'AC surge protector (SPD)', rating: spdAc, qty: '1', wire: 'Earth lead under 0.5 m', why: 'On the inverter grid line' },
      ],
    },
    {
      id: 'main',
      title: 'Main panel (existing)',
      devices: [
        { item: 'Main breaker', rating: `Existing, must be ≥ ${ac.breakerA} A`, qty: 'confirm on site', why: 'It carries the house load plus the solar feed' },
        { item: 'Solar feed breaker, MCB', rating: `${poles} ${ac.breakerA} A, curve C, 10 kA`, qty: '1', wire: acWire, why: acWhy },
        { item: 'Bypass feed breaker, MCB', rating: `${poles} ${ac.breakerA} A, curve C, 10 kA`, qty: '1', wire: acWire, why: `Feeds ${v.ats ? 'the ATS reserve side' : 'changeover position II'}, same circuit size` },
      ],
    },
    {
      id: 'backup',
      title: 'Essential-loads panel',
      devices: [
        { item: 'RCCB', rating: `${poles} ${v.rccbA} A, 30 mA, type A`, qty: '1', wire: acWire, why: `At least the ${ac.breakerA} A breaker feeding it` },
        { item: 'AC surge protector (SPD)', rating: spdAc, qty: '1', wire: 'Earth lead under 0.5 m', why: 'Protects the backed-up circuits' },
        {
          item: 'Branch breakers, MCB',
          rating: '20 A or 30 A per circuit',
          qty: '1 per circuit',
          wire: `THHN ${mm2(3.5)} for 20 A, ${mm2(5.5)} for 30 A`,
          why: `Essential loads up to ${v.backupKw} kW together`,
        },
      ],
    },
    {
      id: 'earth',
      title: 'Earthing',
      devices: [
        { item: 'Ground rods, copper-bonded', rating: '16 mm × 2.4 m', qty: '3, at least 2.4 m apart', wire: `Bare copper ${mm2(22)}`, why: 'Target under 5 Ω, tied to the existing service earth' },
        { item: 'Green wire, PV and AC', rating: mm2(v.egcAc), qty: 'panels, boxes, inverter', why: `For a ${ac.breakerA} A breaker (PEC Table 2.50.6.13)` },
        ...(bp ? [{ item: 'Green wire, battery', rating: mm2(v.egcBat), qty: 'battery cases and DC breaker', why: `For a ${bp.mccbA} A breaker (PEC Table 2.50.6.13)` }] : []),
      ],
    },
  );
  return out;
}

function holdPoints(i: DrawingSetInput, v: V): string[] {
  const { ac, bp, bat, inv } = v;
  return [
    `Measure the ${v.du} service first: ${v.three ? 'confirm phase-to-phase and phase-to-neutral voltage' : 'it may be line + neutral, or two hot lines (L1 and L2) with no grounded neutral'}. Tell the PEE before wiring neutral or earth.`,
    `Existing main breaker at least ${ac.breakerA} A, and the busbar able to take the solar feed-back current.`,
    'Check in the inverter manual that it bonds neutral to earth during a brownout. If not, add the external N–PE relay so the RCCB can trip.',
    ...(bp ? [bat!.shortCircuitA == null ? `Battery short-circuit current is not on file: ask the supplier, the ${bp.mccbA} A DC breaker must be able to interrupt it.` : `DC breaker and fuses must interrupt at least ${n0(bat!.shortCircuitA)} A (battery short-circuit current).`] : []),
    ...(!v.acKnown || (bp && !v.batKnown) ? ['Some inverter currents are estimated from its kW. Enter the datasheet currents before buying breakers.'] : []),
    ...(ac.breakerA < ac.needA - 1e-9 ? [`The circuit needs ${n1(ac.needA)} A, above the largest ${ac.breakerA} A MCB on file. Use an MCCB sized by the PEE.`] : []),
    ...(inv.specsUnverified ? [`${inv.model}: specs not yet verified against the datasheet.`] : []),
    'Wire sizes are before derating for heat and conduit fill. The PEE confirms them for the actual run.',
  ];
}

// ---------------------------------------------------------------- the diagram
const W = 138;
const NAVY = '#12355b';
const DC = COLORS.pos;
const AC = COLORS.ac;
const T = 3;
const LEAD = 1.28;

/** Rounded box with a coloured heading bar. The bar goes on `heads`, drawn last, so no wire crosses a title. */
function panelBox(s: Svg, heads: Svg, x: number, y: number, w: number, h: number, title: string, color = NAVY) {
  s.rect(x, y, w, h, { fill: '#f8fafc', stroke: color, width: 0.45 }, 1.5);
  heads.rect(x, y, w, 6, { fill: color, stroke: color, width: 0.45 }, 1.5);
  heads.text(x + w / 2, y + 4.3, title, { size: 3.2, anchor: 'middle', weight: 'bold', fill: '#fff' });
}

const wire = (color: string) => ({ stroke: color, width: 0.7 });

/** Label block right of a symbol: first line bold. */
function label(s: Svg, x: number, y: number, w: number, head: string, rest: string[]): number {
  const hl = wrap(head, w, T * 1.08);
  s.lines(x, y, hl, { size: T, weight: 'bold' }, LEAD);
  const rl = rest.flatMap((r) => wrap(r, w, T));
  return s.lines(x, y + hl.length * T * LEAD, rl, { size: T, fill: '#333' }, LEAD);
}

/** Symbols sit on a vertical wire at x and take 8 units of height. */
function breaker(s: Svg, x: number, y: number) {
  s.rect(x - 2.4, y, 4.8, 8, { fill: '#fff', stroke: '#111', width: 0.4 }, 0.6);
  s.line(x, y, x, y + 2, { width: 0.45 });
  s.line(x, y + 6, x, y + 8, { width: 0.45 });
  s.line(x, y + 6, x - 1.6, y + 2.4, { width: 0.5 });
  s.circle(x, y + 2, 0.45, { fill: '#111' });
  s.circle(x, y + 6, 0.45, { fill: '#111' });
}
function fuseSym(s: Svg, x: number, y: number) {
  s.rect(x - 1.5, y, 3, 8, { fill: '#fff', stroke: '#111', width: 0.4 });
  s.line(x, y, x, y + 8, { width: 0.45 });
}
/** Surge protector on a branch from the wire at x, with its own earth. */
function spdSym(s: Svg, x: number, y: number, color: string) {
  s.line(x, y + 1, x + 5, y + 1, wire(color));
  s.circle(x, y + 1, 0.7, { fill: color, stroke: color });
  s.line(x + 5, y + 1, x + 5, y + 2, wire(color));
  s.rect(x + 3.4, y + 2, 3.2, 4.6, { fill: '#fff', stroke: '#111', width: 0.4 });
  s.line(x + 4, y + 5.8, x + 6, y + 2.8, { width: 0.4 });
  s.earth(x + 5, y + 6.6, COLORS.earth);
}
function arrow(s: Svg, x: number, y: number, color: string, up = false) {
  const d = up ? 1 : -1;
  s.path([[x - 1.1, y + d * 1.8], [x, y], [x + 1.1, y + d * 1.8]], wire(color));
}

function diagram(i: DrawingSetInput, v: V, title: string, subtitle: string, blocking: string[]): string {
  const s = new Svg();
  const heads = new Svg();
  const { ac, bp, bat, inv, poles } = v;
  let y = 6;
  s.text(W / 2, y, title, { size: 5.4, anchor: 'middle', weight: 'bold', fill: NAVY });
  y = s.lines(W / 2, y + 5, wrap(subtitle, W - 6, T), { size: T, anchor: 'middle', fill: '#333' }, LEAD);
  if (blocking.length) {
    s.rect(3, y - 1.5, W - 6, 6, { fill: '#fdecea', stroke: COLORS.disclaimer, width: 0.4 }, 1);
    s.text(W / 2, y + 2.6, `DO NOT INSTALL: ${blocking.length} red safety check${blocking.length > 1 ? 's' : ''} open`, { size: 3.2, anchor: 'middle', weight: 'bold', fill: COLORS.disclaimer });
    y += 7;
  }

  // Strings: one column per MPPT; from 4 MPPTs one column that is typical for all of them.
  const cols: { title: string; strings: NamedString[]; mppt: number }[] =
    v.mppts.length <= 3
      ? v.mppts.map((m) => ({ title: `Solar panels · MPPT ${m}`, strings: v.strings.filter((x) => x.mppt === m), mppt: m }))
      : [{ title: `Solar panels · ${v.mppts.length} MPPTs`, strings: v.strings, mppt: 1 }];
  const gap = 4;
  const cw = (W - 6 - gap * (cols.length - 1)) / Math.max(1, cols.length);
  const cx = (k: number) => 3 + k * (cw + gap);
  const stringText = (st: NamedString) => cw < 50 ? [
    `${st.name} · ${st.series} in series`,
    ...wrap(st.surfaceName, cw - 4, T),
    `${n0(st.vmpStcV)} V, max ${n0(st.vocColdV)} V`,
    `${i.panel.impA} A`,
  ] : [
    ...wrap(`${st.name} · ${st.series} in series · ${st.surfaceName}`, cw - 4, T),
    ...wrap(`${n0(st.vmpStcV)} V, max ${n0(st.vocColdV)} V · ${i.panel.impA} A`, cw - 4, T),
  ];
  const heights = cols.map((c) => 8 + c.strings.reduce((h, st) => h + stringText(st).length * T * LEAD + 6.6, 0));
  const pvH = Math.max(14, ...heights);
  cols.forEach((c, k) => {
    const x = cx(k);
    const col = mpptColor(c.mppt);
    panelBox(s, heads, x, y, cw, pvH, c.title, col.stroke);
    let ty = y + 10;
    for (const st of c.strings) {
      const ls = stringText(st);
      ls.forEach((l, j) => s.text(x + 2, ty + j * T * LEAD, l, { size: T, weight: j === 0 ? 'bold' : 'normal' }));
      ty += ls.length * T * LEAD - 1.6;
      const pw = Math.min(4, (cw - 4) / st.series);
      for (let p = 0; p < st.series; p++) s.rect(x + 2 + p * pw, ty, pw * 0.86, 4.2, { fill: mpptColor(st.mppt).fill, stroke: mpptColor(st.mppt).stroke, width: 0.25 });
      ty += 8.2;
    }
  });
  const pvBottom = y + pvH;
  y = pvBottom + 9;

  // PV disconnect box: a vertical wire per column with fuse, isolator and surge protector
  const boxTop = y;
  const lx = (k: number) => cx(k) + 6;
  const lw = cw - 13;
  // One symbol stands for all the pieces of the column, so each label says how many to fit there.
  const pcs = (n: number) => `${n} pc${n === 1 ? '' : 's'}`;
  const mpptsOf = (c: (typeof cols)[number]) => new Set(c.strings.map((x) => x.mppt)).size;
  const rows = [
    { h: 0, draw: fuseSym, head: v.fuse ? `Fuse ${v.fuse} A gPV` : 'Fuse: check panel', rest: (c: (typeof cols)[number]) => [`${pcs(2 * c.strings.length)}: + and − of each string`, '1000 V DC'] },
    { h: 0, draw: breaker, head: 'Isolator ≥ 32 A', rest: (c: (typeof cols)[number]) => [`${pcs(c.strings.length)}: 1 per string`, '1000 V DC'] },
  ];
  const lines = (head: string, rest: string[], w: number) => wrap(head, w, T * 1.08).length + rest.flatMap((r) => wrap(r, w, T)).length;
  rows.forEach((r) => (r.h = Math.max(11, ...cols.map((c) => lines(r.head, r.rest(c), lw) * T * LEAD + 3))));
  const spdHead = `SPD Type 2, ${v.dcSpdV} V DC`;
  const spdRest = (c: (typeof cols)[number]) => [`${pcs(mpptsOf(c))}: 1 per MPPT`, '40 kA'];
  const spdH = Math.max(13, ...cols.map((c) => lines(spdHead, spdRest(c), lw - 5) * T * LEAD + 3));
  const boxH = 9 + rows.reduce((h, r) => h + r.h, 0) + spdH;
  panelBox(s, heads, 1, boxTop, W - 2, boxH, 'PV DISCONNECT BOX (DC)');
  const invTop = boxTop + boxH + 10;
  cols.forEach((c, k) => {
    const x = lx(k);
    // One line stands for every string of the column: say how many + / − pairs it is.
    const pairs = `${c.strings.length} pair${c.strings.length === 1 ? '' : 's'} PV1-F ${mm2(PV_CABLE_MM2)}`;
    s.line(x, pvBottom, x, invTop, wire(DC));
    arrow(s, x, boxTop, DC);
    arrow(s, x, invTop, DC);
    s.text(x + 2.5, pvBottom + 5.6, pairs, { size: T, fill: DC, weight: 'bold' });
    s.text(x + 2.5, boxTop + boxH + 6, pairs, { size: T, fill: DC, weight: 'bold' });
    let ry = boxTop + 9;
    for (const r of rows) {
      r.draw(s, x, ry);
      label(s, x + 4.5, ry + 2.8, lw, r.head, r.rest(c));
      ry += r.h;
    }
    spdSym(s, x, ry, DC);
    label(s, x + 9.5, ry + 2.8, lw - 5, spdHead, spdRest(c));
  });
  y = invTop;

  // Inverter across the full width, ports along the bottom edge
  const invName = wrap(`${inv.model}`, W - 12, 4);
  const invH = 16.5 + invName.length * 4 * LEAD;
  s.rect(1, y, W - 2, invH, { fill: '#fff8e1', stroke: '#8d6e00', width: 0.6 }, 1.5);
  const inputs = (ss: NamedString[]) => new Set(ss.map((x) => `${x.mppt}.${x.input}`)).size;
  cols.forEach((c, k) => s.text(lx(k) + 2, y + 3.8, `${v.mppts.length <= 3 ? `PV ${c.mppt}` : 'PV'} · ${inputs(c.strings)} input${inputs(c.strings) === 1 ? '' : 's'}`, { size: T, weight: 'bold', fill: DC }));
  s.lines(W / 2, y + 9.4, invName, { size: 4, anchor: 'middle', weight: 'bold' }, LEAD);
  s.text(W / 2, y + 9 + invName.length * 4 * LEAD, `${inv.acKw} kW hybrid inverter · ${v.three ? 'three-phase' : 'single-phase'} ${v.volts}`, { size: T, anchor: 'middle' });
  const invBottom = y + invH;
  const gx = 13; // grid line
  const bx = 56; // back-up (load) line
  const dx = 103; // battery line
  s.text(gx + 2, invBottom - 1.6, 'GRID', { size: T, weight: 'bold', fill: AC });
  s.text(bx + 2, invBottom - 1.6, 'BACK-UP (LOAD)', { size: T, weight: 'bold', fill: AC });
  if (bp) s.text(dx + 2, invBottom - 1.6, 'BATTERY', { size: T, weight: 'bold', fill: DC });
  s.earth(133, invBottom, COLORS.earth);

  const top = invBottom + 11;
  const acText = `${mm2(ac.mm2)} ${v.cond}`;

  // Solar AC panel: surge protector on the grid line; load-out breaker and changeover on the load line
  const sH = 47;
  panelBox(s, heads, 6, top, 85, sH, 'SOLAR AC PANEL (new)', AC);
  const mainTop = top + sH + 11;
  const mcbY = mainTop + 9;
  s.line(gx, invBottom, gx, mcbY, wire(AC));
  s.text(gx + 2, invBottom + 6.4, acText, { size: T, fill: AC, weight: 'bold' });
  spdSym(s, gx, top + 10, AC);
  label(s, gx + 9.5, top + 12.8, 26, 'SPD Type 2', [`${poles} 275 V`, '40 kA']);
  s.line(bx, invBottom, bx, top + 28, wire(AC));
  s.text(bx + 2, invBottom + 6.4, acText, { size: T, fill: AC, weight: 'bold' });
  breaker(s, bx, top + 9);
  label(s, bx + 4.5, top + 11.8, 30, 'Load-out MCB', [`${poles} ${ac.breakerA} A, 10 kA`]);
  s.text(bx + 2, top + 25.6, v.ats ? 'NORMAL' : 'I', { size: v.ats ? T : 3.4, weight: 'bold' });
  s.box(47, top + 28, 42, 14, v.ats ? ['ATS (AUTOMATIC)', `${poles} ${v.ratingA} A`, 'inverter first, else grid'] : ['CHANGEOVER I-0-II', `${poles} ${v.ratingA} A`, 'I inverter · II grid'], { stroke: '#111', width: 0.45 }, T);

  // Main panel (existing), with the bypass feed up to changeover II
  const px = 35;
  const mH = 45;
  panelBox(s, heads, 6, mainTop, 47, mH, 'MAIN PANEL (existing)', '#455a64');
  s.path([[px, mcbY], [px, top + 35], [47, top + 35]], wire(AC));
  s.text(v.ats ? 45.5 : px + 5, top + 34, v.ats ? 'RESERVE' : 'II', { size: v.ats ? T : 3.4, weight: 'bold', ...(v.ats ? { anchor: 'end' as const } : {}) });
  s.text(gx + 2, mainTop - 3.6, 'to inverter', { size: T, fill: AC });
  s.text(px - 1.5, top + (v.ats ? 40 : 33), 'bypass', { size: T, fill: AC, anchor: 'end' });
  breaker(s, gx, mcbY);
  label(s, gx + 4, mcbY + 2.8, 17, 'Solar', [`${poles} ${ac.breakerA} A`]);
  breaker(s, px, mcbY);
  label(s, px + 3.4, mcbY + 2.8, 13, 'Bypass', [`${poles} ${ac.breakerA} A`]);
  const bus = mcbY + 12;
  s.line(gx, mcbY + 8, gx, bus, wire(AC));
  s.line(px, mcbY + 8, px, bus, wire(AC));
  s.line(9, bus, 50, bus, { stroke: '#111', width: 1.1 });
  s.text(49.5, bus + 4, 'to other house loads', { size: T, anchor: 'end', fill: '#333' });
  breaker(s, gx, bus + 4);
  s.line(gx, bus, gx, bus + 4, wire('#111'));
  label(s, gx + 4, bus + 9, 34, 'Main breaker', [`existing, ≥ ${ac.breakerA} A`, 'N–E bond here']);
  const mainBottom = mainTop + mH;

  // Essential-loads panel
  const ox = 62;
  panelBox(s, heads, 56, mainTop, 35, mH, 'ESSENTIAL LOADS', AC);
  s.line(ox, top + 42, ox, mainTop + 35, wire(AC));
  s.text(ox + 2, mainTop - 3.6, acText, { size: T, fill: AC, weight: 'bold' });
  breaker(s, ox, mainTop + 9);
  label(s, ox + 4, mainTop + 11.8, 24, `RCCB ${poles} ${v.rccbA} A`, ['30 mA, type A']);
  spdSym(s, ox, mainTop + 20, AC);
  label(s, ox + 9.5, mainTop + 22.8, 19, 'SPD Type 2', [`${poles} 275 V`]);
  s.line(58, mainTop + 35, 89, mainTop + 35, { stroke: '#111', width: 1.1 });
  s.lines(73.5, mainTop + 39, ['Branch MCB 20/30 A', `total ≤ ${v.backupKw} kW`], { size: T, anchor: 'middle' }, LEAD);

  // Meter and grid
  const meterTop = mainBottom + 11;
  s.line(gx, bus + 12, gx, meterTop, wire('#111'));
  s.circle(gx, mainBottom + 5, 2, { stroke: COLORS.comms, width: 0.5 });
  s.text(gx + 3.5, mainBottom + 6.2, 'CT clamp of the inverter meter', { size: T, fill: COLORS.comms });
  s.path([[gx - 2, mainBottom + 5], [3.4, mainBottom + 5], [3.4, invBottom]], { stroke: COLORS.comms, dash: '1.4 0.9', width: 0.45 });
  s.rect(6, meterTop, 85, 11, { fill: '#eceff1', stroke: '#455a64', width: 0.45 }, 1.5);
  s.text(48.5, meterTop + 4.6, `kWh METER → ${v.du} GRID`, { size: 3.2, anchor: 'middle', weight: 'bold' });
  s.text(48.5, meterTop + 8.8, `net meter (two-way) · ${v.volts} 60 Hz`, { size: T, anchor: 'middle' });
  let bottom = meterTop + 11;

  // Battery column
  const Bx = 95;
  const Bw = W - 1 - Bx;
  let by = top;
  if (bp && bat) {
    const nb = v.o.batteryCount;
    const bLines = wrap(`${nb} × ${bat.model}`, Bw - 4, T * 1.08);
    const h = nb > 1 ? 54 : 40;
    panelBox(s, heads, Bx, top, Bw, h, 'BATTERY (DC)', DC);
    s.line(dx, invBottom, dx, top + h + 9, wire(DC));
    s.text(dx + 2, invBottom + 6.4, `${mm2(bp.mm2)} + / −`, { size: T, fill: DC, weight: 'bold' });
    breaker(s, dx, top + 9);
    let ly = label(s, dx + 4, top + 11.8, 28, 'DC breaker', [`2P ${bp.mccbA} A`, `≥ ${v.mccbV} V DC`]);
    if (nb > 1) {
      s.line(Bx + 3, ly + 1, Bx + Bw - 3, ly + 1, { stroke: DC, width: 1.3 });
      s.text(dx + 4, ly + 5.4, `Busbar ≥ ${Math.max(400, bp.mccbA)} A`, { size: T });
      ly += 9;
    }
    fuseSym(s, dx, ly);
    label(s, dx + 4, ly + 2.8, 28, `Class T ${bp.fuseA} A`, [`${pcs(nb)}: 1 per battery`, `${mm2(v.branchMm2)} cable`]);
    by = top + h + 9;
    const bh = 14 + bLines.length * T * LEAD;
    s.rect(Bx, by, Bw, bh, { fill: '#eef3fb', stroke: NAVY, width: 0.45 }, 1.5);
    s.lines(Bx + Bw / 2, by + 4.8, bLines, { size: T, anchor: 'middle', weight: 'bold' }, LEAD);
    s.lines(Bx + Bw / 2, by + 4.8 + bLines.length * T * LEAD, [`${n1(nb * bat.kwh)} kWh · ${bat.nominalV} V`, 'BMS cable to inverter'], { size: T, anchor: 'middle' }, LEAD);
    by += bh + 6;
  } else {
    s.rect(Bx, top, Bw, 14, { fill: '#fff', stroke: '#999', dash: '1.5 1', width: 0.4 }, 1.5);
    s.lines(Bx + Bw / 2, top + 6, ['No battery in', 'this option'], { size: T, anchor: 'middle', fill: '#555' }, LEAD);
    by = top + 20;
  }

  // Earthing summary
  const eLines = [
    'Green wire:',
    `PV and AC ${mm2(v.egcAc)}`,
    ...(bp ? [`battery ${mm2(v.egcBat)}`] : []),
    'Main earth bar to 3',
    'rods 16 mm × 2.4 m,',
    `bare copper ${mm2(22)},`,
    'under 5 Ω',
  ];
  const eh = 9 + eLines.length * T * LEAD;
  panelBox(s, heads, Bx, by, Bw, eh, 'EARTHING', COLORS.earth);
  s.lines(Bx + 2.5, by + 10, eLines, { size: T }, LEAD);
  bottom = Math.max(bottom, by + eh);

  // Legend and disclaimer
  const ly = bottom + 6;
  [
    [DC, 'DC'],
    [AC, 'AC'],
    [COLORS.earth, 'Earth'],
    [COLORS.comms, 'Metering'],
  ].forEach(([c, t], k) => {
    s.line(18 + k * 28, ly - 1, 25 + k * 28, ly - 1, { stroke: c!, width: 0.9, ...(t === 'Metering' ? { dash: '1.4 0.9' } : {}) });
    s.text(27 + k * 28, ly, t!, { size: T });
  });
  const end = s.lines(W / 2, ly + 5.5, wrap(PEE_DISCLAIMER, W - 8, T), { size: T, anchor: 'middle', weight: 'bold', fill: COLORS.disclaimer }, LEAD);
  const H = Math.ceil(end);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${s.toString()}${heads.toString()}</svg>`;
}

/** ATS wiring detail: every conductor and terminal, with the breaker feeding each side. */
function atsDiagram(v: V): string {
  const s = new Svg();
  const heads = new Svg();
  const { ac, poles } = v;
  // Phase colours are only for reading the drawing; the note below says to follow the site's own colour code.
  const wires: { t: string; c: string }[] = v.three
    ? [{ t: 'L1', c: '#c62828' }, { t: 'L2', c: '#b28704' }, { t: 'L3', c: '#1565c0' }, { t: 'N', c: '#616161' }]
    : [{ t: 'L', c: '#c62828' }, { t: 'N', c: '#616161' }];
  const step = v.three ? 7 : 12;
  const x1 = 35; // centre of the inverter side
  const x2 = 103; // centre of the grid side
  const xl = W / 2; // centre of the load side
  const at = (c: number, k: number) => c + (k - (wires.length - 1) / 2) * step;
  const src = (cx: number, t: string, sub: string, color: string) => {
    panelBox(s, heads, cx - 32, 11, 64, 13, t, color);
    s.text(cx, 21.2, sub, { size: T, anchor: 'middle' });
  };
  s.text(W / 2, 6, `ATS wiring detail · ${poles} ${v.ratingA} A`, { size: 5, anchor: 'middle', weight: 'bold', fill: NAVY });
  src(x1, 'INVERTER BACK-UP (LOAD) PORT', 'on normal days and in brownouts', AC);
  src(x2, 'MAIN PANEL (GRID)', `${v.du}, used when the inverter is off`, '#455a64');
  const mcbY = 34;
  const atsY = 62;
  for (const [cx, name] of [[x1, 'Load-out MCB'], [x2, 'Bypass MCB']] as const) {
    wires.forEach((w, k) => s.line(at(cx, k), 24, at(cx, k), atsY, wire(w.c)));
    s.rect(at(cx, 0) - 3, mcbY, (wires.length - 1) * step + 6, 11, { fill: '#fff', stroke: '#111', width: 0.45 }, 0.8);
    s.lines(cx, mcbY + 4.8, v.three ? [name, `${poles} ${ac.breakerA} A`] : [`${ac.breakerA} A`, poles], { size: v.three ? 2.7 : T, anchor: 'middle', weight: 'bold' }, LEAD);
    if (!v.three) s.text(at(cx, 1) + 5, mcbY + 6.6, name, { size: T });
    s.text(at(cx, wires.length - 1) + 2, 53, `${mm2(ac.mm2)} THHN`, { size: T, fill: AC, weight: 'bold' });
  }
  // The switch
  const atsH = 44;
  s.rect(3, atsY, W - 6, atsH, { fill: '#f8fafc', stroke: NAVY, width: 0.7 }, 1.5);
  const term = (x: number, y: number, t: string, c: string, below: boolean) => {
    s.circle(x, y, 1.5, { fill: '#fff', stroke: c, width: 0.7 });
    s.text(x, below ? y + 5.4 : y - 2.8, t, { size: T, anchor: 'middle', weight: 'bold', fill: c });
  };
  const inY = atsY + 4;
  const outY = atsY + atsH - 4;
  wires.forEach((w, k) => {
    for (const cx of [x1, x2]) {
      s.line(at(cx, k), atsY, at(cx, k), inY, wire(w.c));
      term(at(cx, k), inY, w.t, w.c, true);
    }
    s.line(at(xl, k), outY, at(xl, k), outY + 12, wire(w.c));
    term(at(xl, k), outY, w.t, w.c, false);
  });
  s.text(x1, inY + 11, 'NORMAL (source 1)', { size: 3.2, anchor: 'middle', weight: 'bold', fill: AC });
  s.text(x2, inY + 11, 'RESERVE (source 2)', { size: 3.2, anchor: 'middle', weight: 'bold', fill: '#455a64' });
  // One symbolic pole set: contact resting on the inverter side, never on both
  const cy = inY + 15;
  s.circle(xl - 12, cy, 0.9, { fill: '#111' });
  s.circle(xl + 12, cy, 0.9, { stroke: '#111', width: 0.5 });
  s.circle(xl, cy + 8, 0.9, { fill: '#111' });
  s.line(xl, cy + 8, xl - 12, cy, { width: 0.9 });
  s.line(xl, cy + 8, xl + 12, cy, { width: 0.5, dash: '1.3 1' });
  s.text(5.5, cy + 10, 'all poles move together,', { size: T, fill: '#333' });
  s.text(5.5, cy + 14, 'never both sources at once', { size: T, fill: '#333' });
  s.text(W - 5.5, cy + 10, 'AUTO / MANUAL selector', { size: T, fill: '#333', anchor: 'end' });
  s.text(W - 5.5, cy + 14, 'handle for hand operation', { size: T, fill: '#333', anchor: 'end' });
  s.text(at(xl, wires.length - 1) + 5, outY + 1, 'LOAD', { size: 3.2, weight: 'bold', fill: NAVY });
  // Load side
  const ly = atsY + atsH + 8;
  s.text(at(xl, wires.length - 1) + 3, ly - 2.4, `${mm2(ac.mm2)} THHN`, { size: T, fill: AC, weight: 'bold' });
  panelBox(s, heads, xl - 34, ly, 68, 15, 'ESSENTIAL-LOADS PANEL', AC);
  s.text(xl, ly + 11, `RCCB ${poles} ${v.rccbA} A, 30 mA, type A`, { size: T, anchor: 'middle', weight: 'bold' });
  // Earth goes straight through, past the switch
  s.path([[x1 - 32, 20], [1.2, 20], [1.2, ly + 11], [xl - 34, ly + 11]], { stroke: COLORS.earth, width: 0.8 });
  s.earth(x2 + 26, 24, COLORS.earth);
  s.text(3, ly + 9, `green ${mm2(v.egcAc)}`, { size: T, fill: COLORS.earth, weight: 'bold' });
  const y = s.lines(W / 2, ly + 21, [
    'Green (earth) wire is never switched. It bypasses the ATS.',
    ...(v.three ? [] : ['If the service is two hot lines, read N as L2 and ask the PEE about earthing.']),
    'Terminal names and positions differ by brand: follow the ATS manual.',
  ], { size: T, anchor: 'middle' }, LEAD);
  const end = s.lines(W / 2, y + 1.5, wrap(PEE_DISCLAIMER, W - 8, T), { size: T, anchor: 'middle', weight: 'bold', fill: COLORS.disclaimer }, LEAD);
  const H = Math.ceil(end);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="ATS wiring detail" font-family="Arial, Helvetica, sans-serif"><rect width="${W}" height="${H}" fill="#fff"/>${s.toString()}${heads.toString()}</svg>`;
}

const atsNotes = (v: V): string[] => [
  'Normal day and brownout: the loads stay on the inverter. The inverter does the brownout backup itself, so the ATS does not move.',
  `Inverter off or faulty: the ATS moves the loads to ${v.du} when the grid is there, then goes back when the inverter output returns.`,
  'Expect a short blink when it transfers. Check the transfer time on the ATS datasheet for computers and CCTV.',
  'Buy one marked for 60 Hz and for this current, with electrical and mechanical interlock.',
  'It has no overload protection of its own: keep the load-out and bypass breakers on both inputs.',
  'For service, set it to MANUAL and lock both breakers off. The ATS is not a safety isolator.',
];

/** The schematic diagram and protection lists of one design option. */
export function schematic(i: DrawingSetInput): Schematic {
  const v = values(i);
  const blocking = v.o.checks.filter((c) => c.status === 'fail' && !i.overrides?.[c.code]).map((c) => c.code);
  const title = `Schematic diagram · ${v.inv.acKw} kW ${v.three ? 'three-phase' : 'single-phase'}`;
  const subtitle =
    `${i.option.label} option · ${v.o.production.panels} × ${panelLabel(i.panel)} = ${n1(v.o.production.kWp)} kWp` +
    (v.bat ? ` · ${n1(v.o.batteryCount * v.bat.kwh)} kWh battery` : ' · no battery');
  return { title, subtitle, svg: diagram(i, v, title, subtitle, blocking), ...(v.ats ? { atsSvg: atsDiagram(v) } : {}), atsNotes: v.ats ? atsNotes(v) : [], boxes: boxes(i, v), holdPoints: holdPoints(i, v), blocking };
}

/** Printable HTML, A4 portrait on white: the diagram, then the protection lists for the DC and AC boxes. */
export function schematicHtml(i: DrawingSetInput): string {
  const d = schematic(i);
  const p = i.project;
  const client = p.clientName || 'Untitled project';
  const logo = p.logoUrl && /^(https:|data:image\/(png|jpeg);)/.test(p.logoUrl) ? `<img src="${esc(p.logoUrl)}" alt="">` : '';
  const pages = d.atsSvg ? 4 : 3;
  const page = (n: number, title: string, body: string) => `<section class="page"><header><div><h1>${esc(title)}</h1><p>${esc(client)}${p.siteAddress?.trim() ? ` · ${esc(p.siteAddress)}` : ''} · ${esc(i.option.label)} option · Rev ${esc(p.revision)} · ${esc(p.date)}</p></div>${logo}</header>
<main>${d.blocking.length && n > 1 ? `<p class="stop">DO NOT INSTALL: red safety checks open (${esc(d.blocking.join(', '))})</p>` : ''}${body}</main>
<footer><b>${esc(PEE_DISCLAIMER)}</b><span>${p.companyName ? `${esc(p.companyName)} · ` : ''}ARMINO4 Solar Edition · Page ${n} of ${pages}</span></footer></section>`;
  const table = (b: SchematicBox) =>
    `<h2>${esc(b.title)}</h2><table><thead><tr><th>Device</th><th>Size to install</th><th>Qty</th><th>Wire</th><th>Why this size</th></tr></thead><tbody>${b.devices
      .map((x) => `<tr><td>${esc(x.item)}</td><td><b>${esc(x.rating)}</b></td><td>${esc(x.qty)}</td><td>${esc(x.wire ?? '')}</td><td>${esc(x.why)}</td></tr>`)
      .join('')}</tbody></table>`;
  const list = (xs: string[]) => `<ol>${xs.map((h) => `<li>${esc(h)}</li>`).join('')}</ol>`;
  const of = (...ids: SchematicBox['id'][]) => d.boxes.filter((b) => ids.includes(b.id)).map(table).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(`Schematic diagram · ${client} · ${i.option.label} · Rev ${p.revision}`)}</title><style>
@page { size: A4 portrait; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; background: #fff; color: #111; font-family: Arial, Helvetica, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.page { width: 210mm; height: 296mm; padding: 9mm 11mm 8mm; display: flex; flex-direction: column; break-after: page; overflow: hidden; }
.page:last-child { break-after: auto; }
header { display: flex; justify-content: space-between; gap: 6mm; border-bottom: .5mm solid ${NAVY}; padding-bottom: 2mm; }
header img { height: 12mm; max-width: 42mm; object-fit: contain; }
h1 { font-size: 14pt; margin: 0; color: ${NAVY}; } header p { margin: 1mm 0 0; font-size: 9pt; }
main { flex: 1; min-height: 0; padding: 2mm 0; }
main svg { display: block; width: 100%; height: 100%; }
.ats { height: 178mm; margin-top: 3mm; }
h2 { font-size: 11pt; margin: 4mm 0 1.5mm; color: ${NAVY}; }
table { width: 100%; border-collapse: collapse; font-size: 8.5pt; table-layout: fixed; }
th, td { border: .2mm solid #999; padding: 1.2mm 1.5mm; text-align: left; vertical-align: top; } th { background: #e8eef5; }
th:nth-child(1) { width: 20%; } th:nth-child(2) { width: 22%; } th:nth-child(3) { width: 15%; } th:nth-child(4) { width: 19%; }
ol { margin: 0; padding-left: 5mm; font-size: 9pt; line-height: 1.4; }
.stop { margin: 1mm 0 0; padding: 1.5mm; border: .4mm solid #b00020; color: #b00020; font-weight: bold; font-size: 9pt; }
footer { border-top: .3mm solid #999; padding-top: 1.5mm; font-size: 8pt; display: flex; justify-content: space-between; gap: 4mm; } footer b { color: #b00020; } footer span { text-align: right; white-space: nowrap; }
</style></head><body>${page(1, 'Schematic diagram', d.svg)}${d.atsSvg ? page(2, 'Automatic transfer switch (ATS)', `<div class="ats">${d.atsSvg}</div><h2>How it works and what to check</h2>${list(d.atsNotes)}`) : ''}${page(pages - 1, 'Breakers and protection: DC side and earthing', of('pv', 'battery', 'earth'))}${page(
    pages,
    'Breakers and protection: AC side',
    `${of('solarAc', 'main', 'backup')}<h2>Confirm on site first</h2>${list(d.holdPoints)}`,
  )}</body></html>`;
}
