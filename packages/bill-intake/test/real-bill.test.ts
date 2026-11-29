/**
 * Real Meralco bill (Nov 2026), hand-read and redacted. Checks normalization against the bill's own numbers.
 * The live test runs only when ANTHROPIC_API_KEY and BILL_IMAGES (comma-separated local paths to the photos) are set;
 * the photos are kept outside the repo because they contain personal details.
 */
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { BillExtractionSchema, extractBill, normalizeExtraction, type BillMediaType } from '../src/index.ts';
import raw from './fixtures/meralco-2026-11.expected.json';

const expected = BillExtractionSchema.parse(raw);

describe('real Meralco bill, Nov 2026 (hand-read)', () => {
  const n = normalizeExtraction(expected, 'company/bill-2026-11.jpg');

  it('current month: 1,566 kWh, ₱26,339.98, ₱16.82/kWh — matches the rate printed on the bill', () => {
    expect(n.current).toMatchObject({ period: '2026-11-01', kwh: 1566, amount_php: 26339.98 });
    expect(n.current!.rate).toBeCloseTo(16.82, 2);
    expect(n.warnings.some((w) => /differs from the printed/.test(w))).toBe(false);
  });

  it('adds Dec 2025 – Oct 2026 from the chart, skips the chart bar for the current month, and flags the rounding', () => {
    expect(n.history.map((h) => h.period)).toEqual([
      '2025-12-01', '2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01',
      '2026-06-01', '2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01',
    ]);
    expect(n.warnings.some((w) => /nearest 100 kWh/.test(w))).toBe(true);
  });

  it('12-month average is ≈ 1,246 kWh — close to the printed 1.2k, and well below this month', () => {
    const kwhs = [n.current!, ...n.history].map((r) => r.kwh!);
    const avg = kwhs.reduce((s, x) => s + x, 0) / kwhs.length;
    expect(kwhs).toHaveLength(12);
    expect(avg).toBeCloseTo(1246, 0);
  });
});

const images = (process.env.BILL_IMAGES ?? '').split(',').filter(Boolean);
describe.skipIf(!process.env.ANTHROPIC_API_KEY || images.length === 0)('live Claude API on the real bill', () => {
  it('reads the same numbers as the hand-read fixture', { timeout: 300_000 }, async () => {
    const files = images.map((p) => ({
      base64: fs.readFileSync(p).toString('base64'),
      mediaType: (p.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg') as BillMediaType,
    }));
    const got = await extractBill(new Anthropic(), files);
    expect(got.billing_period_end).toBe(expected.billing_period_end);
    expect(got.kwh_consumed).toBe(expected.kwh_consumed);
    expect(got.current_charges_php).toBeCloseTo(expected.current_charges_php!, 2);
    expect(got.printed_rate_php_per_kwh).toBeCloseTo(16.82, 2);
    expect(got.consumption_history.length).toBeGreaterThanOrEqual(11);
  });
});
