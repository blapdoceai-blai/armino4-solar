// Supabase Edge Function: read-receipt (Solar Construction Expenses Tracker, migration 74)
// POST { client_id: uuid, image_paths: string[] }  (objects in the private "receipt-images" bucket, "<company_id>/<client_id>/...")
// Reads one receipt with the Claude API and returns supplier, totals and line items with a suggested discipline.
// Saves nothing: the app assigns disciplines (remembered items, keywords, then this suggestion), shows them,
// and saves after the user checks. Runs with the caller's JWT, so RLS decides which project and files they reach.
// Secrets: ANTHROPIC_API_KEY. SUPABASE_URL / SUPABASE_ANON_KEY are provided.

import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { encodeBase64 } from '@std/encoding/base64';
import {
  extractReceipt,
  ReceiptRefusedError,
  ReceiptUnreadableError,
  type ReceiptFile,
  type ReceiptMediaType,
} from '../../../packages/receipt-intake/src/index.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const MEDIA: Record<string, ReceiptMediaType> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf',
};
const MAX_FILES = 4;
const MAX_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) : null;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);

  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: auth } },
  });

  let body: { client_id?: unknown; image_paths?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const clientId = typeof body.client_id === 'string' && UUID.test(body.client_id) ? body.client_id : null;
  const paths = Array.isArray(body.image_paths) ? body.image_paths.filter((p): p is string => typeof p === 'string') : [];
  if (!clientId) return json({ error: 'client_id is required' }, 400);
  if (paths.length === 0 || paths.length > MAX_FILES) return json({ error: `Send 1–${MAX_FILES} image_paths` }, 400);
  if (paths.some((p) => p.split('/')[1] !== clientId)) return json({ error: 'Files must be in this project\'s folder' }, 400);

  // RLS: the project and the disciplines come back only for the caller's company.
  const { data: client, error: clientErr } = await db.from('clients').select('id').eq('id', clientId).maybeSingle();
  if (clientErr) return json({ error: clientErr.message }, 500);
  if (!client) return json({ error: 'Project not found' }, 404);
  const { data: disciplines, error: dErr } = await db.from('expense_disciplines').select('name').eq('active', true).order('sort');
  if (dErr) return json({ error: dErr.message }, 500);

  const files: ReceiptFile[] = [];
  for (const path of paths) {
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    const { data: blob, error } = await db.storage.from('receipt-images').download(path);
    if (error || !blob) return json({ error: `Cannot read ${path}` }, 403);
    if (blob.size > MAX_BYTES) return json({ error: `${path} is larger than 10 MB` }, 413);
    const mediaType = MEDIA[ext];
    if (!mediaType) return json({ error: `${path}: use JPG, PNG, WEBP, GIF or PDF` }, 415);
    files.push({ base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())), mediaType });
  }

  if (!anthropic)
    return json({ error: 'The receipt reader is not set up yet (no ANTHROPIC_API_KEY secret on this project).', manual_entry: true }, 503);

  try {
    const extraction = await extractReceipt(anthropic, files, (disciplines ?? []).map((d) => d.name as string));
    if (!extraction.is_receipt) return json({ error: 'This does not look like a receipt. Enter the items by hand.', manual_entry: true }, 422);
    return json({ extraction });
  } catch (e) {
    if (e instanceof ReceiptRefusedError || e instanceof ReceiptUnreadableError) return json({ error: e.message, manual_entry: true }, 422);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Busy — try again in a minute' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `Receipt reader unavailable (${e.status})`, manual_entry: true }, 502);
    throw e;
  }
});
