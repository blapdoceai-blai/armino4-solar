import { describe, expect, it } from 'vitest';
import { batteryFill, DEFAULT_ASSUMPTIONS as A } from '../src/index.js';

describe('batteryFill', () => {
  const base = { kWp: 14.76, batteryKwh: 16, dayKwh: 31.32, inverterKw: 12, assumptions: A };
  it('sunny: 14.76 kWp fills a 16 kWh battery in about 1.6 h', () => {
    const r = batteryFill({ ...base, weather: 1 });
    expect(r.hours!).toBeCloseTo(15.16 / (11.808 - 2.61), 2);
    expect(r.fills).toBe(true);
  });
  it('cloudy: the day\'s output barely covers the house, so it does not fill', () => {
    const r = batteryFill({ ...base, weather: A.cloudyFactor });
    expect(r.fills).toBe(false);
  });
  it('agrees with the option card: no fill when the day\'s surplus is smaller than the battery', () => {
    // Power alone would fill it in under 2 h, but the day makes only 10 kWh more than the house uses.
    const r = batteryFill({ ...base, weather: 1, dailyKwh: 41.32 });
    expect(r.fills).toBe(false);
    expect(r.reached).toBeCloseTo(10 / 15.16, 2);
  });
  it('rainy: the house uses all the solar, nothing charges', () => {
    const r = batteryFill({ ...base, weather: A.rainyFactor });
    expect(r.hours).toBeNull();
    expect(r.reached).toBe(0);
  });
});
