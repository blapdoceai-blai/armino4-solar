import { describe, expect, it } from 'vitest';
import { DEFAULT_ROUGH_RATES } from './cloud/price-list';
import { roughRange } from './rough-price';

describe('rough price range (migration 77)', () => {
  it('doc 04 reference job: the Rev B turnkey price falls inside the default range', () => {
    // Rev B: 28 × TCL 615 W = 17.22 kWp, 2 × Dyness 16 kWh, turnkey ₱1,540,053.
    const r = roughRange(17.22, 32, DEFAULT_ROUGH_RATES)!;
    expect(r.low).toBeLessThanOrEqual(1_540_053);
    expect(r.high).toBeGreaterThanOrEqual(1_540_053);
    expect(r).toEqual({ low: 1_140_000, high: 1_660_000 });
  });
  it('rounds out to ₱10,000 and needs panels', () => {
    expect(roughRange(14.76, 0, DEFAULT_ROUGH_RATES)).toEqual({ low: 730_000, high: 1_040_000 });
    expect(roughRange(0, 16, DEFAULT_ROUGH_RATES)).toBeNull();
  });
});

describe('company rates (migration 78)', () => {
  it('reads a full row, refuses a partial one, and writes it back', async () => {
    const { ownRatesFromRow, ownRatesToRow } = await import('./cloud/price-list');
    const row = { per_kwp_low: 45000, per_kwp_high: 65000, per_battery_kwh_low: 8000, per_battery_kwh_high: 12000 };
    const r = ownRatesFromRow(row)!;
    expect(r).toEqual({ perKwpLow: 45000, perKwpHigh: 65000, perBatteryKwhLow: 8000, perBatteryKwhHigh: 12000, own: true });
    expect(ownRatesToRow(r)).toEqual(row);
    expect(ownRatesFromRow({ per_kwp_low: 1 })).toBeNull();
    expect(ownRatesFromRow(null)).toBeNull();
    expect(roughRange(10, 16, r)).toEqual({ low: 570_000, high: 850_000 });
  });
});
