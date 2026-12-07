import { z } from 'zod';

/**
 * What Claude reads off one Philippine expense receipt (sales invoice, official receipt, cash slip,
 * acknowledgment receipt, payroll sheet). Null = not visible. Amounts in pesos.
 */
export const ReceiptExtractionSchema = z.object({
  is_receipt: z.boolean().describe('True if this is a receipt, sales invoice, delivery/charge invoice, cash slip, acknowledgment receipt or payroll sheet'),
  supplier: z.string().nullable().describe('Store, supplier or payee name as printed'),
  supplier_tin: z.string().nullable().describe('Supplier TIN as printed, e.g. 123-456-789-000'),
  doc_no: z.string().nullable().describe('Invoice / receipt number'),
  doc_date: z.string().nullable().describe('YYYY-MM-DD'),
  total_php: z.number().nullable().describe('Total amount paid / amount due in pesos'),
  vat_php: z.number().nullable().describe('VAT amount (12%) in pesos, if printed'),
  items: z
    .array(
      z.object({
        description: z.string().describe('Item text as printed, with size/spec (e.g. "THHN 5.5mm2 wire 150m")'),
        unit: z.string().nullable().describe('Unit as printed, e.g. pcs, box, m, roll, length, lot'),
        qty: z.number().nullable(),
        unit_price_php: z.number().nullable().describe('Unit price in pesos, if printed'),
        amount_php: z.number().describe('Line amount in pesos (qty × unit price). Negative for a discount line.'),
        discipline: z.string().nullable().describe('Best matching discipline from the list given, exactly as written there; null if unsure'),
      }),
    )
    .describe('Every purchased line. If the receipt has no item lines, one line with the payee/purpose and the total.'),
  readability_issues: z.array(z.string()).describe('Anything blurry, cut off or guessed. Empty if none.'),
});

export type ReceiptExtraction = z.infer<typeof ReceiptExtractionSchema>;
