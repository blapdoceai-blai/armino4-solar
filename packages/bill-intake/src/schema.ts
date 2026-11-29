import { z } from 'zod';

/** What Claude reads off one Meralco bill (photo or PDF). Null = not visible on the bill. */
export const BillExtractionSchema = z.object({
  is_meralco_bill: z.boolean().describe('True only if this is a Meralco electricity bill or statement of account'),
  account_number: z.string().nullable(),
  customer_name: z.string().nullable(),
  service_address: z.string().nullable(),
  billing_period_start: z.string().nullable().describe('YYYY-MM-DD, start of the service period'),
  billing_period_end: z.string().nullable().describe('YYYY-MM-DD, end of the service period'),
  kwh_consumed: z.number().nullable().describe('Total kWh consumed this billing period'),
  current_charges_php: z.number().nullable().describe('Charges for this billing period only, in pesos, excluding arrears/previous balance'),
  total_amount_due_php: z.number().nullable().describe('Total amount due in pesos, as printed (may include arrears)'),
  generation_charge_php_per_kwh: z.number().nullable(),
  consumption_history: z
    .array(z.object({ month: z.string().describe('YYYY-MM'), kwh: z.number() }))
    .describe('Monthly kWh history printed on the bill (usually up to 12 months), oldest first. Empty if none.'),
  readability_issues: z.array(z.string()).describe('Anything blurry, cut off, ambiguous or guessed. Empty if none.'),
});

export type BillExtraction = z.infer<typeof BillExtractionSchema>;
