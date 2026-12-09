// Supabase Edge Function: read-datasheet
// POST { item_id: uuid }  (a panel, inverter or battery whose datasheet is in the private "supplier-files" bucket)
// POST { price_list_path }  (a supplier's price list: PDF, photo or CSV; every priced line, matched to listed products, migration 60)
// POST { datasheet_path, supplier_id?, note? }  (only the file: the reader works out the kind of product, the brand and
//   every model, and adds one product per model; an unclear sheet is held for the team, migration 58)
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
  identifyDatasheet,
  readPriceList,
  type DatasheetMediaType,
} from '../../../packages/datasheet-reader/src/index.ts';
import { ITEM_TYPES, intakeDecision, priceLines, priceListDate, readOutcome, seriesModels } from './logic.ts';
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
// Provided to every Supabase function: used only to mark specs checked automatically.
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const serviceDb = serviceKey ? createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } }) : null;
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

  let body: { item_id?: unknown; datasheet_path?: unknown; supplier_id?: unknown; note?: unknown; price_list_path?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  if (typeof body.datasheet_path === 'string') return intake(db, body);
  if (typeof body.price_list_path === 'string') return priceList(db, body.price_list_path);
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

  // Every rule passed: checked automatically, ready for designs with no button (migration 59). Uses the service
  // key, so a signed-in person can't mark their own values checked; anything else waits for the ARMINO4 team.
  let autoChecked = false;
  if (o.autoOk && serviceDb) {
    const { data: checked, error: aErr } = await serviceDb.rpc('auto_check_datasheet_specs', { p_item: itemId });
    if (aErr) console.error('read-datasheet: automatic check not saved', aErr.message);
    autoChecked = !aErr && checked != null;
  }
  return json({ specs, reading: o.reading, problems: o.problems, extraction: extraction.parsed, auto_checked: autoChecked });
});

type Db = ReturnType<typeof createClient>;

/** Only the file was sent: work out what it is and add one product per model, or hold it for the team. */
async function intake(db: Db, body: { datasheet_path?: unknown; supplier_id?: unknown; note?: unknown }): Promise<Response> {
  const path = String(body.datasheet_path);
  const supplier = typeof body.supplier_id === 'string' && UUID.test(body.supplier_id) ? body.supplier_id : null;
  const note = typeof body.note === 'string' ? body.note.slice(0, 300) : null;
  if (path.length > 400 || path.includes('..')) return json({ error: 'Upload the datasheet first' }, 400);

  // Who may send this file, and the daily cap: decided by the database.
  const { error: cErr } = await db.rpc('datasheet_intake_check', { p_path: path, p_supplier: supplier });
  if (cErr) return json({ error: cErr.message }, 400);
  if (!anthropic) return json({ error: 'The datasheet reader is not set up yet (no ANTHROPIC_API_KEY secret on this project).' }, 503);

  const { data: blob, error: fErr } = await db.storage.from('supplier-files').download(path);
  if (fErr || !blob) return json({ error: 'Cannot open the datasheet file' }, 403);
  if (blob.size > MAX_BYTES) return json({ error: 'The datasheet is larger than 10 MB' }, 413);
  const ext = path.split('.').pop()?.toLowerCase() ?? '';
  const mediaType = MEDIA[ext] ?? (Object.values(MEDIA).includes(blob.type as DatasheetMediaType) ? (blob.type as DatasheetMediaType) : null);
  if (!mediaType) return json({ error: 'Use a PDF, PNG or JPG datasheet' }, 415);

  const save = (status: 'added' | 'held' | 'failed', fields: { type?: string; brand?: string; models?: string[]; types?: string[]; reason?: string; inTok?: number; outTok?: number }) =>
    db.rpc('datasheet_intake_save', {
      p_path: path, p_supplier: supplier, p_status: status, p_type: fields.type ?? null, p_brand: fields.brand ?? null,
      p_models: fields.models ?? [], p_types: fields.types ?? null, p_reason: fields.reason ?? null, p_note: note, p_input_tokens: fields.inTok ?? null, p_output_tokens: fields.outTok ?? null,
    });

  let read;
  try {
    read = await identifyDatasheet(anthropic, [{ base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())), mediaType }]);
  } catch (e) {
    let reason: string;
    if (e instanceof DatasheetRefusedError || e instanceof DatasheetUnreadableError) reason = e.message;
    else if (e instanceof Anthropic.RateLimitError) return json({ error: 'Busy — try again in a minute' }, 429);
    else if (e instanceof Anthropic.APIError) {
      console.error('read-datasheet intake: Claude API error', e.status, e.message);
      reason = `Datasheet reader unavailable (${e.status}: ${apiReason(e)}). Try again later.`;
    } else throw e;
    await save('failed', { reason });
    return json({ intake: { status: 'failed', reason, products: [] } });
  }

  const x = read.parsed;
  const d = intakeDecision(x);
  const tokens = { inTok: read.inputTokens, outTok: read.outputTokens };
  if (d.hold && d.priceList) {
    // A price list, not a datasheet: held with the supplier's name as its "brand"; the app offers to read its prices.
    const { error } = await save('held', { type: 'other', brand: d.priceList.supplier, models: [], types: [], reason: d.reason, ...tokens });
    if (error) return json({ error: error.message }, 400);
    return json({ intake: { status: 'held', reason: d.reason, type: 'other', brand: d.priceList.supplier, models: [], products: [], price_list: true, supplier_name: d.priceList.supplier, path } });
  }
  if (d.hold) {
    const { error } = await save('held', { type: x.sheet_product, brand: x.brand, models: x.models.slice(0, 40).map((m) => m.code), types: x.models.slice(0, 40).map((m) => m.product), reason: d.reason, ...tokens });
    if (error) return json({ error: error.message }, 400);
    return json({ intake: { status: 'held', reason: d.reason, type: x.sheet_product, brand: x.brand, models: x.models.map((m) => m.code), products: [] } });
  }
  const { data, error } = await save('added', { type: d.type, brand: d.brand, models: d.models, types: d.types, ...tokens });
  if (error) return json({ error: error.message }, 400);
  const products = ((data ?? []) as { id: string; model: string; action: string }[]).map((r) => ({ id: r.id, model: r.model, action: r.action }));
  return json({ intake: { status: 'added', type: d.type, brand: d.brand, models: d.models, products } });
}

const PRICE_MEDIA: Record<string, DatasheetMediaType | 'text'> = { ...MEDIA, csv: 'text', txt: 'text' };

/** A supplier's price list: read once, each priced line matched to a listed product. Nothing is saved yet. */
async function priceList(db: Db, path: string): Promise<Response> {
  if (path.length > 400 || path.includes('..')) return json({ error: 'Upload the price list first' }, 400);
  const { error: cErr } = await db.rpc('price_list_read_check', { p_path: path });
  if (cErr) return json({ error: cErr.message }, 400);
  if (!anthropic) return json({ error: 'The reader is not set up yet (no ANTHROPIC_API_KEY secret on this project).' }, 503);

  const { data: blob, error: fErr } = await db.storage.from('supplier-files').download(path);
  if (fErr || !blob) return json({ error: 'Cannot open the price list file' }, 403);
  if (blob.size > MAX_BYTES) return json({ error: 'The price list is larger than 10 MB. Upload it in parts.' }, 413);
  const kind = PRICE_MEDIA[path.split('.').pop()?.toLowerCase() ?? ''];
  if (!kind) return json({ error: 'Use a PDF, photo (PNG or JPG) or Excel price list' }, 415);
  const file = kind === 'text' ? { text: await blob.text() } : { base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())), mediaType: kind };

  const record = (status: 'done' | 'failed', lines: number | null, error: string | null, inTok: number | null, outTok: number | null) =>
    db.rpc('record_price_list_read', { p_path: path, p_status: status, p_line_count: lines, p_error: error, p_input_tokens: inTok, p_output_tokens: outTok });

  let read;
  try {
    read = await readPriceList(anthropic, [file]);
  } catch (e) {
    let reason: string;
    if (e instanceof DatasheetRefusedError || e instanceof DatasheetUnreadableError) reason = e.message;
    else if (e instanceof Anthropic.RateLimitError) return json({ error: 'Busy — try again in a minute' }, 429);
    else if (e instanceof Anthropic.APIError) {
      console.error('read-datasheet price list: Claude API error', e.status, e.message);
      reason = `The reader is unavailable (${e.status}: ${apiReason(e)}). Try again later.`;
    } else throw e;
    await record('failed', null, reason, null, null);
    return json({ error: reason }, 422);
  }

  const lines = priceLines(read.parsed);
  await record('done', lines.length, null, read.inputTokens, read.outputTokens);
  const { data: matches, error: mErr } = await db.rpc('match_price_list', { p_lines: lines.map((l) => ({ brand: l.brand, model: l.model })) });
  if (mErr) return json({ error: mErr.message }, 400);
  const byIdx = new Map(((matches ?? []) as { idx: number; id: string; type: string; name: string; status: string }[]).map((m) => [m.idx, m]));
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  return json({
    price_list: {
      supplier_name: read.parsed.supplier_name,
      price_date: priceListDate(read.parsed, today),
      notes: read.parsed.notes,
      lines: lines.map((l, i) => {
        const m = byIdx.get(i + 1);
        return { ...l, match: m ? { id: m.id, type: m.type, name: m.name, status: m.status } : null };
      }),
    },
  });
}
