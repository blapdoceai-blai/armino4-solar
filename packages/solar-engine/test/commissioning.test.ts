import { describe, expect, it } from 'vitest';
import { assessEarthing, assessStrings, catalog, computeProject, expectedStrings, expectedVocAt, insulationTest } from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const better = computeProject(REV_B_INPUT).options[1]!.option;
const panel = REV_B_INPUT.panel;
const exp = expectedStrings(better.strings, panel, REV_B_INPUT.surfaces, better.assumptions);

describe('expected string values (from the Rev B design)', () => {
  it('lists every string once with a stable key and the surface name', () => {
    expect(exp.length).toBe(better.strings.length);
    expect(new Set(exp.map((e) => e.key)).size).toBe(exp.length);
    expect(exp[0]!.key).toMatch(/^M1-1a$/);
    expect(exp.every((e) => ['Roof 1', 'Roof 2', 'Carport'].includes(e.surfaceName))).toBe(true);
    expect(exp.reduce((n, e) => n + e.series, 0)).toBe(24);
  });
  it('Voc falls as the module heats up (datasheet coefficient)', () => {
    const at25 = expectedVocAt(10, panel, 25);
    expect(at25).toBeCloseTo(10 * panel.vocV, 6);
    const at55 = expectedVocAt(10, panel, 55);
    expect(at55).toBeCloseTo(10 * panel.vocV * (1 + ((panel.tempCoeffVocPct ?? -0.28) / 100) * 30), 6);
    expect(at55).toBeLessThan(at25);
  });
  it('insulation test voltage follows IEC 62446-1 Table 2', () => {
    expect(insulationTest(100)).toEqual({ testV: 250, minMOhm: 0.5 });
    expect(insulationTest(450)).toEqual({ testV: 500, minMOhm: 1 });
    expect(insulationTest(560)).toEqual({ testV: 1000, minMOhm: 1 });
  });
});

describe('readings vs design', () => {
  const e = exp[0]!;
  const inv = better.inverter;
  const good = (key: string, series: number) => ({
    key, vocV: expectedVocAt(series, panel, 50), moduleTempC: 50, iscA: panel.iscA * 0.8, irradianceWm2: 800, risoPosMOhm: 20, risoNegMOhm: 25, polarityOk: true,
  });

  it('good readings pass', () => {
    const a = assessStrings(exp, exp.map((x) => good(x.key, x.series)), panel, inv);
    expect(a.every((s) => s.status === 'pass')).toBe(true);
  });
  it('a missing panel fails the Voc check and names the count', () => {
    const r = { ...good(e.key, e.series), vocV: expectedVocAt(e.series - 1, panel, 50) };
    const s = assessStrings(exp, [r], panel, inv)[0]!;
    expect(s.status).toBe('fail');
    expect(s.checks.find((c) => c.code === 'VOC')!.message).toContain(`like ${e.series - 1} panels`);
    expect(Math.round(s.panelsImplied!)).toBe(e.series - 1);
  });
  it('no readings yet: to do, with the expected value shown', () => {
    const s = assessStrings(exp, [], panel, inv)[0]!;
    expect(s.status).toBe('todo');
    expect(s.checks[0]!.message).toContain('Expected about');
  });
  it('low insulation, reversed polarity and paralleled-looking current fail', () => {
    const s = assessStrings(exp, [{ ...good(e.key, e.series), risoNegMOhm: 0.3 }], panel, inv)[0]!;
    expect(s.checks.find((c) => c.code === 'RISO')!.status).toBe('fail');
    expect(assessStrings(exp, [{ ...good(e.key, e.series), polarityOk: false }], panel, inv)[0]!.status).toBe('fail');
    expect(assessStrings(exp, [{ ...good(e.key, e.series), iscA: panel.iscA * 1.9 }], panel, inv)[0]!.checks.find((c) => c.code === 'ISC')!.status).toBe('fail');
  });
  it('no module temperature or irradiance: yellow, asking for them', () => {
    const r = { ...good(e.key, e.series), vocV: e.vocStcV, moduleTempC: null, irradianceWm2: null };
    const s = assessStrings(exp, [r], panel, inv)[0]!;
    expect(s.status).toBe('warn');
  });
  it('earth electrode under 5 Ω passes, 5 Ω or more fails', () => {
    expect(assessEarthing(3.2).status).toBe('pass');
    expect(assessEarthing(5).status).toBe('fail');
    expect(assessEarthing(null).status).toBe('todo');
  });
});

it('uses the catalog panel spec', () => expect(catalog.TCL_615.tempCoeffVocPct).toBe(-0.25));
