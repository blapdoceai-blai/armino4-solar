import { describe, expect, it } from 'vitest';
import type { BomLine, PriceEntry } from '@armino4/solar-engine';
import { ageText, clampOldPriceDays, findOldPrices, headline, oldPriceIds } from './old-prices';

const line = (itemId: string, supplier: string, priceDate: string, unitPricePhp: number | null = 1000): BomLine => ({
  itemId,
  description: `Item ${itemId}`,
  section: 'panels',
  qty: 1,
  unitPricePhp,
  supplier,
  source: 'engine',
  priceDate,
});
const offer = (itemId: string, supplier: string, priceDate: string, unitPricePhp = 1000, validUntil?: string): PriceEntry => ({
  itemId,
  description: `Item ${itemId}`,
  supplier,
  priceDate,
  unitPricePhp,
  ...(validUntil ? { validUntil } : {}),
});
const today = '2026-12-04';

describe('findOldPrices', () => {
  it('flags prices older than the limit and leaves fresh ones', () => {
    const old = findOldPrices({
      options: [{ label: 'Good', lines: [line('a', 'Prime Tech', '2026-09-01'), line('b', 'One Solar', '2026-11-30')] }],
      offers: [],
      maxDays: 60,
      today,
    });
    expect(old.map((o) => o.itemId)).toEqual(['a']);
    expect(old[0]!.ageDays).toBe(94);
    expect(ageText(old[0]!)).toBe('price from 1 Sep 2026, 94 days old');
  });

  it('counts exactly the limit as current', () => {
    const old = findOldPrices({ options: [{ label: 'Good', lines: [line('a', 'X', '2026-10-05')] }], offers: [], maxDays: 60, today });
    expect(old).toEqual([]);
  });

  it('flags a fresh price whose valid-until has passed', () => {
    const old = findOldPrices({
      options: [{ label: 'Good', lines: [line('a', 'X', '2026-11-20')] }],
      offers: [offer('a', 'X', '2026-11-20', 1000, '2026-11-30')],
      maxDays: 60,
      today,
    });
    expect(old).toHaveLength(1);
    expect(old[0]!.expired).toBe(true);
    expect(headline(old, 60)).toBe("1 item uses a price past the supplier's valid-until date");
  });

  it('merges the same item across options and names each option', () => {
    const old = findOldPrices({
      options: [
        { label: 'Good', lines: [line('a', 'X', '2026-08-01')] },
        { label: 'Better', lines: [line('a', 'X', '2026-08-01'), line('c', 'Y', '2026-07-01')] },
      ],
      offers: [],
      maxDays: 60,
      today,
    });
    expect(old.map((o) => [o.itemId, o.options])).toEqual([
      ['c', ['Better']],
      ['a', ['Good', 'Better']],
    ]);
    expect(oldPriceIds(old, 'Good')).toEqual(new Set(['a']));
    expect(headline(old, 60)).toBe('2 items use prices older than 60 days');
  });

  it('names a newer, current price from another supplier', () => {
    const old = findOldPrices({
      options: [{ label: 'Good', lines: [line('a', 'Old Co', '2026-08-01', 900)] }],
      offers: [offer('a', 'Old Co', '2026-08-01', 900), offer('a', 'New Co (dealer)', '2026-11-28', 950), offer('a', 'Mid Co', '2026-09-01', 920)],
      maxDays: 60,
      today,
    });
    expect(old[0]!.newer).toEqual({ supplier: 'New Co', unitPricePhp: 950, priceDate: '2026-11-28' });
  });

  it('skips unpriced lines, added lines and prices the installer typed in', () => {
    const old = findOldPrices({
      options: [
        {
          label: 'Good',
          lines: [line('a', 'X', '2026-01-01', null), { ...line('extra-1', 'X', '2026-01-01'), source: 'manual' }, line('b', 'X', '2026-01-01')],
        },
      ],
      offers: [],
      maxDays: 60,
      today,
      priceTyped: (o, id) => o === 'Good' && id === 'b',
    });
    expect(old).toEqual([]);
  });
});

describe('clampOldPriceDays', () => {
  it('defaults and clamps', () => {
    expect(clampOldPriceDays(undefined)).toBe(60);
    expect(clampOldPriceDays(0)).toBe(60);
    expect(clampOldPriceDays(3)).toBe(7);
    expect(clampOldPriceDays(30.4)).toBe(30);
    expect(clampOldPriceDays(900)).toBe(365);
  });
});
