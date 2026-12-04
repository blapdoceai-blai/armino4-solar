// Supabase Edge Function: read-datasheet
// POST { item_id: uuid }  (a panel, inverter or battery whose datasheet is in the private "supplier-files" bucket)
// Reads the datasheet with the Claude API and saves the values as UNVERIFIED specs for the review screen
// (migration 50). A product named for a whole series is split into one product per model (migration 54).
// Only the ARMINO4 team and the supplier that added the product may call it.
// Runs with the caller's JWT, so the database decides who may read which product and file.
// Secrets: ANTHROPIC_API_KEY (supabase secrets set ANTHROPIC_API_KEY=...). SUPABASE_URL / SUPABASE_ANON_KEY are provided.

import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { encodeBase64 } from '@std/encoding/base64';
import {
  DATASHEET_MODEL,
  DatasheetRefusedError,
  DatasheetUnreadableError,
  extractDatasheet,
  type DatasheetMediaType,
} from '../../../packages/datasheet-reader/src/index.ts';
import { ITEM_TYPES, readOutcome, seriesModels } from './logic.ts';
import type { DatasheetItemType } from '../../../packages/solar-engine/src/datasheet-reading.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const MEDIA: Record<string, DatasheetMediaType> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const MAX_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) : null;

/** The API's error text without the request id noise, short enough for the review screen. */
function apiReason(e: InstanceType<typeof Anthropic.APIError>): string {
  const body = e.error as { error?: { message?: string } } | undefined;
  return (body?.error?.message ?? e.message ?? 'unknown error').replace(/\s+/g, ' ').slice(0, 300);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });

  let body: { item_id?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const itemId = typeof body.item_id === 'string' && UUID.test(body.item_id) ? body.item_id : null;
  if (!itemId) return json({ error: 'item_id is required' }, 400);

  // Who may read it, which file, and the daily cap: all decided by the database.
  const { data: target, error: tErr } = await db.rpc('datasheet_read_target', { p_item: itemId }).maybeSingle();
  if (tErr) return json({ error: tErr.message }, /not found/i.test(tErr.message) ? 404 : 400);
  const t = target as { type: string; brand: string; model: string; datasheet_path: string } | null;
  if (!t) return json({ error: 'Product not found' }, 404);
  if (!ITEM_TYPES.includes(t.type as DatasheetItemType)) return json({ error: 'Only panels, inverters and batteries are read' }, 400);
  const type = t.type as DatasheetItemType;

  if (!anthropic)
    return json({ error: 'The datasheet reader is not set up yet (no ANTHROPIC_API_KEY secret on this project). Type the values in.', manual_entry: true }, 503);

  const { data: blob, error: fErr } = await db.storage.from('supplier-files').download(t.datasheet_path);
  if (fErr || !blob) return json({ error: 'Cannot open the datasheet file' }, 403);
  if (blob.size > MAX_BYTES) return json({ error: 'The datasheet is larger than 10 MB' }, 413);
  const ext = t.datasheet_path.split('.').pop()?.toLowerCase() ?? '';
  const mediaType = MEDIA[ext] ?? (Object.values(MEDIA).includes(blob.type as DatasheetMediaType) ? (blob.type as DatasheetMediaType) : null);
  if (!mediaType) return json({ error: 'Use a PDF, PNG or JPG datasheet' }, 415);

  const fail = async (message: string, status: number) => {
    await db.rpc('record_datasheet_read', {
      p_item: itemId, p_path: t.datasheet_path, p_status: 'failed', p_model: DATASHEET_MODEL, p_extraction: null, p_reading: null,
      p_problems: null, p_specs: null, p_error: message, p_input_tokens: null, p_output_tokens: null,
    });
    return json({ error: message, manual_entry: true }, status);
  };

  let extraction;
  try {
    extraction = await extractDatasheet(anthropic, { type, brand: t.brand, model: t.model }, [
      { base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())), mediaType },
    ]);
  } catch (e) {
    if (e instanceof DatasheetRefusedError || e instanceof DatasheetUnreadableError) return fail(`${e.message} Type the values in.`, 422);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Busy — try again in a minute' }, 429);
    if (e instanceof Anthropic.APIError) {
      // Keep the API's own reason (e.g. low credit balance, invalid key) so the team can fix it.
      console.error('read-datasheet: Claude API error', e.status, e.message);
      return fail(`Datasheet reader unavailable (${e.status}: ${apiReason(e)}). Type the values in or try later.`, 502);
    }
    throw e;
  }

  const o = readOutcome(type, { brand: t.brand, model: t.model }, extraction.parsed);
  const { data: specs, error: sErr } = await db.rpc('record_datasheet_read', {
    p_item: itemId,
    p_path: t.datasheet_path,
    p_status: 'done',
    p_model: extraction.model,
    p_extraction: extraction.parsed,
    p_reading: o.reading,
    p_problems: o.problems,
    p_specs: o.spec,
    p_error: null,
    p_input_tokens: extraction.inputTokens,
    p_output_tokens: extraction.outputTokens,
  });
  if (sErr) return json({ error: sErr.message }, 400);

  // A series name ("SUN-7/7.6/8/10/12K-…") on a sheet with a column per model: one product per model (migration 54).
  // The caller then reads each new product from its own column.
  const models = seriesModels({ brand: t.brand, model: t.model }, extraction.parsed);
  if (models) {
    const { data: split, error: pErr } = await db.rpc('split_series_product', { p_item: itemId, p_models: models });
    if (pErr) return json({ specs, reading: o.reading, problems: o.problems, extraction: extraction.parsed, series_error: pErr.message });
    return json({ specs, reading: o.reading, problems: o.problems, extraction: extraction.parsed, series: split });
  }

  return json({ specs, reading: o.reading, problems: o.problems, extraction: extraction.parsed });
});
