import { describe, expect, it } from 'vitest';
import { batteryLifetimeCycles, catalog, deye202612, dyness, dynessPowerbrick, recommendBattery, sofar, type InverterSpec, type PriceEntry } from '../src/index.js';

const price = (itemId: string, unitPricePhp: number): PriceEntry => ({ itemId, description: itemId, unitPricePhp, supplier: 'Test', priceDate: '2026-12-01' });

describe('Best, not cheapest (Billy 2026-12-01)', () => {
  const inverters: InverterSpec[] = [...sofar.SOFAR_INVERTERS, ...deye202612.DEYE_2026_12_INVERTERS, catalog.GOODWE_ES_UNIQ_12K];
  const batteries = [sofar.SOFAR_16KWH, ...dynessPowerbrick.DYNESS_POWERBRICKS, dyness.DYNESS_DL5, catalog.TIANNENG_16];
  it('reads lifetime as cycles × depth of discharge', () => {
    expect(batteryLifetimeCycles(sofar.SOFAR_16KWH)).toBe(7200);
    expect(batteryLifetimeCycles(dynessPowerbrick.DYNESS_POWERBRICK_PLUS)).toBe(7600);
    expect(batteryLifetimeCycles(catalog.TIANNENG_16)).toBeNull();
  });
  it('picks the longer-life, outdoor-rated battery even when it costs more', () => {
    const prices = [price('sofar-sf-16kwh-l1-plus', 92000), price('dyness-powerbrick-plus', 115000), price('dyness-powerbrick-max', 111000), price('dyness-dl5.0f', 43000)];
    expect(recommendBattery(batteries, inverters, 'single', prices)?.id).toBe('dyness-powerbrick-plus');
  });
  it('still puts a battery a supplier sells before one nobody sells', () => {
    const prices = [price('sofar-sf-16kwh-l1-plus', 92000)];
    expect(recommendBattery(batteries, inverters, 'single', prices)?.id).toBe('sofar-sf-16kwh-l1-plus');
  });
});
