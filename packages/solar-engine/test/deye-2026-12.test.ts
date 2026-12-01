import { describe, expect, it } from 'vitest';
import { deye202612, offers } from '../src/index.js';

const { DEYE_2026_12_INVERTERS, SOURCES } = deye202612;

describe('Deye hybrids One Solar sells (2026-12-01)', () => {
  it('matches each size to the MPPT current on the store list, at the store price', () => {
    const want: [string, number, number, number][] = [
      ['deye-sun-6k-sg06lp1', 6, 18, 45000],
      ['deye-sun-8k-sg02lp1', 8, 26, 60000],
      ['deye-sun-10k-sg06lp1', 10, 18, 75000],
      ['deye-sun-12k-sg06lp1', 12, 18, 85000],
      ['deye-sun-16k-sg01lp1-am3', 16, 36, 125000],
      ['deye-sun-18k-sg01lp1-am3', 18, 36, 135000],
    ];
    for (const [id, kw, amps, price] of want) {
      const inv = DEYE_2026_12_INVERTERS.find((x) => x.id === id)!;
      expect(inv.acKw).toBe(kw);
      expect(inv.maxInputCurrentPerMpptA).toBe(amps);
      expect(inv.phase).toBe('single');
      expect(inv.batteryClass).toBe('LV');
      expect(offers.OFFERS.find((o) => o.itemId === id)?.unitPricePhp).toBe(price);
    }
  });
  it('says the specs are unverified everywhere they show', () => {
    for (const x of DEYE_2026_12_INVERTERS) {
      expect(x.model).toContain('unverified');
      expect(SOURCES[x.id]).toMatch(/^UNVERIFIED/);
    }
  });
  it('holds asymmetric trackers to the smallest one, one string each', () => {
    for (const id of ['deye-sun-10k-sg06lp1', 'deye-sun-12k-sg06lp1']) {
      const inv = DEYE_2026_12_INVERTERS.find((x) => x.id === id)!;
      expect(inv.inputsPerMppt).toBe(1);
      expect(inv.maxIscPerMpptA).toBe(27);
    }
  });
});
