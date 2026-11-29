// Supabase Edge Function: parse-bill
// POST { client_id: uuid, image_paths: string[] }  (objects in the private "bill-images" bucket, "<company_id>/...")
// Reads the bill with the Claude API and saves unconfirmed rows in public.bills for the installer to check.
// Runs with the caller's JWT, so RLS decides which client and files they can reach.
// Secrets: ANTHROPIC_API_KEY (supabase secrets set ANTHROPIC_API_KEY=...). SUPABASE_URL / SUPABASE_ANON_KEY are provided.

import Anthropic from '@anthropic-ai/sdk';
import { createClient } from '@supabase/supabase-js';
import { encodeBase64 } from '@std/encoding/base64';
import {
  BillRefusedError,
  BillUnreadableError,
  extractBill,
  normalizeExtraction,
  type BillFile,
  type BillMediaType,
  type BillRow,
} from '../../../packages/bill-intake/src/index.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const MEDIA: Record<string, BillMediaType> = {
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

  // RLS: returns the row only if the caller's company owns it.
  const { data: client, error: clientErr } = await db.from('clients').select('id').eq('id', clientId).maybeSingle();
  if (clientErr) return json({ error: clientErr.message }, 500);
  if (!client) return json({ error: 'Client not found' }, 404);

  const files: BillFile[] = [];
  for (const path of paths) {
    const ext = path.split('.').pop()?.toLowerCase() ?? '';
    const { data: blob, error } = await db.storage.from('bill-images').download(path);
    if (error || !blob) return json({ error: `Cannot read ${path}` }, 403);
    if (blob.size > MAX_BYTES) return json({ error: `${path} is larger than 10 MB` }, 413);
    const mediaType = (MEDIA[ext] ?? (Object.values(MEDIA).includes(blob.type as BillMediaType) ? blob.type : null)) as BillMediaType | null;
    if (!mediaType) return json({ error: `${path}: use JPG, PNG, WEBP, GIF or PDF` }, 415);
    files.push({ base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())), mediaType });
  }

  if (!anthropic)
    return json({ error: 'The bill reader is not set up yet (no ANTHROPIC_API_KEY secret on this project).', manual_entry: true }, 503);

  let extraction;
  try {
    extraction = await extractBill(anthropic, files);
  } catch (e) {
    if (e instanceof BillRefusedError || e instanceof BillUnreadableError)
      return json({ error: e.message, manual_entry: true }, 422);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Busy — try again in a minute' }, 429);
    if (e instanceof Anthropic.APIError) return json({ error: `Bill reader unavailable (${e.status})`, manual_entry: true }, 502);
    throw e;
  }

  const { current, history, warnings } = normalizeExtraction(extraction, paths[0] ?? null);
  const rows: BillRow[] = [...(current ? [current] : []), ...history];
  const periods = rows.map((r) => r.period);
  const { data: existing, error: exErr } = await db
    .from('bills')
    .select('id, period, confirmed')
    .eq('client_id', clientId)
    .in('period', periods.length ? periods : ['1900-01-01']);
  if (exErr) return json({ error: exErr.message }, 500);
  const byPeriod = new Map((existing ?? []).map((b) => [b.period as string, b]));

  const saved: unknown[] = [];
  for (const row of rows) {
    const prev = byPeriod.get(row.period);
    if (prev?.confirmed) {
      if (row === current) warnings.push(`${row.period.slice(0, 7)} is already confirmed — not overwritten.`);
      continue;
    }
    if (prev && row !== current) continue; // never replace an existing month with history-chart data
    const q = prev
      ? db.from('bills').update(row).eq('id', prev.id).select().single()
      : db.from('bills').insert({ ...row, client_id: clientId }).select().single();
    const { data, error } = await q;
    if (error) return json({ error: error.message }, error.code === '42501' ? 403 : 500);
    saved.push(data);
  }

  return json({ extraction, warnings, bills: saved });
});
