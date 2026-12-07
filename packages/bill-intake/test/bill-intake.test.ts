import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { BillRefusedError, BILL_MODEL, extractBill, isElectricBill, normalizeExtraction, type BillExtraction } from '../src/index.ts';

const sample: BillExtraction = {
  is_electric_bill: true,
  utility_name: 'Meralco',
  account_number: '1234567890',
  customer_name: 'Sample Client',
  service_address: 'Metro Manila',
  billing_period_start: '2026-10-08',
  billing_period_end: '2026-11-07',
  kwh_consumed: 1672,
  current_charges_php: 26000,
  total_amount_due_php: 26000,
  generation_charge_php_per_kwh: 7.1,
  fixed_charges_php: null,
  printed_rate_php_per_kwh: 15.55,
  average_monthly_kwh_12m: null,
  consumption_history: [
    { month: '2026-10', kwh: 1600, approximate: false },
    { month: '2026-11', kwh: 1672, approximate: false }, // same month as current — skipped
    { month: '2025-12', kwh: 1500, approximate: false },
    { month: 'bad', kwh: 1, approximate: false },
  ],
  readability_issues: [],
};

describe('normalizeExtraction', () => {
  it('builds the current bill row with effective rate (reference bill → ₱15.55/kWh)', () => {
    const n = normalizeExtraction(sample, 'aaaa/bill.jpg');
    expect(n.current).toMatchObject({ period: '2026-11-01', kwh: 1672, amount_php: 26000, parsed_by: 'claude', confirmed: false });
    expect(n.current!.rate).toBeCloseTo(15.55, 2);
    expect(n.warnings).toEqual([]);
  });
  it('adds history months once, oldest first, skipping invalid and duplicate months', () => {
    const n = normalizeExtraction(sample, null);
    expect(n.history.map((h) => h.period)).toEqual(['2025-12-01', '2026-10-01']);
    expect(n.history.every((h) => h.amount_php === null && h.kwh! > 0)).toBe(true);
  });
  it('keeps at most 11 history months (12 with the current bill)', () => {
    const hist = Array.from({ length: 15 }, (_, i) => ({ month: `2025-${String((i % 12) + 1).padStart(2, '0')}`, kwh: 1000 + i, approximate: false }));
    const n = normalizeExtraction({ ...sample, billing_period_end: '2026-11-07', consumption_history: hist }, null);
    expect(n.history.length).toBeLessThanOrEqual(11);
  });
  it('warns when it falls back to total due, when the rate looks wrong, and when it is not an electric bill', () => {
    const n = normalizeExtraction({ ...sample, is_electric_bill: false, current_charges_php: null, total_amount_due_php: 60000 }, null);
    expect(n.warnings.join(' ')).toMatch(/differs from the printed/);
    expect(n.warnings.join(' ')).toMatch(/does not look like an electric bill/);
    expect(n.warnings.join(' ')).toMatch(/total amount due/);
    expect(n.warnings.join(' ')).toMatch(/outside/);
  });
  it('reads an electric cooperative bill without a Meralco warning (2026-12-07)', () => {
    const coop: BillExtraction = {
      ...sample,
      utility_name: 'CEBECO II',
      kwh_consumed: 300,
      current_charges_php: 3750,
      total_amount_due_php: 3750,
      printed_rate_php_per_kwh: null,
      fixed_charges_php: 5.6,
      consumption_history: [],
    };
    const n = normalizeExtraction(coop, null);
    expect(n.current!.rate).toBeCloseTo(12.5, 2);
    expect(n.warnings).toEqual([]);
  });
  it('still reads bills saved before 2026-12-07 (is_meralco_bill only)', () => {
    const { is_electric_bill: _drop, ...old } = sample;
    expect(isElectricBill({ ...old, is_meralco_bill: true })).toBe(true);
    expect(isElectricBill({ is_meralco_bill: false })).toBe(false);
  });
  it('asks for manual entry when the period or both values are missing', () => {
    expect(normalizeExtraction({ ...sample, billing_period_end: null, billing_period_start: null }, null).current).toBeNull();
    expect(normalizeExtraction({ ...sample, kwh_consumed: null, current_charges_php: null, total_amount_due_php: null }, null).current).toBeNull();
  });
});

function fakeClient(response: Partial<{ stop_reason: string; parsed_output: unknown }>) {
  const parse = vi.fn().mockResolvedValue({ stop_reason: 'end_turn', parsed_output: sample, ...response });
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe('extractBill', () => {
  it('sends photos and PDFs with structured output and refusal fallbacks', async () => {
    const { client, parse } = fakeClient({});
    const out = await extractBill(client, [
      { base64: 'AAA', mediaType: 'image/jpeg' },
      { base64: 'BBB', mediaType: 'application/pdf' },
    ]);
    expect(out.kwh_consumed).toBe(1672);
    const req = parse.mock.calls[0]![0];
    expect(req.model).toBe(BILL_MODEL);
    expect(req.fallbacks).toBe('default');
    expect(req.betas).toContain('server-side-fallback-2026-07-01');
    expect(req.output_config.format).toBeDefined();
    expect(req.messages[0].content.map((b: { type: string }) => b.type)).toEqual(['image', 'document', 'text']);
  });
  it('throws on refusal and on unparseable output', async () => {
    await expect(extractBill(fakeClient({ stop_reason: 'refusal' }).client, [{ base64: 'A', mediaType: 'image/png' }])).rejects.toBeInstanceOf(BillRefusedError);
    await expect(extractBill(fakeClient({ parsed_output: null }).client, [{ base64: 'A', mediaType: 'image/png' }])).rejects.toThrow(/structured/);
    await expect(extractBill(fakeClient({}).client, [])).rejects.toThrow(/No bill/);
  });
});
