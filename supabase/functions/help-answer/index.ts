// Supabase Edge Function: help-answer
// POST { message_id: uuid, client_id?: uuid, unsaved?: boolean }
//   message_id: a question the signed-in person just sent in Ask ARMINO4 (migrations 63-64)
//   client_id:  the client open on their screen (2026-12-04): its last SAVED designs and safety checks are read with the
//               caller's own JWT (row level security keeps it to their company) and summarised for the model.
//               Installer staff only; crew get the summary without pesos. Suppliers and portal clients get none.
//   A screenshot sent with the question (or the latest one earlier in the conversation) is read from the private
//   feedback-files bucket with the caller's own JWT and shown to the model (2026-12-27).
// Follow-up questions get the earlier questions and answers of the same conversation (help_ai_target.history).
// Answers it at once from the app guide with the Claude API (Billy, 2026-12-04: "AI answers first, team checks").
// The answer shows to the sender as an instant answer; the message stays 'new' so the ARMINO4 team checks it.
// Who may ask, which question and the daily caps are decided by the database (help_ai_target, with the caller's JWT).
// The answer is saved with the service role (save_help_ai_answer), so nobody can write an "AI answer" by hand.
// Secrets: ANTHROPIC_API_KEY (already set for read-datasheet). SUPABASE_URL / SUPABASE_ANON_KEY /
// SUPABASE_SERVICE_ROLE_KEY are provided. Keep "Verify JWT" ON.

import Anthropic from '@anthropic-ai/sdk';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { encodeBase64 } from '@std/encoding/base64';
import { answerHelpQuestion, HELP_MODEL, MAX_SCREENSHOT_BYTES, screenshotType, type HelpScreenshot, type ScreenshotState } from '../../../packages/datasheet-reader/src/help.ts';
import { designContextText, loadDesignContext, roleGetsDesign, roleSeesMoney } from '../../../packages/datasheet-reader/src/design-context.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const anthropic = apiKey ? new Anthropic({ apiKey }) : null;
const serviceDb = serviceKey ? createClient(Deno.env.get('SUPABASE_URL')!, serviceKey, { auth: { persistSession: false } }) : null;

/**
 * The screenshot for this question, read as the caller: its own, or else the latest one in the same conversation, so
 * "and the second line?" still sees it. Only the caller's own rows and files are readable; a failure never blocks the answer.
 */
async function loadScreenshot(db: SupabaseClient, id: string): Promise<{ image: HelpScreenshot | null; state?: ScreenshotState }> {
  const { data: own } = await db.from('feedback_messages').select('user_id, screenshot_path, thread_id, created_at').eq('id', id).maybeSingle();
  if (!own) return { image: null };
  let path = own.screenshot_path as string | null;
  let state: ScreenshotState = 'new';
  if (!path && own.thread_id) {
    const { data: before } = await db.from('feedback_messages').select('screenshot_path')
      .eq('user_id', own.user_id).or(`id.eq.${own.thread_id},thread_id.eq.${own.thread_id}`)
      .not('screenshot_path', 'is', null).lte('created_at', own.created_at)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    path = (before?.screenshot_path as string | undefined) ?? null;
    state = 'earlier';
  }
  if (!path) return { image: null };
  const { data: blob, error } = await db.storage.from('feedback-files').download(path);
  const mediaType = blob ? screenshotType(path, blob.type) : null;
  if (error || !blob || !mediaType || blob.size > MAX_SCREENSHOT_BYTES) {
    console.error('screenshot', error?.message ?? `${blob?.type} ${blob?.size} bytes`);
    return { image: null, state: 'unreadable' };
  }
  return { image: { base64: encodeBase64(new Uint8Array(await blob.arrayBuffer())), mediaType }, state };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  if (!anthropic || !serviceDb) return json({ error: 'Instant answers are not set up yet; the team will reply.' }, 503);

  let body: { message_id?: unknown; client_id?: unknown; unsaved?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const id = typeof body.message_id === 'string' && UUID.test(body.message_id) ? body.message_id : null;
  if (!id) return json({ error: 'message_id is required' }, 400);
  const clientId = typeof body.client_id === 'string' && UUID.test(body.client_id) ? body.client_id : null;

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: target, error: tErr } = await db.rpc('help_ai_target', { p_id: id }).maybeSingle();
  if (tErr) return json({ error: tErr.message }, 400);
  const t = target as { message: string; page: string | null; role: string | null; history?: { q: string; a: string | null }[] | null } | null;
  if (!t) return json({ error: 'Message not found' }, 404);

  // The open client's saved design, read as the caller (never with the service role). A failure only drops the summary.
  let design: string | null = null;
  if (clientId && roleGetsDesign(t.role)) {
    try {
      const ctx = await loadDesignContext(db, clientId, { showMoney: roleSeesMoney(t.role), unsaved: body.unsaved === true });
      design = ctx ? designContextText(ctx) : null;
    } catch (e) {
      console.error('design context', (e as Error).message);
    }
  }

  let shot: Awaited<ReturnType<typeof loadScreenshot>> = { image: null };
  try {
    shot = await loadScreenshot(db, id);
  } catch (e) {
    console.error('screenshot', (e as Error).message);
  }

  try {
    const r = await answerHelpQuestion(anthropic, {
      question: t.message, page: t.page, role: t.role, history: Array.isArray(t.history) ? t.history : [], design,
      screenshot: shot.image, screenshotState: shot.state,
    });
    const { error } = await serviceDb.rpc('save_help_ai_answer', {
      p_id: id, p_answer: r.answer.answer, p_covered: r.answer.covered_by_guide, p_model: r.model,
      p_input_tokens: r.inputTokens, p_output_tokens: r.outputTokens, p_error: null,
    });
    if (error) return json({ error: error.message }, 500);
    return json({ answer: r.answer.answer, covered: r.answer.covered_by_guide, used_design: !!design });
  } catch (e) {
    const reason = e instanceof Anthropic.APIError ? `Claude API ${e.status ?? ''}: ${String(e.message).slice(0, 200)}` : (e as Error).message;
    await serviceDb.rpc('save_help_ai_answer', {
      p_id: id, p_answer: null, p_covered: false, p_model: HELP_MODEL, p_input_tokens: null, p_output_tokens: null, p_error: reason,
    });
    return json({ error: 'No instant answer this time; the team will reply.' }, 502);
  }
});
