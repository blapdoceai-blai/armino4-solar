import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { BillExtractionSchema, type BillExtraction } from './schema.ts';

export const BILL_MODEL = 'claude-opus-5-5';

export type BillMediaType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf';

export interface BillFile {
  base64: string;
  mediaType: BillMediaType;
}

const SYSTEM = `You read Philippine electricity bills for a solar installer's sizing tool: Meralco, other private
distribution utilities (Visayan Electric, Davao Light, MORE Power, ...) and electric cooperatives. Layouts differ;
find the same facts on any of them.
Return only what is printed on the bill. Use null for anything not visible; never estimate a number.
Amounts are in Philippine pesos and kWh, as plain numbers without commas or currency signs.
Dates are YYYY-MM-DD; history months are YYYY-MM. If several pages or photos are given, they are the same bill.
current_charges_php is the charges for this billing period only (Meralco: "Charges for this billing period"),
not arrears, previous balance or penalties. fixed_charges_php adds the per-month charges that do not depend on kWh
(fixed metering, fixed supply, customer or meter charge); null if the bill has none or you cannot find them.
For consumption_history, use the monthly consumption chart or table: take only the 12 most recent months, not the
previous-year comparison bars. Chart labels such as "1.1k" mean 1100 kWh and are approximate (approximate: true).
List anything blurry, cut off or uncertain in readability_issues.`;

export class BillRefusedError extends Error {}
export class BillUnreadableError extends Error {}

/**
 * Sends one bill (one or more photos / a PDF) to Claude and returns the structured fields.
 * Uses server-side refusal fallbacks ("default") so a classifier decline retries on the recommended model.
 */
export async function extractBill(client: Anthropic, files: BillFile[]): Promise<BillExtraction> {
  if (files.length === 0) throw new BillUnreadableError('No bill file given');
  const content: Anthropic.Beta.BetaContentBlockParam[] = files.map((f) =>
    f.mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.base64 } }
      : { type: 'image', source: { type: 'base64', media_type: f.mediaType, data: f.base64 } },
  );
  content.push({ type: 'text', text: 'Extract the fields from this electric bill.' });

  const response = await client.beta.messages.parse({
    model: BILL_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'medium', format: betaZodOutputFormat(BillExtractionSchema) },
    messages: [{ role: 'user', content }],
  });

  if (response.stop_reason === 'refusal') throw new BillRefusedError('The bill could not be processed (refused).');
  if (response.stop_reason === 'max_tokens') throw new BillUnreadableError('The response was cut off.');
  if (!response.parsed_output) throw new BillUnreadableError('Could not read structured fields from the bill.');
  return response.parsed_output;
}
