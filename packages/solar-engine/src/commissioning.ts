/**
 * Commissioning (doc 01 module 10, Phase 3): what each string should read on site, and how a reading
 * compares. The expected values come from the same design the permit drawings and quote use, so the
 * crew checks the system that was approved, string by string.
 *
 * Rules used (checked 2026-12-01):
 *  - IEC 62446-1:2016 (PV systems: testing, documentation): per-string Voc and Isc compared with the
 *    expected values, polarity, insulation resistance with the test voltage of its Table 2.
 *  - Drawing set E-3 note: strings of equal length should read within about 5 V of each other.
 *  - Drawing set E-6 / doc 02: one system earth, target < 5 Ω.
 */
import { designDcLimitV, stringVocCold } from './strings.js';
import type { Assumptions, CheckStatus, InverterSpec, PanelSpec, StringDef, Surface } from './types.js';

export const COMMISSIONING_RULES_CHECKED = '2026-12-01';

/** Fallback when the datasheet gives no Voc coefficient (typical n-type −0.25 to −0.30 %/°C). */
export const DEFAULT_TC_VOC_PCT = -0.28;
/** Earth electrode target, Ω (E-6 note, doc 02). */
export const EARTH_TARGET_OHM = 5;
/** Strings of the same length on one MPPT should agree within this, V (E-3 note). */
export const MATCH_TOLERANCE_V = 5;

export interface ExpectedString {
  /** Stable key for storing readings, e.g. "M1-1a" (MPPT 1, input 1, first string on it). */
  key: string;
  /** For people: "MPPT 1 · input 1 · string a". */
  label: string;
  mppt: number;
  input: number;
  series: number;
  surfaceId: string;
  surfaceName: string;
  /** Voc at 25 °C cell (STC), V. */
  vocStcV: number;
  /** Design cold Voc (series × Voc × cold factor), V: what the safety check used. */
  vocColdV: number;
  /** Isc at 1000 W/m², A. */
  iscStcA: number;
}

/** Every string of a design, keyed the same way every time the design is opened. */
export function expectedStrings(strings: StringDef[], panel: PanelSpec, surfaces: Pick<Surface, 'id' | 'name'>[], a: Assumptions): ExpectedString[] {
  const sorted = [...strings].sort((x, y) => x.mppt - y.mppt || x.input - y.input);
  const seen = new Map<string, number>();
  return sorted.map((s) => {
    const base = `M${s.mppt}-${s.input}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    const letter = String.fromCharCode(97 + n);
    return {
      key: `${base}${letter}`,
      label: `MPPT ${s.mppt} · input ${s.input} · string ${letter}`,
      mppt: s.mppt,
      input: s.input,
      series: s.series,
      surfaceId: s.surfaceId,
      surfaceName: surfaces.find((x) => x.id === s.surfaceId)?.name ?? s.surfaceId,
      vocStcV: s.series * panel.vocV,
      vocColdV: stringVocCold(s.series, panel, a),
      iscStcA: panel.iscA,
    };
  });
}

/** Expected open-circuit voltage at the measured module (back-of-panel) temperature. */
export function expectedVocAt(series: number, panel: PanelSpec, moduleTempC: number): number {
  const tc = panel.tempCoeffVocPct ?? DEFAULT_TC_VOC_PCT;
  return series * panel.vocV * (1 + (tc / 100) * (moduleTempC - 25));
}

/** Expected short-circuit current at the measured plane-of-array irradiance (temperature effect ignored, < 1 %). */
export function expectedIscAt(panel: PanelSpec, irradianceWm2: number): number {
  return (panel.iscA * irradianceWm2) / 1000;
}

/** IEC 62446-1:2016 Table 2: insulation test voltage and minimum resistance from the array's max voltage. */
export function insulationTest(maxVocV: number): { testV: number; minMOhm: number } {
  if (maxVocV < 120) return { testV: 250, minMOhm: 0.5 };
  if (maxVocV <= 500) return { testV: 500, minMOhm: 1 };
  return { testV: 1000, minMOhm: 1 };
}

export interface StringReading {
  key: string;
  vocV?: number | null;
  iscA?: number | null;
  moduleTempC?: number | null;
  irradianceWm2?: number | null;
  /** Insulation resistance, + and − to earth, MΩ. */
  risoPosMOhm?: number | null;
  risoNegMOhm?: number | null;
  polarityOk?: boolean | null;
}

export interface ReadingCheck {
  code: 'VOC' | 'VOC_LIMIT' | 'ISC' | 'RISO' | 'POLARITY' | 'MATCH';
  status: CheckStatus | 'todo';
  message: string;
}

export interface StringAssessment {
  expected: ExpectedString;
  reading: StringReading | null;
  /** Expected Voc at the reading's module temperature (else at 25 °C), V. */
  expectedVocV: number;
  expectedIscA: number | null;
  /** Voc reading ÷ one panel's expected Voc: shows a missing or extra panel at a glance. */
  panelsImplied: number | null;
  checks: ReadingCheck[];
  /** Worst check; 'todo' while readings are missing. */
  status: CheckStatus | 'todo';
}

const pct = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(1)}%`;
const f1 = (x: number) => x.toFixed(1);
const has = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x);

const RANK: Record<StringAssessment['status'], number> = { pass: 0, todo: 1, warn: 2, fail: 3 };
export const worst = (xs: StringAssessment['status'][]): StringAssessment['status'] =>
  xs.reduce<StringAssessment['status']>((w, x) => (RANK[x] > RANK[w] ? x : w), 'pass');

/**
 * Compares one string's readings with the design.
 * Voc: the implied panel count must equal the design (catches a missing panel, a short or a wrong
 * string), then within ±5 % of expected passes, otherwise warn. Over the inverter's design DC limit fails.
 * Isc (with irradiance): within ±10 % passes, ±20 % warns, beyond fails. Without irradiance it is only
 * checked against 1.25 × panel Isc.
 */
export function assessString(e: ExpectedString, r: StringReading | null, panel: PanelSpec, inv: InverterSpec, maxArrayVocV: number): StringAssessment {
  const checks: ReadingCheck[] = [];
  const tempKnown = has(r?.moduleTempC);
  const expectedVocV = expectedVocAt(e.series, panel, tempKnown ? r!.moduleTempC! : 25);
  const expectedIscA = has(r?.irradianceWm2) && r!.irradianceWm2! > 0 ? expectedIscAt(panel, r!.irradianceWm2!) : null;
  let panelsImplied: number | null = null;

  if (!r || !has(r.vocV)) {
    checks.push({ code: 'VOC', status: 'todo', message: `Measure Voc. Expected about ${f1(expectedVocV)} V at ${tempKnown ? r!.moduleTempC : 25} °C module temperature.` });
  } else {
    const perPanel = expectedVocAt(1, panel, tempKnown ? r.moduleTempC! : 25);
    panelsImplied = r.vocV / perPanel;
    const dev = r.vocV / expectedVocV - 1;
    const limit = designDcLimitV(inv);
    if (r.vocV >= limit) {
      checks.push({ code: 'VOC_LIMIT', status: 'fail', message: `${f1(r.vocV)} V is at or over the inverter's ${limit} V limit. Keep the isolator off and recheck the panel count.` });
    }
    if (Math.abs(panelsImplied - e.series) >= 0.6) {
      checks.push({
        code: 'VOC',
        status: 'fail',
        message: `${f1(r.vocV)} V reads like ${Math.round(panelsImplied)} panels, the design has ${e.series}. Look for a missing, shorted or extra panel, or a wrong connector.`,
      });
    } else if (Math.abs(dev) <= 0.05) {
      checks.push({ code: 'VOC', status: tempKnown ? 'pass' : 'warn', message: `${f1(r.vocV)} V vs ${f1(expectedVocV)} V expected (${pct(dev)}).${tempKnown ? '' : ' Enter the module temperature for an exact comparison.'}` });
    } else {
      checks.push({ code: 'VOC', status: 'warn', message: `${f1(r.vocV)} V vs ${f1(expectedVocV)} V expected (${pct(dev)}). More than 5 % off: check the module temperature and the meter, then look for a weak panel.` });
    }
  }

  if (!r || !has(r.iscA)) {
    checks.push({ code: 'ISC', status: 'todo', message: 'Measure Isc (short-circuit current) with a DC clamp meter or PV tester.' });
  } else if (r.iscA > panel.iscA * 1.25) {
    checks.push({ code: 'ISC', status: 'fail', message: `${f1(r.iscA)} A is more than 1.25 × the panel's ${panel.iscA} A Isc: two strings may be paralleled by mistake.` });
  } else if (expectedIscA == null) {
    checks.push({ code: 'ISC', status: 'warn', message: `${f1(r.iscA)} A. Enter the irradiance (W/m²) to compare with the expected current.` });
  } else {
    const dev = r.iscA / expectedIscA - 1;
    const st: CheckStatus = Math.abs(dev) <= 0.1 ? 'pass' : Math.abs(dev) <= 0.2 ? 'warn' : 'fail';
    checks.push({
      code: 'ISC',
      status: st,
      message: `${f1(r.iscA)} A vs ${f1(expectedIscA)} A expected at ${r.irradianceWm2} W/m² (${pct(dev)}).${st === 'pass' ? '' : ' Check for shading, soiling, a bad connector or a low irradiance reading.'}`,
    });
  }

  const iso = insulationTest(maxArrayVocV);
  if (!r || !has(r.risoPosMOhm) || !has(r.risoNegMOhm)) {
    checks.push({ code: 'RISO', status: 'todo', message: `Test insulation + and − to earth at ${iso.testV} V DC; at least ${iso.minMOhm} MΩ each.` });
  } else {
    const low = Math.min(r.risoPosMOhm, r.risoNegMOhm);
    checks.push({
      code: 'RISO',
      status: low >= iso.minMOhm ? 'pass' : 'fail',
      message:
        low >= iso.minMOhm
          ? `+ ${r.risoPosMOhm} MΩ, − ${r.risoNegMOhm} MΩ at ${iso.testV} V (min ${iso.minMOhm} MΩ).`
          : `${low} MΩ is under ${iso.minMOhm} MΩ: find the earth fault (damaged cable, wet connector) before energising.`,
    });
  }

  if (!r || r.polarityOk == null) checks.push({ code: 'POLARITY', status: 'todo', message: 'Check polarity at the isolator before connecting.' });
  else checks.push({ code: 'POLARITY', status: r.polarityOk ? 'pass' : 'fail', message: r.polarityOk ? 'Polarity correct.' : 'Polarity reversed: swap before connecting the inverter.' });

  return { expected: e, reading: r, expectedVocV, expectedIscA, panelsImplied, checks, status: worst(checks.map((c) => c.status)) };
}

/** Strings of the same length on one MPPT should read within MATCH_TOLERANCE_V of each other (E-3). */
export function matchChecks(list: StringAssessment[]): Map<string, ReadingCheck> {
  const out = new Map<string, ReadingCheck>();
  const groups = new Map<string, StringAssessment[]>();
  for (const s of list) {
    if (!s.reading || !has(s.reading.vocV)) continue;
    const g = `${s.expected.mppt}:${s.expected.series}`;
    groups.set(g, [...(groups.get(g) ?? []), s]);
  }
  for (const g of groups.values()) {
    if (g.length < 2) continue;
    const vs = g.map((s) => s.reading!.vocV!);
    const spread = Math.max(...vs) - Math.min(...vs);
    for (const s of g)
      out.set(s.expected.key, {
        code: 'MATCH',
        status: spread <= MATCH_TOLERANCE_V ? 'pass' : 'warn',
        message: `Strings on MPPT ${s.expected.mppt} differ by ${f1(spread)} V (aim ≤ ${MATCH_TOLERANCE_V} V).`,
      });
  }
  return out;
}

/** Assesses every string, adding the same-MPPT match check. */
export function assessStrings(expected: ExpectedString[], readings: StringReading[], panel: PanelSpec, inv: InverterSpec): StringAssessment[] {
  const maxVoc = Math.max(0, ...expected.map((e) => e.vocColdV));
  const list = expected.map((e) => assessString(e, readings.find((r) => r.key === e.key) ?? null, panel, inv, maxVoc));
  const match = matchChecks(list);
  return list.map((s) => {
    const m = match.get(s.expected.key);
    if (!m) return s;
    const checks = [...s.checks, m];
    return { ...s, checks, status: worst(checks.map((c) => c.status)) };
  });
}

export function assessEarthing(ohm: number | null | undefined): { status: CheckStatus | 'todo'; message: string } {
  if (!has(ohm)) return { status: 'todo', message: `Measure the earth electrode with a 3-pole tester; target under ${EARTH_TARGET_OHM} Ω.` };
  return ohm < EARTH_TARGET_OHM
    ? { status: 'pass', message: `${ohm} Ω, under the ${EARTH_TARGET_OHM} Ω target.` }
    : { status: 'fail', message: `${ohm} Ω is not under ${EARTH_TARGET_OHM} Ω: add a rod or enhancement compound and measure again (E-6).` };
}
