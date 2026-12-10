import { describe, expect, it } from 'vitest';
import { BATTERIES, INVERTERS, PANELS, removeRetired } from './state';

describe('products hidden for having no datasheet (migration 82)', () => {
  it('drops retired built-in products from the equipment lists', () => {
    const before = PANELS.length + INVERTERS.length + BATTERIES.length;
    expect(removeRetired(['tianneng-16kwh', 'tianneng-5kwh', 'goodwe-gw12k-et', 'tcl-615', 'not-a-product'])).toBe(4);
    expect(PANELS.length + INVERTERS.length + BATTERIES.length).toBe(before - 4);
    expect(BATTERIES.some((b) => b.id.startsWith('tianneng'))).toBe(false);
    expect(PANELS.some((p) => p.id === 'tcl-615')).toBe(false);
    expect(INVERTERS.some((i) => i.id === 'goodwe-gw12k-et')).toBe(false);
    expect(BATTERIES.length).toBeGreaterThan(0);
    expect(removeRetired(['tcl-615'])).toBe(0);
  });
});
