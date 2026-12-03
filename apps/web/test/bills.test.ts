import { describe, expect, it } from 'vitest';
import { applyBillsToSizing, averageKwh, billDrift, billSizing, latestRate, monthsAgo, oldBillWarning, type Bill } from '../src/cloud/bills';

const b = (period: string, kwh: number | null, amountPhp: number | null, rate: number | null, confirmed = true): Bill => ({
  id: period, period, kwh, amountPhp, rate, parsedBy: 'claude', fromChart: false, confirmed,
});

describe('bill averages', () => {
  it('averages the last 12 calendar months, converting ₱-only months at their rate', () => {
    const bills = [b('2026-11-01', 1566, 26340, 16.82), b('2026-10-01', null, 16820, null, false), ...Array.from({ length: 12 }, (_, i) => b(`2025-${String(i + 1).padStart(2, '0')}-01`, 1000, null, null))];
    const a = averageKwh(bills, 16.82)!;
    // Dec 2025 to Nov 2026: Nov, Oct (₱16,820 at ₱16.82 = 1000 kWh) and Dec 2025; Jan to Nov 2025 are older.
    expect(a.months).toBe(3);
    expect(a.unconfirmed).toBe(1);
    expect(a.from).toBe('2025-12');
    expect(a.excluded).toHaveLength(11);
    expect(a.kwh).toBeCloseTo((1566 + 1000 + 1000) / 3, 1);
  });
  it('returns null with no usable months, and the latest effective rate', () => {
    expect(averageKwh([], 16.82)).toBeNull();
    expect(latestRate([b('2026-10-01', 1400, 22000, 15.7143), b('2026-11-01', 1566, 26340, 16.8199)])).toEqual({ rate: 16.82, month: '2026-11' });
  });
});

describe('bill average window (Enan Dela Rosa, Dec 3 2026)', () => {
  // Nov 2026 typed in; an old May 2024 bill scanned by mistake (read correctly: period Apr 19 to May 18 2024).
  const enan = [b('2026-11-01', 235.3, 4000, 16.9996), b('2024-05-01', 1421, 17981.59, 12.6542, false)];
  it('leaves months older than the window out of the average and lists them', () => {
    const a = averageKwh(enan, 16.82)!;
    expect(a.kwh).toBe(235.3);
    expect(a.months).toBe(1);
    expect(a.unconfirmed).toBe(0);
    expect(a.from).toBe('2026-11');
    expect(a.excluded).toEqual(['2024-05']);
  });
  it('counts calendar months, not rows: 6 months means Jun to Nov', () => {
    const bills = ['2026-11', '2026-09', '2026-06', '2026-05', '2025-11'].map((m) => b(`${m}-01`, 100, null, null));
    const a = averageKwh(bills, 16.82, 6)!;
    expect(a.months).toBe(3);
    expect(a.from).toBe('2026-06');
    expect(a.excluded).toEqual(['2026-05', '2025-11']);
  });
  it('anchors on the newest usable month, so a set of old bills still averages', () => {
    const a = averageKwh([b('2024-05-01', 1400, null, null), b('2024-04-01', 1200, null, null)], 16.82)!;
    expect(a.kwh).toBe(1300);
    expect(a.excluded).toEqual([]);
  });
  it('warns when the scanned bill is more than 3 months old', () => {
    const today = new Date(2026, 11, 3);
    expect(oldBillWarning(['2023-06', '2024-05'], today)).toMatch(/May 2024, 2 years ago. It is used as read, fine for a test design/);
    expect(oldBillWarning(['2026-01'], today)).toMatch(/January 2026, 11 months ago/);
    expect(oldBillWarning(['2026-09', '2026-11'], today)).toBeNull();
    expect(oldBillWarning(['2026-09'], today)).toBeNull();
    expect(oldBillWarning(['2026-08'], today)).toMatch(/4 months ago/);
    expect(oldBillWarning([], today)).toBeNull();
    expect(monthsAgo('2024-05-01', today)).toBe(31);
  });
});

describe('Sizing follows the bills (Enan Dela Rosa, Dec 3 2026)', () => {
  const today = new Date(2026, 11, 3);
  const nov = b('2026-11-01', 235.3, 4000, 16.9996);
  const state = (monthlyKwh: number, rate = 16.82, rateDate = '2026-11') => ({ monthlyKwh, assumptions: { ratePhpPerKwh: rate, rateDate, usageSource: 'bill' as const } });

  it('flags Sizing as out of date when the bills change, and one tap brings kWh and ₱ in line with the bill', () => {
    const s = billSizing([b('2024-05-01', 1421, 17981.59, 12.6542, false)], 16.82, 12, today)!;
    expect(s.kwh).toBe(1421);
    expect(s.rate).toBeNull(); // a 2024 rate is not used for savings
    expect(billDrift(state(235.3), s).kwh).toBe(true);

    const fixed = billSizing([nov, b('2024-05-01', 1421, 17981.59, 12.6542, false)], 16.82, 12, today)!;
    expect(fixed.avg.php).toBe(4000);
    expect(fixed.rate).toEqual({ rate: 17, month: '2026-11' });
    const p = state(235.3);
    expect(billDrift(p, fixed)).toEqual({ kwh: false, rate: true });
    const after = applyBillsToSizing(p, fixed);
    expect(after.monthlyKwh).toBe(235.3);
    expect(after.assumptions.ratePhpPerKwh).toBe(17);
    expect(Math.round(after.monthlyKwh * after.assumptions.ratePhpPerKwh)).toBe(4000); // Sizing ₱ now matches the bill
    expect(billDrift(after, fixed)).toEqual({ kwh: false, rate: false });
  });

  it('does not nag when monthly use comes from the appliance list', () => {
    const s = billSizing([nov], 16.82, 12, today)!;
    expect(billDrift({ monthlyKwh: 500, assumptions: { ratePhpPerKwh: 16.82, rateDate: '2026-11', usageSource: 'appliances' } }, s)).toEqual({ kwh: false, rate: false });
    expect(billDrift(state(500), null)).toEqual({ kwh: false, rate: false });
  });

  it('averages the ₱ of the months that have an amount', () => {
    const a = averageKwh([b('2026-11-01', 200, 3400, 17), b('2026-10-01', 300, null, null)], 17)!;
    expect(a.kwh).toBe(250);
    expect(a.php).toBe(3400);
  });
});
