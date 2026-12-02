import { describe, expect, it } from 'vitest';
import {
  computeProject,
  drawingSet,
  drawingSetHtml,
  egcMm2,
  namedStrings,
  PEE_DISCLAIMER,
  voltageDropPct,
  dcSpdClassV,
  type DrawingSetInput,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const best = computeProject(REV_B_INPUT).options.find((o) => o.option.label === 'Best')!;
const input = (over: Partial<DrawingSetInput> = {}): DrawingSetInput => ({
  option: best.option,
  panel: REV_B_INPUT.panel,
  battery: REV_B_INPUT.battery,
  surfaces: REV_B_INPUT.surfaces,
  supplyPhase: 'single',
  project: { clientName: 'Reference residence', siteAddress: 'Metro Manila', companyName: 'Test Installer', revision: 'A', date: '2026-12-01' },
  ...over,
});
const text = (svg: string) => svg.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');

describe('permit drawing set (doc 05 E-1 … E-7) for the Rev B design', () => {
  const sheets = drawingSet(input());

  it('has seven A4 landscape sheets, each with title block, page number, PEE seal box and the disclaimer', () => {
    expect(sheets.map((s) => s.number)).toEqual(['E-1', 'E-2', 'E-3', 'E-4', 'E-5', 'E-6', 'E-7']);
    sheets.forEach((s, k) => {
      expect(s.svg).toContain('viewBox="0 0 297 210"');
      const t = text(s.svg);
      expect(t).toContain(PEE_DISCLAIMER);
      expect(t).toContain(`${k + 1} of 7`);
      expect(t).toContain('PEE SEAL');
      expect(t).toContain('Reference residence');
      expect(t).toContain('Metro Manila');
      expect(t).toContain('Rev A');
    });
  });

  it('names the Rev B strings like the hand-made set: A1, A2 (Roof 1, MPPT 1) and B1, B2 (Roof 2, carport, MPPT 2)', () => {
    const s = namedStrings(input());
    expect(s.map((x) => `${x.name}:${x.series}:${x.surfaceName}`)).toEqual(['A1:8:Roof 1', 'A2:8:Roof 1', 'B1:4:Roof 2', 'B2:4:Carport']);
    expect(s[0]!.vocColdV).toBeCloseTo(8 * 49.2 * 1.02, 1);
    const e3 = text(sheets[2]!.svg);
    expect(e3).toContain('String A1 · Roof 1');
    expect(e3).toContain('String B2 · Carport');
    expect(e3).toContain('GoodWe ES Uniq 12 kW (GW12K-ES-C10)');
    expect(e3).toContain('600 V DC class');
  });

  it('labels every panel on the layout with its string and position', () => {
    const e2 = text(sheets[1]!.svg);
    for (const id of ['A1-1', 'A1-8', 'A2-8', 'B1-4', 'B2-1']) expect(e2).toContain(id);
    expect(e2).toContain('TCL TCL-MI615-DT210RP-66NS 615 W');
  });

  it('uses the engine protection sizes (125 % of the datasheet currents)', () => {
    const e4 = text(sheets[3]!.svg);
    expect(e4).toContain('300 A'); // GoodWe 240 A × 1.25 = 300 A MCCB
    expect(e4).toContain('120 mm²');
    expect(e4).toContain('22 mm² green'); // EGC for a 300 A OCPD
    const e5 = text(sheets[4]!.svg);
    expect(e5).toContain('2P 100 A'); // 75 A × 1.25 = 93.8 A
    expect(e5).toContain('30 mm²');
  });

  it('marks every sheet NOT FOR PERMIT while a red check has no engineer override', () => {
    expect(best.option.checks.some((c) => c.code === 'BATTERY_COMPAT' && c.status === 'fail')).toBe(true);
    for (const s of sheets) expect(text(s.svg)).toContain('NOT FOR PERMIT');
    const ok = drawingSet(input({ overrides: { BATTERY_COMPAT: { by: 'Engr. Test', reason: 'Letter on file' } } }));
    for (const s of ok) expect(text(s.svg)).not.toContain('NOT FOR PERMIT');
  });

  it('computes voltage drop for each circuit on E-7', () => {
    expect(voltageDropPct(25, 14.72, 6, 291, false)).toBeCloseTo((2 * 25 * 14.72 * 0.021 * 100) / 6 / 291, 6);
    const e7 = text(sheets[6]!.svg);
    expect(e7).toContain('PV string A1 (Roof 1), at hot Vmp');
    expect(e7).toContain('Battery → inverter');
    expect(e7).not.toContain('✗');
  });

  it('escapes user text', () => {
    const s = drawingSet(input({ project: { clientName: '<b>x</b> & co', revision: 'A', date: '2026-12-01' } }));
    expect(s[0]!.svg).toContain('&lt;b&gt;x&lt;/b&gt; &amp; co');
    expect(s[0]!.svg).not.toContain('<b>x');
  });

  it('keeps sheet E-4 when the option has no battery', () => {
    const s = drawingSet(input({ battery: undefined }));
    expect(text(s[3]!.svg)).toContain('No battery in this design option');
  });

  it('prints as one HTML document with one A4 landscape page per sheet', () => {
    const html = drawingSetHtml(input());
    expect(html).toContain('size: A4 landscape');
    expect(html.match(/class="sheet"/g)).toHaveLength(7);
  });
});

describe('drawing helpers', () => {
  it('sizes the equipment grounding conductor per PEC Table 2.50.6.13 in PH sizes', () => {
    expect(egcMm2(20)).toBe(3.5);
    expect(egcMm2(63)).toBe(8);
    expect(egcMm2(100)).toBe(8);
    expect(egcMm2(250)).toBe(22); // Rev B battery circuit
    expect(egcMm2(300)).toBe(22);
    expect(egcMm2(400)).toBe(30);
  });
  it('picks the DC SPD class from 1.2 × cold Voc', () => {
    expect(dcSpdClassV(401)).toBe(600);
    expect(dcSpdClassV(600)).toBe(800);
    expect(dcSpdClassV(820)).toBe(1000);
  });
});

describe('installer logo on the sheets (company setup)', () => {
  const withLogo = (logoUrl: string) => input({ project: { ...input().project, logoUrl } });
  it('prints an https or data logo on every sheet, escaped', () => {
    const sheets = drawingSet(withLogo('https://x.supabase.co/storage/v1/object/public/company-logos/a/logo-1.png?a=1&b=2'));
    for (const s of sheets) expect(s.svg).toContain('href="https://x.supabase.co/storage/v1/object/public/company-logos/a/logo-1.png?a=1&amp;b=2"');
    expect(drawingSet(withLogo('data:image/png;base64,AAAA'))[0]!.svg).toContain('<image');
  });
  it('ignores other links and prints none without a logo', () => {
    expect(drawingSet(withLogo('javascript:alert(1)'))[0]!.svg).not.toContain('<image');
    expect(drawingSet(withLogo('http://plain.example/logo.png'))[0]!.svg).not.toContain('<image');
    expect(drawingSet(input())[0]!.svg).not.toContain('<image');
  });
});
