import { describe, expect, it } from 'vitest';
import { batteryFill, DEFAULT_ASSUMPTIONS as A } from '../src/index.js';

describe('batteryFill', () => {
  const base = { kWp: 14.76, batteryKwh: 16, dayKwh: 31.32, inverterKw: 12, assumptions: A };
  it('sunny: 14.76 kWp fills a 16 kWh battery in about 1.6 h', () => {
    const r = batteryFill({ ...base, weather: 1 });
    expect(r.hours!).toBeCloseTo(15.16 / (11.808 - 2.61), 2);
    expect(r.fills).toBe(true);
  });
  it('cloudy: slower, may not fill within the sun hours', () => {
    const r = batteryFill({ ...base, weather: A.cloudyFactor });
    expect(r.hours!).toBeGreaterThan(4.5);
    expect(r.fills).toBe(false);
    expect(r.reached).toBeGreaterThan(0.9);
  });
  it('rainy: the house uses all the solar, nothing charges', () => {
    const r = batteryFill({ ...base, weather: A.rainyFactor });
    expect(r.hours).toBeNull();
    expect(r.reached).toBe(0);
  });
});
