import { describe, expect, it } from 'vitest';
import { fitRectangle, slopeLength } from '../src/index.js';

// Doc 04 panel size (doc 02 §7): 2,384 × 1,134 mm, 20 mm gaps.
const P = { panelLengthMm: 2384, panelWidthMm: 1134 };

describe('fitRectangle (doc 02 §7)', () => {
  it('Roof 1 without its notch: 2 portrait rows of 7 + a landscape row of 3 at 300 mm clearance', () => {
    const f = fitRectangle({ lengthMm: 9770, widthMm: 6700, ...P });
    expect(f).toMatchObject({ panels: 17, portraitRows: 2, perPortraitRow: 7, landscapeRows: 1, perLandscapeRow: 3, panelsPerRow: 7 });
    expect(f.usableLengthMm).toBe(9170);
    expect(f.usableWidthMm).toBe(6100);
  });

  it('Roof 1 at 500 mm typhoon clearance: 14, as doc 04 (the landscape row no longer fits)', () => {
    const f = fitRectangle({ lengthMm: 9770, widthMm: 6700, clearanceMm: 500, ...P });
    expect(f).toMatchObject({ panels: 14, portraitRows: 2, landscapeRows: 0 });
  });

  it('Carport ~5 × 2.6 m with no edge clearance takes 4 portrait panels (doc 04)', () => {
    expect(fitRectangle({ lengthMm: 5000, widthMm: 2600, clearanceMm: 0, ...P })).toMatchObject({ panels: 4, portraitRows: 1, perPortraitRow: 4 });
  });

  it('too shallow for portrait falls back to landscape rows', () => {
    const f = fitRectangle({ lengthMm: 6000, widthMm: 2000, clearanceMm: 0, ...P });
    expect(f).toMatchObject({ panels: 2, portraitRows: 0, landscapeRows: 1, perLandscapeRow: 2 });
  });

  it('nothing fits: zero, never negative', () => {
    expect(fitRectangle({ lengthMm: 1000, widthMm: 1000, ...P }).panels).toBe(0);
    expect(fitRectangle({ lengthMm: 0, widthMm: 5000, ...P }).panels).toBe(0);
    expect(fitRectangle({ lengthMm: 500, widthMm: 500, clearanceMm: 300, ...P }).usableLengthMm).toBe(0);
  });

  it('an exact fit counts (gaps only between panels)', () => {
    // 3 portrait panels across = 3 × 1134 + 2 × 20 = 3442; one row deep = 2384.
    expect(fitRectangle({ lengthMm: 3442, widthMm: 2384, clearanceMm: 0, ...P }).panels).toBe(3);
  });
});

describe('slopeLength', () => {
  it('plan dimension along a 20° slope is longer', () => {
    expect(slopeLength(5000, 0)).toBe(5000);
    expect(slopeLength(5000, 20)).toBeCloseTo(5320.9, 1);
  });
});
