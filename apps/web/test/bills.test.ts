import { describe, expect, it } from 'vitest';
import { averageKwh, latestRate, type Bill } from '../src/cloud/bills';

const b = (period: string, kwh: number | null, amountPhp: number | null, rate: number | null, confirmed = true): Bill => ({
  id: period, period, kwh, amountPhp, rate, parsedBy: 'claude', fromChart: false, confirmed,
});

describe('bill averages', () => {
  it('averages the 12 most recent months, converting ₱-only months at their rate', () => {
    const bills = [b('2026-11-01', 1566, 26340, 16.82), b('2026-10-01', null, 16820, null, false), ...Array.from({ length: 12 }, (_, i) => b(`2025-${String(i + 1).padStart(2, '0')}-01`, 1000, null, null))];
    const a = averageKwh(bills, 16.82)!;
    expect(a.months).toBe(12);
    expect(a.unconfirmed).toBe(1);
    expect(a.kwh).toBeCloseTo((1566 + 1000 + 10 * 1000) / 12, 1);
  });
  it('returns null with no usable months, and the latest effective rate', () => {
    expect(averageKwh([], 16.82)).toBeNull();
    expect(latestRate([b('2026-10-01', 1400, 22000, 15.7143), b('2026-11-01', 1566, 26340, 16.8199)])).toEqual({ rate: 16.82, month: '2026-11' });
  });
});
