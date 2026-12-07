import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { ReceiptExtractionSchema, type ReceiptExtraction } from './schema.ts';

export const RECEIPT_MODEL = 'claude-opus-5-5';

export type ReceiptMediaType = 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' | 'application/pdf';

export interface ReceiptFile {
  base64: string;
  mediaType: ReceiptMediaType;
}

export class ReceiptRefusedError extends Error {}
export class ReceiptUnreadableError extends Error {}

const system = (disciplines: string[]) => `You read Philippine receipts for a solar installer's construction expense tracker:
hardware and electrical supply sales invoices, official receipts, cash slips, acknowledgment receipts and payroll sheets.
Return only what is printed. Use null for anything not visible; never invent a number.
Amounts are pesos as plain numbers without commas or the ₱ sign. Dates are YYYY-MM-DD. Several photos = one receipt.
List every purchased line with its line amount. Put the 12% VAT in vat_php only; do not add it as a line.
For each line pick the discipline it belongs to from this list, written exactly as here:
${disciplines.map((d) => `- ${d}`).join('\n')}
Solar guide: panels, inverters, batteries, meters = equipment; rails, clamps, MC4, dongles = accessories;
breakers, fuses, SPDs, isolators, wires, cables, lugs, enclosures = parts; conduit, PVC, fittings, bolts, anchors,
sealant, steel, cement = construction materials; wages = labor; scaffold or ladder rental, hauling = scaffolding.
List anything blurry, cut off or uncertain in readability_issues.`;

/** Sends one receipt (photos / a PDF) to Claude and returns the structured fields. */
export async function extractReceipt(client: Anthropic, files: ReceiptFile[], disciplines: string[]): Promise<ReceiptExtraction> {
  if (files.length === 0) throw new ReceiptUnreadableError('No receipt file given');
  const content: Anthropic.Beta.BetaContentBlockParam[] = files.map((f) =>
    f.mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.base64 } }
      : { type: 'image', source: { type: 'base64', media_type: f.mediaType, data: f.base64 } },
  );
  content.push({ type: 'text', text: 'Extract the fields and every line item from this receipt.' });

  const response = await client.beta.messages.parse({
    model: RECEIPT_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: system(disciplines),
    output_config: { effort: 'medium', format: betaZodOutputFormat(ReceiptExtractionSchema) },
    messages: [{ role: 'user', content }],
  });

  if (response.stop_reason === 'refusal') throw new ReceiptRefusedError('The receipt could not be processed (refused).');
  if (response.stop_reason === 'max_tokens') throw new ReceiptUnreadableError('The response was cut off.');
  if (!response.parsed_output) throw new ReceiptUnreadableError('Could not read structured fields from the receipt.');
  return response.parsed_output;
}
