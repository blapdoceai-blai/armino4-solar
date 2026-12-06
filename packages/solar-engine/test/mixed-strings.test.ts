import { describe, expect, it } from 'vitest';
import * as E from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

// JinKo JKM650N-66QL6-BDV (datasheet JKM650-670N-66QL6-BDV, STC), the panel Billy picked by hand on 2026-12-06.
const JINKO_650: E.PanelSpec = {
  id: 'jinko-650-test', brand: 'Jinko Solar', model: 'JKM650N-66QL6-BDV', watts: 650,
  vocV: 50.26, vmpV: 42.57, iscA: 15.98, impA: 15.27, tempCoeffVocPct: -0.24, tempCoeffPmaxPct: -0.26,
  maxSeriesFuseA: 35, lengthMm: 2382, widthMm: 1134, tier1: true,
};
const DEYE_10K = E.deye202612.DEYE_SG06_10K;
const roof = (maxPanels: number): E.ProjectSurface => ({ id: 's1', name: 'Surface 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels, panelsPerRow: 8 });
const best = (maxPanels: number) =>
  E.computeProject({ ...REV_B_INPUT, surfaces: [roof(maxPanels)], panel: JINKO_650, inverters: [DEYE_10K] }).options.find((o) => o.option.label === 'Best')!.option;

describe('different string lengths on different MPPTs (doc 02 §4, 2026-12-06)', () => {
  it('a 22- or 23-panel roof is filled, not cut to 21 (3 × 7)', () => {
    for (const n of [22, 23]) {
      const o = best(n);
      expect(o.production.panels).toBe(n);
      expect(o.unstrung.every((u) => u.panels === 0)).toBe(true);
      expect(o.checks.filter((c) => c.status === 'fail' && c.code !== 'BATTERY_COMPAT').map((c) => c.code)).toEqual([]);
    }
  });

  it('strings in parallel on one MPPT stay the same length; lengths only differ between MPPTs', () => {
    const o = best(22);
    const byMppt = new Map<number, number[]>();
    for (const s of o.strings) byMppt.set(s.mppt, [...(byMppt.get(s.mppt) ?? []), s.series]);
    for (const lens of byMppt.values()) expect(new Set(lens).size).toBe(1);
    expect(o.strings.reduce((t, s) => t + s.series, 0)).toBe(22);
    const alloc = new E.StringAllocator(JINKO_650, DEYE_10K, REV_B_INPUT.assumptions);
    for (const s of o.strings) {
      expect(s.series).toBeGreaterThanOrEqual(alloc.nMin);
      expect(s.series).toBeLessThanOrEqual(alloc.nMax);
    }
  });

  it('equal strings are still used when they fit (21 = 3 × 7, 24 = 3 × 8)', () => {
    expect(new Set(best(21).strings.map((s) => s.series))).toEqual(new Set([7]));
    expect(new Set(best(24).strings.map((s) => s.series))).toEqual(new Set([8]));
  });
});
