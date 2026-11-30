import { describe, expect, it } from 'vitest';
import { DATASHEET_INVERTERS, DATASHEET_PANELS, SOURCES } from '../src/catalog/datasheets-2026-11-30.js';
import { OFFERS } from '../src/catalog/offers-2026-11-30.js';

describe('datasheet specs of 2026-11-30', () => {
  it.each(DATASHEET_PANELS.map((p) => [p.id, p] as const))('%s is self-consistent', (_id, p) => {
    // Vmp × Imp is Pmax within 1 % (Trina is designed as 610 W with the 610 W Vmp/Imp).
    expect(Math.abs(p.vmpV * p.impA - p.watts) / p.watts).toBeLessThan(0.01);
    expect(p.vocV).toBeGreaterThan(p.vmpV);
    expect(p.iscA).toBeGreaterThan(p.impA);
    expect(p.maxSeriesFuseA).toBeGreaterThan(p.iscA * 1.56);
  });
  it('every spec names its source and has a price', () => {
    for (const x of [...DATASHEET_PANELS, ...DATASHEET_INVERTERS]) expect(SOURCES[x.id]).toBeTruthy();
    const priced = new Set(OFFERS.map((o) => o.itemId));
    for (const p of DATASHEET_PANELS.filter((x) => x.id !== 'ae-meteor-620')) expect(priced.has(p.id)).toBe(true);
  });
  it('GoodWe 8 kW is entered at its smaller MPPT', () => {
    const g8 = DATASHEET_INVERTERS.find((x) => x.id === 'goodwe-hybrid-8k')!;
    expect([g8.inputsPerMppt, g8.maxInputCurrentPerMpptA, g8.maxIscPerMpptA]).toEqual([1, 16, 24]);
  });
});

describe('SOFAR datasheets of 2026-11-30', async () => {
  const { SOFAR_INVERTERS, SOFAR_16KWH, SOURCES: S } = await import('../src/catalog/sofar-2026-11-30.js');
  it('every model has a source and a Solar Pricelist price with VAT', () => {
    for (const x of [...SOFAR_INVERTERS, SOFAR_16KWH]) {
      expect(S[x.id]).toBeTruthy();
      const o = OFFERS.find((p) => p.itemId === x.id)!;
      expect(o.description).toContain('+ 12% VAT');
    }
    expect(OFFERS.find((p) => p.itemId === 'sofar-hyd-10k-ls1')!.unitPricePhp).toBe(67200);
  });
  it('the battery is inside every SOFAR inverter battery range', () => {
    for (const inv of SOFAR_INVERTERS) {
      const [lo, hi] = inv.batteryVoltageRangeV!;
      expect(SOFAR_16KWH.nominalV).toBeGreaterThanOrEqual(lo);
      expect(SOFAR_16KWH.nominalV).toBeLessThanOrEqual(hi);
    }
  });
});

describe('DAH datasheet of 2026-11-30', async () => {
  const { DAH_640, SOURCES: S } = await import('../src/catalog/dah-2026-11-30.js');
  const { readFileSync } = await import('node:fs');
  it('is designed as the 610 W bin with the 620 W Voc and Isc', () => {
    expect([DAH_640.watts, DAH_640.vocV, DAH_640.iscA]).toEqual([610, 55.6, 14.08]);
    expect(Math.abs(DAH_640.vmpV * DAH_640.impA - 610) / 610).toBeLessThan(0.01);
    expect(DAH_640.maxSeriesFuseA).toBeGreaterThan(DAH_640.iscA * 1.56);
    expect(S['dah-640']).toBeTruthy();
  });
  it('migration 13 matches the spec', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20261130000013_dah_specs.sql', import.meta.url), 'utf8');
    expect(sql).toContain(JSON.stringify(DAH_640).replace(/'/g, "''"));
  });
});

describe('GoodWe ES Uniq 6 kW datasheet of 2026-11-30', async () => {
  const { GOODWE_ES_UNIQ_6K: g, SOURCES: S } = await import('../src/catalog/goodwe-6k-2026-11-30.js');
  const { readFileSync } = await import('node:fs');
  it('has the GW6000-ES-C10 values', () => {
    expect([g.acKw, g.mpptCount, g.inputsPerMppt, g.maxInputCurrentPerMpptA, g.maxIscPerMpptA, g.maxPvKwp]).toEqual([6, 2, 1, 20, 26, 12]);
    expect(S['goodwe-hybrid-6k']).toBeTruthy();
  });
  it('migration 14 matches the spec', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20261130000014_goodwe_6k_specs.sql', import.meta.url), 'utf8');
    expect(sql).toContain(JSON.stringify(g));
  });
});

describe('Deye SG05LP1 datasheet of 2026-11-30', async () => {
  const { DEYE_INVERTERS, SOURCES: S } = await import('../src/catalog/deye-2026-11-30.js');
  const { readFileSync } = await import('node:fs');
  it('has the 6, 8 and 10 kW values', () => {
    expect(DEYE_INVERTERS.map((x) => [x.acKw, x.inputsPerMppt, x.maxInputCurrentPerMpptA, x.maxIscPerMpptA, x.maxPvKwp])).toEqual([
      [6, 1, 18, 27, 12],
      [8, 2, 32, 48, 16],
      [10, 2, 32, 48, 20],
    ]);
    for (const x of DEYE_INVERTERS) expect([x.mpptRangeV, x.maxDcV, S[x.id] != null]).toEqual([[150, 425], 500, true]);
  });
  it('migration 16 matches the specs', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20261130000016_deye_hybrids.sql', import.meta.url), 'utf8');
    for (const x of DEYE_INVERTERS) expect(sql).toContain(JSON.stringify(x));
  });
});

describe('Deye SG01LP1 12-16 kW datasheet of 2024-04-16 (from Billy 2026-11-30)', async () => {
  const { DEYE_SG01LP1_INVERTERS, SOURCES: S } = await import('../src/catalog/deye-sg01lp1-2026-11-30.js');
  const { readFileSync } = await import('node:fs');
  it('has the 12, 14 and 16 kW values', () => {
    expect(DEYE_SG01LP1_INVERTERS.map((x) => [x.acKw, x.mpptCount, x.inputsPerMppt, x.maxInputCurrentPerMpptA, x.maxIscPerMpptA, x.maxPvKwp])).toEqual([
      [12, 3, 2, 26, 44, 15.6],
      [14, 3, 2, 26, 44, 18.2],
      [16, 3, 2, 26, 44, 20.8],
    ]);
    for (const x of DEYE_SG01LP1_INVERTERS) expect([x.mpptRangeV, x.maxDcV, x.batteryVoltageRangeV, S[x.id] != null]).toEqual([[150, 425], 500, [40, 60], true]);
  });
  it('migration 18 matches the specs', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20261130000018_deye_12_16k.sql', import.meta.url), 'utf8');
    for (const x of DEYE_SG01LP1_INVERTERS) expect(sql).toContain(JSON.stringify(x));
  });
});

describe('JinKo Tiger Neo 590 W datasheet (from Billy 2026-11-30)', async () => {
  const { JINKO_TIGER_NEO_590: j, SOURCES: S } = await import('../src/catalog/jinko-590-2026-11-30.js');
  const { readFileSync } = await import('node:fs');
  it('has the 590 W STC values', () => {
    expect([j.watts, j.vmpV, j.impA, j.vocV, j.iscA, j.tempCoeffVocPct, j.maxSeriesFuseA, j.lengthMm, j.widthMm, S[j.id] != null]).toEqual([590, 43.71, 13.5, 52.63, 14.13, -0.25, 25, 2278, 1134, true]);
  });
  it('migration 19 matches the specs', () => {
    const sql = readFileSync(new URL('../../../supabase/migrations/20261130000019_jinko_590.sql', import.meta.url), 'utf8');
    expect(sql).toContain(JSON.stringify(j));
  });
});
