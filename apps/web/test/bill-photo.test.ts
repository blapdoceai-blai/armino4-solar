import { describe, expect, it } from 'vitest';
import { BLUR_MIN, brightness, fitWithin, photoIssues, sharpness, toGray } from '../src/bill-photo';
import { averageKwh, retakePrompts, type Bill } from '../src/cloud/bills';

/** A synthetic "printed page": white with thin dark strokes, like text lines. */
function page(w: number, h: number, ink = 30, paper = 235) {
  const g = new Float32Array(w * h).fill(paper);
  for (let y = 10; y < h - 10; y += 12)
    for (let x = 10; x < w - 10; x++) if ((x * 7 + y) % 11 < 5) g[y * w + x] = g[(y + 1) * w + x] = ink;
  return g;
}
/** Box blur of radius r, repeated 3 times (close to a Gaussian). */
function blur(g: Float32Array, w: number, h: number, r: number) {
  let a = g;
  for (let pass = 0; pass < 3; pass++) {
    const b = new Float32Array(a.length);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0, n = 0;
        for (let dy = -r; dy <= r; dy++)
          for (let dx = -r; dx <= r; dx++) {
            const xx = x + dx, yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += a[yy * w + xx]; n++; }
          }
        b[y * w + x] = s / n;
      }
    a = b;
  }
  return a;
}

describe('bill photo checks', () => {
  it('fits the long side without upscaling', () => {
    expect(fitWithin(3000, 4000, 2400)).toEqual({ w: 1800, h: 2400 });
    expect(fitWithin(4000, 3000, 1000)).toEqual({ w: 1000, h: 750 });
    expect(fitWithin(960, 1243, 2400)).toEqual({ w: 960, h: 1243 });
  });

  it('a sharp page passes, the same page blurred is flagged', () => {
    const w = 300, h = 400;
    const sharp = page(w, h);
    const soft = blur(sharp, w, h, 2);
    expect(sharpness(sharp, w, h)).toBeGreaterThan(BLUR_MIN * 10);
    expect(sharpness(soft, w, h)).toBeLessThan(BLUR_MIN);
    const ok = { sharpness: sharpness(sharp, w, h), brightness: brightness(sharp), width: 3000, height: 4000 };
    expect(photoIssues(ok)).toEqual([]);
    expect(photoIssues({ ...ok, sharpness: sharpness(soft, w, h) })[0]).toMatch(/blurry/);
  });

  it('flags dark and tiny photos', () => {
    const dark = page(100, 100, 5, 40);
    const c = { sharpness: 500, brightness: brightness(dark), width: 3000, height: 4000 };
    expect(photoIssues(c).join(' ')).toMatch(/Too dark/);
    expect(photoIssues({ sharpness: 500, brightness: 200, width: 400, height: 500 }).join(' ')).toMatch(/Too small/);
  });

  it('converts RGBA to grey', () => {
    expect(Array.from(toGray([255, 255, 255, 255, 0, 0, 0, 255], 2, 1)).map(Math.round)).toEqual([255, 0]);
  });
});

describe('retake prompts from the reader', () => {
  const good = {
    is_meralco_bill: true,
    billing_period_start: '2026-10-22',
    billing_period_end: '2026-11-21',
    kwh_consumed: 1566,
    current_charges_php: 26339.98,
    total_amount_due_php: 26339.98,
    consumption_history: [{ month: '2026-10', kwh: 1400, approximate: true }],
    readability_issues: ['Chart labels are rounded'],
  };
  it('nothing to retake on a clean read (rounding notes alone do not ask for a retake)', () => {
    expect(retakePrompts(good)).toEqual([]);
    expect(retakePrompts(undefined)).toEqual([]);
  });
  it('asks for the chart when the history was not found (e.g. only page 2 was photographed)', () => {
    const r = retakePrompts({ ...good, consumption_history: [] });
    expect(r).toHaveLength(2);
    expect(r[0]).toMatch(/12-month history was not found/);
    expect(r[1]).toMatch(/Chart labels are rounded/);
  });
  it('asks for kWh, amount and period when missing, and says when it is not an electric bill', () => {
    const r = retakePrompts({ ...good, kwh_consumed: null, current_charges_php: null, total_amount_due_php: null, billing_period_end: null, billing_period_start: null });
    expect(r.join(' ')).toMatch(/billing period/);
    expect(r.join(' ')).toMatch(/Actual Consumption/);
    expect(r.join(' ')).toMatch(/amount was not found/);
    expect(retakePrompts({ ...good, is_electric_bill: false })[0]).toMatch(/does not look like an electric bill/);
    // Bills read before 2026-12-07 carry is_meralco_bill only.
    expect(retakePrompts({ kwh_consumed: 1, current_charges_php: 1, billing_period_end: '2026-11-01', consumption_history: [], is_meralco_bill: false })[0]).toMatch(/electric bill/);
    // A cooperative bill is an electric bill: no "not a bill" prompt.
    expect(retakePrompts({ ...good, is_meralco_bill: undefined, is_electric_bill: true, utility_name: 'CEBECO II' }).join(' ')).not.toMatch(/does not look like/);
  });
});

describe('average window', () => {
  const b = (period: string, kwh: number): Bill => ({ id: period, period, kwh, amountPhp: null, rate: null, parsedBy: 'claude', fromChart: true, confirmed: false });
  const bills = Array.from({ length: 12 }, (_, i) => b(`2026-${String(i + 1).padStart(2, '0')}-01`, (i + 1) * 100));
  it('averages the last 12, 6 or 3 months and names the range', () => {
    expect(averageKwh(bills, 16.82)).toMatchObject({ kwh: 650, months: 12, from: '2026-01', to: '2026-12' });
    expect(averageKwh(bills, 16.82, 6)).toMatchObject({ kwh: 950, months: 6, from: '2026-07' });
    expect(averageKwh(bills, 16.82, 3)).toMatchObject({ kwh: 1100, months: 3, from: '2026-10' });
  });
});
