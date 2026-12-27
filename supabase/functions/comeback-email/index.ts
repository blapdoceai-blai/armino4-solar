// Supabase Edge Function: comeback-email
// One-time email to installers who signed up and never returned (migration 95).
//
//   POST ?u=<send id>                       ← the Unsubscribe button of a mail app (no sign-in)
//   POST { action: "check" }                ← one email to Resend's own test inbox, no installer
//   POST { action: "send", campaign, since, limit }   limit is required, newest sign-ups first
//   POST { action: "status", campaign }     ← asks Resend whether each email arrived or bounced
//
// All but the first need header x-reminder-secret (reminder_cron_config). Answers never hold an email
// address. Deploy with Verify JWT OFF: the secret is the check. Secrets: RESEND_API_KEY, REMINDERS_FROM.

import { createClient } from '@supabase/supabase-js';
import { resendRequest, sameSecret } from './logic.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const RESEND = 'https://api.resend.com/emails';
const pause = () => new Promise((r) => setTimeout(r, 600)); // Resend's per-second request limit
const noAddress = (s: string) => s.replace(/[^\s"'<>]+@[^\s"'<>]+/g, '(address)').slice(0, 300);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const base = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(base, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const oneClick = (id: string) => `${base}/functions/v1/comeback-email?u=${id}`;

  const token = new URL(req.url).searchParams.get('u');
  if (token) {
    const { error } = await admin.rpc('email_unsubscribe', { p_token: token });
    return json({ ok: !error }, error ? 400 : 200);
  }

  const { data: cfg } = await admin.from('reminder_cron_config').select('secret').eq('id', 1).maybeSingle();
  if (!cfg || !sameSecret(req.headers.get('x-reminder-secret') ?? '', cfg.secret)) return json({ error: 'Not allowed' }, 401);
  const key = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('REMINDERS_FROM');
  if (!key || !from) return json({ error: 'RESEND_API_KEY or REMINDERS_FROM is missing' }, 503);
  const body = await req.json().catch(() => ({}));

  const send = async (to: string, id: string) => {
    const r = await fetch(RESEND, resendRequest(key, from, to, id, oneClick(id)));
    const out = await r.json().catch(() => ({}));
    return r.ok ? { id: String(out.id) } : { error: noAddress(`${r.status} ${out.message ?? ''}`) };
  };

  if (body.action === 'check') return json(await send('delivered@resend.dev', crypto.randomUUID()));

  if (body.action === 'send') {
    if (!body.campaign || !body.since || !Number.isInteger(body.limit) || body.limit < 1) return json({ error: 'campaign, since and limit are required' }, 400);
    const { data, error } = await admin.rpc('claim_comeback_emails', { p_campaign: body.campaign, p_since: body.since, p_limit: body.limit });
    if (error) return json({ error: error.message }, 500);
    let sent = 0;
    const errors: string[] = [];
    for (const row of (data ?? []) as { send_id: string; email: string }[]) {
      const r = await send(row.email, row.send_id).catch((e) => ({ error: noAddress(String(e)) }));
      const ok = 'id' in r;
      await admin
        .from('email_sends')
        .update(ok ? { status: 'sent', provider_id: r.id, sent_at: new Date().toISOString() } : { status: 'failed', error: r.error })
        .eq('id', row.send_id);
      if (ok) sent++;
      else errors.push(r.error);
      await pause();
    }
    return json({ claimed: data?.length ?? 0, sent, errors });
  }

  if (body.action === 'status') {
    const { data, error } = await admin.from('email_sends').select('id, provider_id').eq('campaign', body.campaign ?? '').not('provider_id', 'is', null);
    if (error) return json({ error: error.message }, 500);
    const events: Record<string, number> = {};
    for (const row of data ?? []) {
      const r = await fetch(`${RESEND}/${row.provider_id}`, { headers: { Authorization: `Bearer ${key}` } });
      const out = await r.json().catch(() => ({}));
      const event = r.ok ? String(out.last_event) : `lookup ${r.status}`;
      if (r.ok) await admin.from('email_sends').update({ last_event: event }).eq('id', row.id);
      events[event] = (events[event] ?? 0) + 1;
      await pause();
    }
    return json({ events });
  }
  return json({ error: 'Unknown action' }, 400);
});
