import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import { extractReceipt, ReceiptExtractionSchema, ReceiptRefusedError, RECEIPT_MODEL, type ReceiptExtraction } from '../src/index.ts';

const sample: ReceiptExtraction = {
  is_receipt: true,
  supplier: 'Sample Electrical Supply',
  supplier_tin: '123-456-789-000',
  doc_no: 'SI-0001',
  doc_date: '2026-12-08',
  total_php: 6350,
  vat_php: 680.36,
  items: [
    { description: 'THHN 5.5mm2 wire 1 box', unit: 'box', qty: 1, unit_price_php: 4500, amount_php: 4500, discipline: 'Parts' },
    { description: 'Circuit breaker 2P 63A', unit: 'pcs', qty: 1, unit_price_php: 1850, amount_php: 1850, discipline: 'Parts' },
  ],
  readability_issues: [],
};

function fakeClient(response: Partial<{ stop_reason: string; parsed_output: unknown }>) {
  const parse = vi.fn().mockResolvedValue({ stop_reason: 'end_turn', parsed_output: sample, ...response });
  return { client: { beta: { messages: { parse } } } as unknown as Anthropic, parse };
}

describe('extractReceipt', () => {
  it('sends photos/PDFs with the discipline list, structured output and refusal fallbacks', async () => {
    const { client, parse } = fakeClient({});
    const out = await extractReceipt(client, [{ base64: 'AAA', mediaType: 'image/jpeg' }, { base64: 'B', mediaType: 'application/pdf' }], ['Equipment', 'Parts']);
    expect(out.items).toHaveLength(2);
    const req = parse.mock.calls[0]![0];
    expect(req.model).toBe(RECEIPT_MODEL);
    expect(req.fallbacks).toBe('default');
    expect(req.system).toContain('- Parts');
    expect(req.messages[0].content.map((b: { type: string }) => b.type)).toEqual(['image', 'document', 'text']);
  });
  it('throws on refusal, unparseable output and no files', async () => {
    await expect(extractReceipt(fakeClient({ stop_reason: 'refusal' }).client, [{ base64: 'A', mediaType: 'image/png' }], [])).rejects.toBeInstanceOf(ReceiptRefusedError);
    await expect(extractReceipt(fakeClient({ parsed_output: null }).client, [{ base64: 'A', mediaType: 'image/png' }], [])).rejects.toThrow(/structured/);
    await expect(extractReceipt(fakeClient({}).client, [], [])).rejects.toThrow(/No receipt/);
  });
  it('schema accepts the sample', () => {
    expect(ReceiptExtractionSchema.parse(sample).total_php).toBe(6350);
  });
});
