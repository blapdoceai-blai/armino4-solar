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
