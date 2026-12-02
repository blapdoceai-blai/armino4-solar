import { describe, expect, it } from 'vitest';
import { catalog, deye202612, offers, proposeStrings, runSafetyChecks } from '../src/index.js';
import { A, PANEL, SURFACES } from './fixtures.js';

const { DEYE_2026_12_INVERTERS, SOURCES, DEYE_SG06_10K, DEYE_SG06_12K } = deye202612;

describe('Deye hybrids One Solar sells (2026-12-01)', () => {
  it('matches each size to the MPPT currents on the store list, at the store price', () => {
    const want: [string, number, number[], number][] = [
      ['deye-sun-6k-sg06lp1', 6, [18, 18], 45000],
      ['deye-sun-8k-sg02lp1', 8, [26, 26], 60000],
      ['deye-sun-10k-sg06lp1', 10, [36, 18, 18], 75000],
      ['deye-sun-12k-sg06lp1', 12, [36, 36, 18], 85000],
      ['deye-sun-16k-sg01lp1-am3', 16, [36, 36, 36], 125000],
      ['deye-sun-18k-sg01lp1-am3', 18, [36, 36, 36], 135000],
    ];
    for (const [id, kw, amps, price] of want) {
      const inv = DEYE_2026_12_INVERTERS.find((x) => x.id === id)!;
      expect(inv.acKw).toBe(kw);
      expect(inv.mpptCount).toBe(amps.length);
      expect(amps.map((_, i) => inv.mppts?.[i]?.maxInputCurrentA ?? inv.maxInputCurrentPerMpptA)).toEqual(amps);
      expect(inv.phase).toBe('single');
      expect(inv.batteryClass).toBe('LV');
      expect(offers.OFFERS.find((o) => o.itemId === id)?.unitPricePhp).toBe(price);
    }
  });
  it('marks only the 6 and 8 kW (no datasheet yet) as unverified', () => {
    for (const x of DEYE_2026_12_INVERTERS) {
      const unverified = x.id === 'deye-sun-6k-sg06lp1' || x.id === 'deye-sun-8k-sg02lp1';
      expect(x.model.includes('unverified')).toBe(unverified);
      expect(/^UNVERIFIED/.test(SOURCES[x.id]!)).toBe(unverified);
    }
  });
  it('reads the SG06LP1-CM3 and SG01LP1-AM3-P sheets', () => {
    expect(DEYE_SG06_10K.mppts).toEqual([
      { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 },
      { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
      { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
    ]);
    expect(DEYE_SG06_12K.mppts?.map((m) => m.inputs)).toEqual([2, 2, 1]);
    expect([DEYE_SG06_10K.maxBatteryCurrentA, DEYE_SG06_12K.maxBatteryCurrentA]).toEqual([220, 250]);
    expect([DEYE_SG06_10K.acPassThroughA, DEYE_SG06_12K.acPassThroughA]).toEqual([65, 70]);
    const am3 = DEYE_2026_12_INVERTERS.filter((x) => x.id.endsWith('-am3'));
    expect(am3.map((x) => [x.maxBatteryCurrentA, x.maxAcInputA, x.acPassThroughA, x.maxPvKwp])).toEqual([
      [290, 80, 100, 32],
      [380, 90, 200, 36],
    ]);
  });
});

describe('Uneven MPPTs (Deye SUN-10K-SG06LP1: 36 + 18 + 18 A)', () => {
  const surf = SURFACES[0]!.id;
  it('puts two strings on the 2-input 36 A tracker and single strings on the 18 A ones', () => {
    const { strings, unstrung } = proposeStrings([{ surfaceId: surf, panels: 16 }], SURFACES, PANEL, DEYE_SG06_10K, A);
    expect(unstrung).toEqual([]);
    expect(strings.map((s) => [s.mppt, s.input])).toEqual([[1, 1], [1, 2]]);
  });
  it('spreads 3 and 4 strings as 2+1 and 2+1+1, never 2 strings on an 18 A tracker', () => {
    for (const [panels, want] of [[24, [2, 1, 0]], [32, [2, 1, 1]]] as const) {
      const { strings, unstrung } = proposeStrings([{ surfaceId: surf, panels }], SURFACES, PANEL, DEYE_SG06_10K, A);
      expect(unstrung).toEqual([]);
      expect([1, 2, 3].map((m) => strings.filter((s) => s.mppt === m).length)).toEqual(want);
    }
  });
  it('checks each tracker against its own limits', () => {
    const { strings } = proposeStrings([{ surfaceId: surf, panels: 32 }], SURFACES, PANEL, DEYE_SG06_10K, A);
    const res = runSafetyChecks({
      supplyPhase: 'single',
      panel: PANEL,
      inverter: DEYE_SG06_10K,
      battery: catalog.TIANNENG_16,
      strings,
      totalPanels: 32,
      surfaces: SURFACES,
      assumptions: A,
    } as Parameters<typeof runSafetyChecks>[0]);
    const isc = res.filter((r) => r.code.startsWith('ISC_MPPT'));
    expect(isc.map((r) => [r.code, r.limit, r.status])).toEqual([
      ['ISC_MPPT1', 54, 'pass'],
      ['ISC_MPPT2', 27, 'pass'],
      ['ISC_MPPT3', 27, 'pass'],
    ]);
    expect(res.filter((r) => r.code.startsWith('INPUT_EXISTS'))).toEqual([]);
    // Two strings on an 18 A tracker are refused by the checks.
    const bad = strings.map((s) => (s.mppt === 1 ? { ...s, mppt: 2 } : s));
    const res2 = runSafetyChecks({ supplyPhase: 'single', panel: PANEL, inverter: DEYE_SG06_10K, battery: catalog.TIANNENG_16, strings: bad, totalPanels: 32, surfaces: SURFACES, assumptions: A } as Parameters<typeof runSafetyChecks>[0]);
    expect(res2.some((r) => r.code === 'INPUT_EXISTS_MPPT2' && r.status === 'fail')).toBe(true);
  });
});

describe('SOFAR HYD-8K-LS1-PRO uneven MPPTs (2 strings 32 A + 1 string 20 A)', () => {
  it('can now put two strings on MPPT 1 and checks each MPPT against its own limit', async () => {
    const { sofar } = await import('../src/index.js');
    const inv = sofar.SOFAR_HYD_8K_LS1_PRO;
    const { strings, unstrung } = proposeStrings([{ surfaceId: SURFACES[0]!.id, panels: 24 }], SURFACES, PANEL, inv, A);
    expect(unstrung).toEqual([]);
    expect([1, 2].map((m) => strings.filter((s) => s.mppt === m).length)).toEqual([2, 1]);
    const res = runSafetyChecks({ supplyPhase: 'single', panel: PANEL, inverter: inv, battery: catalog.TIANNENG_16, strings, surfaces: SURFACES, totalPanels: 24, assumptions: A });
    expect(res.filter((r) => r.code.startsWith('ISC_MPPT')).map((r) => [r.limit, r.status])).toEqual([
      [40, 'pass'],
      [25, 'pass'],
    ]);
  });
});
