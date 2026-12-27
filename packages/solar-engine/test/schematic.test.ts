import { describe, expect, it } from 'vitest';
import {
  acProtection,
  batteryProtection,
  buildBom,
  computeProject,
  deye12,
  deye202612,
  drawingSet,
  PEE_DISCLAIMER,
  schematic,
  schematicHtml,
  type DrawingSetInput,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const best = computeProject(REV_B_INPUT).options.find((o) => o.option.label === 'Best')!.option;
const input = (over: Partial<DrawingSetInput> = {}): DrawingSetInput => ({
  option: best,
  panel: REV_B_INPUT.panel,
  battery: REV_B_INPUT.battery,
  surfaces: REV_B_INPUT.surfaces,
  supplyPhase: 'single',
  project: { clientName: 'Reference residence', siteAddress: 'Metro Manila', companyName: 'Test Installer', revision: 'A', date: '2026-12-25' },
  ...over,
});
const text = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');
const device = (d: ReturnType<typeof schematic>, box: string, item: string) => d.boxes.find((b) => b.id === box)!.devices.find((x) => x.item.includes(item))!;

describe('schematic diagram per design option', () => {
  const d = schematic(input());

  it('shows the Rev B protection, the same as the permit sheets', () => {
    expect(device(d, 'pv', 'fuse')).toMatchObject({ rating: '25 A, 1000 V DC', qty: '8 (+ and − of 4 strings)' });
    expect(device(d, 'pv', 'surge').rating).toContain('600 V DC');
    expect(device(d, 'battery', 'breaker')).toMatchObject({ rating: '2P 300 A, ≥ 80 V DC, lockable', wire: '120 mm² flexible copper, under 2 m' });
    expect(device(d, 'battery', 'fuse').rating).toBe('150 A');
    expect(device(d, 'main', 'Solar feed')).toMatchObject({ rating: '2P 100 A, curve C, 10 kA', wire: 'THHN 30 mm² (L + N) + 8.0 mm² green' });
    expect(device(d, 'earth', 'battery').rating).toBe('22 mm²');
    const sheets = drawingSet(input()).map((s) => text(s.svg));
    for (const t of ['gPV 25 A', '600 V DC class']) expect(sheets[2]).toContain(t);
    for (const t of ['300 A', '150 A', '120 mm²', '35 mm²', '22 mm²']) expect(sheets[3]).toContain(t);
    for (const t of ['2P 100 A', '30 mm²', '8.0 mm²', 'RCCB 2P 100 A']) expect(sheets[4]).toContain(t);
    const svg = text(d.svg);
    for (const t of ['Fuse 25 A gPV', '2P 300 A', 'Class T 150 A', '120 mm²', '2P 100 A', 'RCCB 2P 100 A', 'CHANGEOVER I-0-II', 'A1 · 8 in series', 'B2 · 4 in series', PEE_DISCLAIMER.split(' ')[0]!]) expect(svg).toContain(t);
  });

  it('keeps breaker, changeover and RCCB sizes equal on the schematic, sheet E-5 and the purchasing list', () => {
    for (const inverter of [best.inverter, ...Object.values(deye12), ...Object.values(deye202612)].flat().filter((x: any) => x?.mpptCount && x.model) as (typeof best.inverter)[]) {
      const i = input({ option: { ...best, inverter } });
      const s = schematic(i);
      const e5 = text(drawingSet(i)[4]!.svg);
      const list = buildBom({ panel: i.panel, inverter, battery: i.battery, batteryCount: 2, totalPanels: 24, strings: best.strings, rows: [], prices: [], assumptions: best.assumptions }).lines;
      const line = (id: string) => list.find((l) => l.itemId === id)!.description;
      const amps = (r: string) => r.match(/(\d+) A/)![1];
      expect(line(`ac-mcb-${acProtection(inverter).breakerA}`)).toContain(`MCB ${amps(device(s, 'main', 'Solar feed').rating)} A`);
      // Quantities too (Billy 2026-12-25): 3 AC breakers (solar feed, bypass feed, load-out), 1 DC isolator per string
      const qty = (id: string) => list.find((l) => l.itemId === id)!.qty;
      const mcbs = s.boxes.filter((b) => b.id === 'main' || b.id === 'solarAc').flatMap((b) => b.devices).filter((x) => /feed breaker|Load-out/.test(x.item));
      expect(qty(`ac-mcb-${acProtection(inverter).breakerA}`)).toBe(mcbs.length);
      expect(String(qty('dc-isolator'))).toBe(device(s, 'pv', 'isolator').qty.split(' ')[0]);
      const sw = amps(device(s, 'solarAc', 'Changeover').rating);
      expect(line('bypass-switch')).toContain(`(I-0-II) ${sw} A`);
      expect(e5).toContain(`${sw} A I-0-II`);
      const rccb = device(s, 'backup', 'RCCB').rating;
      expect(line('rccb')).toContain(`${amps(rccb)} A`);
      expect(e5).toContain(`RCCB ${rccb.split(',')[0]}`);
      if (inverter.batteryClass) expect(device(s, 'battery', 'breaker').rating).toContain(`${batteryProtection(inverter, i.battery, 2).mccbA} A`);
    }
  });

  it('draws the ATS on the schematic, its wiring detail, E-5 and the purchasing list with one rating', () => {
    for (const inverter of [best.inverter, ...Object.values(deye12), ...Object.values(deye202612)].flat().filter((x: any) => x?.mpptCount && x.model) as (typeof best.inverter)[]) {
      const assumptions = { ...best.assumptions, transferSwitch: 'ats' as const };
      const i = input({ option: { ...best, inverter, assumptions } });
      const s = schematic(i);
      const amps = Number(device(s, 'solarAc', 'ATS').rating.match(/(\d+) A/)![1]);
      const ac = acProtection(inverter);
      expect(amps).toBeGreaterThanOrEqual(Math.max(ac.breakerA, ac.passThroughA ?? 0));
      const list = buildBom({ panel: i.panel, inverter, battery: i.battery, batteryCount: 2, totalPanels: 24, strings: best.strings, rows: [], prices: [], assumptions }).lines;
      expect(list.filter((l) => l.itemId.startsWith('ats-')).map((l) => [l.itemId, l.qty])).toEqual([[`ats-${inverter.phase === 'three' ? 4 : 2}p-${amps}`, 1]]);
      expect(list.some((l) => l.itemId === 'bypass-switch')).toBe(false);
      const e5 = text(drawingSet(i)[4]!.svg);
      expect(e5).toContain('ATS (automatic)');
      expect(e5).toContain(`P ${amps} A`);
      expect(e5).not.toContain('Changeover');
      expect(text(s.svg)).toContain('ATS (AUTOMATIC)');
      for (const t of ['NORMAL (source 1)', 'RESERVE (source 2)', 'LOAD', `P ${amps} A`]) expect(text(s.atsSvg!)).toContain(t);
      expect(schematicHtml(i)).toContain('Page 4 of 4');
    }
    expect(d.atsSvg).toBeUndefined();
  });

  it('prints counts beside the DC symbols that add up to the device list, for 1 to 4 MPPTs', () => {
    const str = (mppt: number, inp: number) => ({ ...best.strings[0]!, mppt, input: inp });
    for (const strings of [best.strings, [str(1, 1)], [str(1, 1), str(1, 2), str(2, 1)], [str(1, 1), str(2, 1), str(3, 1), str(3, 2)], [1, 2, 3, 4].map((m) => str(m, 1))]) {
      const s = schematic(input({ option: { ...best, strings } }));
      const svg = text(s.svg).replace(/\s+/g, ' ');
      const sum = (re: RegExp) => [...svg.matchAll(re)].reduce((t, m) => t + Number(m[1]), 0);
      const listed = (item: string) => Number(device(s, 'pv', item).qty.split(' ')[0]);
      expect(sum(/(\d+) pcs?: \+ and −/g)).toBe(listed('fuse'));
      expect(sum(/(\d+) pcs?: 1 per string/g)).toBe(listed('isolator'));
      expect(sum(/(\d+) pcs?: 1 per MPPT/g)).toBe(listed('surge'));
      expect(svg).toContain('2 pcs: 1 per battery');
    }
  });

  it('stamps the diagram while a red check has no override', () => {
    const fail = { ...best, checks: [{ code: 'STRING_VOC', status: 'fail' as const, message: 'x' }] };
    expect(schematic(input({ option: fail })).svg).toContain('DO NOT INSTALL');
    const ok = schematic(input({ option: fail, overrides: { STRING_VOC: { by: 'PEE', reason: 'checked' } } }));
    expect(ok.blocking).toEqual([]);
    expect(ok.svg).not.toContain('DO NOT INSTALL');
  });

  it('drops the battery box without a battery, and uses 4-pole devices on three-phase', () => {
    const none = schematic(input({ option: { ...best, batteryCount: 0 } }));
    expect(none.boxes.map((b) => b.id)).toEqual(['pv', 'solarAc', 'main', 'backup', 'earth']);
    expect(text(none.svg)).toContain('No battery in');
    expect(device(schematic(input({ supplyPhase: 'three' })), 'main', 'Solar feed').rating).toContain('4P');
  });

  it('prints three numbered A4 pages with the PEE disclaimer, and escapes typed text', () => {
    const html = schematicHtml(input({ project: { ...input().project, clientName: '<img src=x>' } }));
    expect(html).not.toContain('<img src=x>');
    for (const n of [1, 2, 3]) expect(html).toContain(`Page ${n} of 3`);
    expect(html.split(`<b>${PEE_DISCLAIMER}</b>`)).toHaveLength(4);
    expect(html).not.toContain('₱');
  });
});
