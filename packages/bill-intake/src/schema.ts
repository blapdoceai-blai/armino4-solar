import { z } from 'zod';

/**
 * What Claude reads off one Philippine electric bill (photo or PDF): Meralco, another private utility
 * (Visayan Electric, Davao Light, ...) or an electric cooperative (2026-12-07). Null = not visible.
 * Keep the nullable fields at 16 or fewer (structured-output limit on union-typed parameters).
 */
export const BillExtractionSchema = z.object({
  is_electric_bill: z.boolean().describe('True if this is a Philippine electricity bill or statement of account from any distribution utility or electric cooperative'),
  utility_name: z.string().nullable().describe('The utility or electric cooperative that issued the bill, as printed (e.g. "Meralco", "Davao Light", "CEBECO II")'),
  account_number: z.string().nullable(),
  customer_name: z.string().nullable(),
  service_address: z.string().nullable(),
  billing_period_start: z.string().nullable().describe('YYYY-MM-DD, start of the service period'),
  billing_period_end: z.string().nullable().describe('YYYY-MM-DD, end of the service period'),
  kwh_consumed: z.number().nullable().describe('Total kWh consumed this billing period'),
  current_charges_php: z.number().nullable().describe('Charges for this billing period only, in pesos, excluding arrears/previous balance'),
  total_amount_due_php: z.number().nullable().describe('Total amount due in pesos, as printed (may include arrears)'),
  generation_charge_php_per_kwh: z.number().nullable().describe('Generation charge per kWh from the rate breakdown, ₱/kWh'),
  fixed_charges_php: z
    .number()
    .nullable()
    .describe('Fixed monthly charges that do not depend on kWh (fixed metering/supply/customer charge), total in pesos, VAT included if shown'),
  printed_rate_php_per_kwh: z.number().nullable().describe('The overall rate printed on the bill such as "Your rate this month", ₱/kWh; null if not printed'),
  average_monthly_kwh_12m: z.number().nullable().describe('Printed average monthly consumption over the last 12 months, kWh'),
  consumption_history: z
    .array(
      z.object({
        month: z.string().describe('YYYY-MM'),
        kwh: z.number(),
        approximate: z.boolean().describe('True when read from a rounded chart label such as "1.1k"'),
      }),
    )
    .describe('Monthly kWh for the 12 most recent billing months printed on the bill, oldest first. Empty if none.'),
  readability_issues: z.array(z.string()).describe('Anything blurry, cut off, ambiguous or guessed. Empty if none.'),
});

export type BillExtraction = z.infer<typeof BillExtractionSchema>;
