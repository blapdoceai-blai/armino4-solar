import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { DatasheetItemType } from '../../solar-engine/src/datasheet-reading.ts';
import { IdentifySchema, PriceListSchema, SCHEMAS, type DatasheetExtraction, type DatasheetIdentity, type PriceListExtraction } from './schema.ts';

export const DATASHEET_MODEL = 'claude-opus-5-5';

export type DatasheetMediaType = 'image/jpeg' | 'image/png' | 'application/pdf';

export interface DatasheetFile {
  base64: string;
  mediaType: DatasheetMediaType;
}

export interface DatasheetProduct {
  type: DatasheetItemType;
  brand: string;
  model: string;
}

const KIND: Record<DatasheetItemType, string> = {
  panel: 'solar PV module (panel)',
  inverter: 'solar inverter (grid-tie or hybrid)',
  battery: 'battery for a solar inverter',
};

const SYSTEM = `You read equipment datasheets for a Philippine solar installer's design tool. The values you return feed
electrical safety checks (string voltage in the cold, MPPT window, current per MPPT, battery voltage class),
so a wrong number can make an unsafe design look safe.

Rules:
- Return only values printed on the sheet, in the units asked for. Use null for anything not printed (inverters: 0,
  and name the field in not_printed). Never estimate, never fill from general knowledge of the brand.
- Many sheets cover several models or power classes in one table. Use only the column or row for the exact model asked
  about, and say which in column_used. If the exact model is not on the sheet, set model_matches false and use null
  unless one column clearly matches. Never mix values from two columns.
- Always list every model the sheet has a column or row for in models_on_sheet, with its full code.
- If the model asked about is a series name covering several columns (e.g. "SUN-7/7.6/8/10/12K-..."), set asked_is_series
  true and fill only values that are identical in every column; each model is then added and read on its own.
- Panels: use STC values, not NOCT/NMOT. Use front-side values for bifacial modules, not bifacial-gain rows.
- Inverters: the MPPT range is the "MPPT voltage range", not the start-up voltage or the full DC range. When trackers differ
  (e.g. "2+1+1" strings, "36/18/18 A"), list them in mppts. Convert W to kW for power ratings. For max PV power use
  "Max. PV access power" (or "Max. PV array power") when printed, else "Max. PV input power". An AC current printed as a
  pair ("40/38.3") is input/output: first number = max AC input, second = max AC output.
- Batteries: give one battery (module or pack as sold), not a stacked system, unless only the system is printed (then say so in notes).
  For charge/discharge current use the recommended (standard) continuous current, not the max or peak C-rate row.
- For every value you return, add an evidence entry with the page number and the text exactly as printed.
- Put anything unclear, cut off, or that a reviewer should double-check in notes. The reviewer may be a supplier's
  salesperson, not an engineer: one plain sentence per note, no jargon. When the sheet gives another reasonable value for
  a field (e.g. the max current next to the recommended one you used), name that field and give it as suggested_value.
  Do not write notes that only repeat what you did correctly.`;

export interface DatasheetRead {
  parsed: DatasheetExtraction;
  /** The model that answered (a refusal fallback may have served it). */
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export class DatasheetRefusedError extends Error {}
export class DatasheetUnreadableError extends Error {}

/**
 * Sends one datasheet (PDF pages or photos of one product) to Claude and returns the structured reading.
 * Uses server-side refusal fallbacks ("default") so a classifier decline retries on the recommended model.
 */
export async function extractDatasheet(client: Anthropic, product: DatasheetProduct, files: DatasheetFile[]): Promise<DatasheetRead> {
  if (files.length === 0) throw new DatasheetUnreadableError('No datasheet file given');
  const content: Anthropic.Beta.BetaContentBlockParam[] = files.map((f) =>
    f.mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.base64 } }
      : { type: 'image', source: { type: 'base64', media_type: f.mediaType, data: f.base64 } },
  );
  content.push({
    type: 'text',
    text: `Product: ${KIND[product.type]}\nBrand: ${product.brand}\nModel: ${product.model}\n\nRead the values for this exact model from the datasheet.`,
  });

  const response = await client.beta.messages.parse({
    model: DATASHEET_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    output_config: { effort: 'high', format: betaZodOutputFormat(SCHEMAS[product.type]) },
    messages: [{ role: 'user', content }],
  });

  if (response.stop_reason === 'refusal') throw new DatasheetRefusedError('The datasheet could not be processed (refused).');
  if (response.stop_reason === 'max_tokens') throw new DatasheetUnreadableError('The response was cut off.');
  if (!response.parsed_output) throw new DatasheetUnreadableError('Could not read structured values from the datasheet.');
  return {
    parsed: response.parsed_output as DatasheetExtraction,
    model: response.model ?? DATASHEET_MODEL,
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
  };
}

const IDENTIFY_SYSTEM = `You sort equipment datasheets for a Philippine solar installer's design tool. Someone uploaded a file without
saying what it is. Say what kind of product the sheet is for, the brand, and every model it covers, exactly as printed.
Never guess: if the kind, brand or a model code is not clearly printed, set sure to false and say why in notes.
Only panels, inverters and batteries for solar systems count; anything else (cables, breakers, mounting, brochures
without a technical table) is "other". One sheet may cover several kinds (e.g. an inverter and its matching battery):
give each model its own kind.
A supplier or distributor price list (lines of products with prices, no specification tables) is not a datasheet:
set is_price_list to true, sheet_product to "other", and give the supplier's name in price_list_supplier.`;

export interface DatasheetIdentifyRead {
  parsed: DatasheetIdentity;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** Works out from the datasheet alone what product it is and which models it covers (no values yet). */
export async function identifyDatasheet(client: Anthropic, files: DatasheetFile[]): Promise<DatasheetIdentifyRead> {
  if (files.length === 0) throw new DatasheetUnreadableError('No datasheet file given');
  const content: Anthropic.Beta.BetaContentBlockParam[] = files.map((f) =>
    f.mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.base64 } }
      : { type: 'image', source: { type: 'base64', media_type: f.mediaType, data: f.base64 } },
  );
  content.push({ type: 'text', text: 'What product is this datasheet for, which brand, and which models does it cover?' });
  const response = await client.beta.messages.parse({
    model: DATASHEET_MODEL,
    max_tokens: 8000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: IDENTIFY_SYSTEM,
    output_config: { effort: 'medium', format: betaZodOutputFormat(IdentifySchema) },
    messages: [{ role: 'user', content }],
  });
  if (response.stop_reason === 'refusal') throw new DatasheetRefusedError('The datasheet could not be processed (refused).');
  if (response.stop_reason === 'max_tokens') throw new DatasheetUnreadableError('The response was cut off.');
  if (!response.parsed_output) throw new DatasheetUnreadableError('Could not tell what the datasheet is for.');
  return {
    parsed: response.parsed_output as DatasheetIdentity,
    model: response.model ?? DATASHEET_MODEL,
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
  };
}

const PRICE_LIST_SYSTEM = `You read supplier price lists for a Philippine solar installer's design tool. Copy every priced line exactly
as printed: brand, full model code, unit price in pesos, unit, VAT note and minimum order. Never invent a price, model or
brand: leave it empty or 0 when it is not printed, and say in notes what is unclear. Prices with a wholesale and a retail
column: use the price for one unit and note the other.`;

/** A price list file: a PDF or photo, or a spreadsheet already turned into CSV text. */
export type PriceListFile = DatasheetFile | { text: string };

export interface PriceListRead {
  parsed: PriceListExtraction;
  model: string;
  inputTokens: number;
  outputTokens: number;
}

/** Reads every priced line of a supplier price list (one read per upload). */
export async function readPriceList(client: Anthropic, files: PriceListFile[]): Promise<PriceListRead> {
  if (files.length === 0) throw new DatasheetUnreadableError('No price list file given');
  const content: Anthropic.Beta.BetaContentBlockParam[] = files.map((f) =>
    'text' in f
      ? { type: 'document', source: { type: 'text', media_type: 'text/plain', data: f.text.slice(0, 400_000) } }
      : f.mediaType === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: f.base64 } }
        : { type: 'image', source: { type: 'base64', media_type: f.mediaType, data: f.base64 } },
  );
  content.push({ type: 'text', text: 'Read every priced line of this price list.' });
  const response = await client.beta.messages.parse({
    model: DATASHEET_MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: PRICE_LIST_SYSTEM,
    output_config: { effort: 'low', format: betaZodOutputFormat(PriceListSchema) },
    messages: [{ role: 'user', content }],
  });
  if (response.stop_reason === 'refusal') throw new DatasheetRefusedError('The price list could not be processed (refused).');
  if (response.stop_reason === 'max_tokens') throw new DatasheetUnreadableError('The price list is too long to read at once. Upload it in parts (a few pages each).');
  if (!response.parsed_output) throw new DatasheetUnreadableError('Could not read the price list.');
  return {
    parsed: response.parsed_output as PriceListExtraction,
    model: response.model ?? DATASHEET_MODEL,
    inputTokens: response.usage?.input_tokens ?? 0,
    outputTokens: response.usage?.output_tokens ?? 0,
  };
}
