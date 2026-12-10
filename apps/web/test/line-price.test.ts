import { describe, expect, it } from 'vitest';
import { linePriceText, mainLine } from '../src/screens/SizingScreen';

const l = (o: Partial<{ itemId: string; section: string; qty: number; unitPricePhp: number | null }>) => ({
  itemId: 'x', section: 'panels', qty: 1, unitPricePhp: null, supplier: null, ...o,
});

describe('option card line prices (Billy 2026-12-10)', () => {
  it('shows unit price and line total for several', () => {
    expect(linePriceText(l({ qty: 17, unitPricePhp: 6050 }))).toBe(`${'₱6,050'} each = ₱102,850`);
  });
  it('shows just the price for one', () => {
    expect(linePriceText(l({ qty: 1, unitPricePhp: 85000 }))).toBe('₱85,000');
  });
  it('says no price when unpriced or missing', () => {
    expect(linePriceText(l({ qty: 2 }))).toBe('no price');
    expect(linePriceText(undefined)).toBe('no price');
  });
  it('finds the line by section and item id', () => {
    const lines = [l({ itemId: 'rail', section: 'mounting' }), l({ itemId: 'p1', section: 'panels', qty: 3 }), l({ itemId: 'inv', section: 'inverter' })];
    expect(mainLine(lines, 'panels', 'p1')?.qty).toBe(3);
    expect(mainLine(lines, 'inverter', 'other')?.itemId).toBe('inv');
    expect(mainLine(lines, 'battery', 'b')).toBeUndefined();
  });
});
