// Supabase Edge Function: daily-reminders
// Sends each installer company one email a day with what needs a follow-up: maintenance due, quotes
// about to expire, permits running late and service tickets still open (the list is reminder_digest()
// in migration 36). Optional: the same list is POSTed to the company's webhook (n8n → Messenger …).
//
//   POST { action: "cron" }  with header x-reminder-secret   ← pg_cron, every hour at :05
//        sends to every company whose hour has come (Manila) and that has not had today's email.
//   POST { action: "test" }  with the user's sign-in            ← Company tab, "Send me a test now"
//        sends today's list to the signed-in owner only (and to the webhook, marked as a test).
//
// Deploy with Verify JWT OFF (pg_cron has no sign-in; the secret is the check).
// Secrets: RESEND_API_KEY or BREVO_API_KEY, and REMINDERS_FROM ("ARMINO4 Solar <reminders@your-domain>").
// Optional: APP_URL (default https://armino4-solar.pages.dev).

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { asDigest, DEFAULT_APP_URL, emailHtml, emailText, manilaDate, parseFrom, pickProvider, providerRequest, sameSecret, subject, webhookBody, type Digest } from './logic.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const APP_URL = (Deno.env.get('APP_URL') ?? DEFAULT_APP_URL).split(',')[0].trim().replace(/\/$/, '');

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  try {
    if (body.action === 'cron') {
      const { data: cfg, error } = await admin.from('reminder_cron_config').select('secret').eq('id', 1).maybeSingle();
      if (error) return json({ error: /does not exist|schema cache/.test(error.message) ? 'Daily reminders are not set up yet (migration 36).' : error.message }, 503);
      if (!cfg || !sameSecret(req.headers.get('x-reminder-secret') ?? '', cfg.secret)) return json({ error: 'Not allowed' }, 401);
      return json(await runCron(admin));
    }
    if (body.action === 'test') return await runTest(req, admin, url);
    return json({ error: `Unknown action ${String(body.action ?? '')}` }, 400);
  } catch (e) {
    console.error('daily-reminders', body.action, e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

async function runCron(admin: SupabaseClient) {
  const { data: due, error } = await admin.rpc('reminder_companies_due', { p_now: new Date().toISOString() });
  if (error) throw new Error(error.message);
  const results: { company_id: string; status: string; error?: string }[] = [];
  for (const row of (due ?? []) as { company_id: string; day: string }[]) {
    const { data: logId, error: claimErr } = await admin.rpc('claim_reminder', { p_company: row.company_id, p_day: row.day });
    if (claimErr) {
      results.push({ company_id: row.company_id, status: 'failed', error: claimErr.message });
      continue;
    }
    if (!logId) continue; // another run has it
    const r = await sendOne(admin, row.company_id, row.day, false, null);
    await admin
      .from('reminder_log')
      .update({ status: r.status, channels: r.channels, recipients: r.recipients, items: r.items, error: r.error ?? null, updated_at: new Date().toISOString() })
      .eq('id', logId);
    results.push({ company_id: row.company_id, status: r.status, ...(r.error ? { error: r.error } : {}) });
  }
  return { ran_at: new Date().toISOString(), companies: results.length, results };
}

async function runTest(req: Request, admin: SupabaseClient, url: string) {
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: u, error: uErr } = await db.auth.getUser();
  if (uErr || !u.user) return json({ error: 'Sign in first' }, 401);
  const { data: profile } = await admin.from('profiles').select('company_id, role').eq('user_id', u.user.id).maybeSingle();
  if (!profile) return json({ error: 'No company profile for this user' }, 403);
  if (profile.role !== 'owner') return json({ error: 'Only the owner can send a test reminder' }, 403);
  if (!u.user.email) return json({ error: 'Your account has no email address' }, 400);

  // At most 5 tests an hour per company, so the button cannot be used to spam.
  const { count } = await admin
    .from('reminder_log')
    .select('id', { count: 'exact', head: true })
    .eq('company_id', profile.company_id)
    .eq('kind', 'test')
    .gte('created_at', new Date(Date.now() - 3600_000).toISOString());
  if ((count ?? 0) >= 5) return json({ error: 'Five tests in the last hour. Try again later.' }, 429);

  const day = manilaDate();
  const r = await sendOne(admin, profile.company_id, day, true, u.user.email.toLowerCase());
  await admin.from('reminder_log').insert({
    company_id: profile.company_id, day, kind: 'test', status: r.status, channels: r.channels, recipients: r.recipients,
    items: r.items, error: r.error ?? null, sent_by: u.user.id,
  });
  if (r.status === 'failed') return json({ error: r.error ?? 'Sending failed', ...r }, 502);
  return json(r);
}

interface SendResult { status: 'sent' | 'empty' | 'no_recipients' | 'failed'; channels: string[]; recipients: string[]; items: number; error?: string; subject?: string }

/** Builds today's list for one company and sends it. A test goes only to `testTo`. */
async function sendOne(admin: SupabaseClient, companyId: string, day: string, test: boolean, testTo: string | null): Promise<SendResult> {
  const [dg, st, rc] = await Promise.all([
    admin.rpc('reminder_digest', { p_company: companyId, p_today: day }),
    admin.from('reminder_settings').select('send_when_empty, webhook_url').eq('company_id', companyId).maybeSingle(),
    test ? Promise.resolve({ data: [testTo], error: null }) : admin.rpc('reminder_recipients', { p_company: companyId }),
  ]);
  const err = dg.error ?? st.error ?? rc.error;
  if (err) return { status: 'failed', channels: [], recipients: [], items: 0, error: err.message };
  const d: Digest = asDigest(dg.data);
  const recipients = ((rc.data ?? []) as string[]).filter(Boolean);
  const webhook = (st.data?.webhook_url as string | null) ?? null;
  if (d.count === 0 && !test && !st.data?.send_when_empty) return { status: 'empty', channels: [], recipients: [], items: 0 };

  const channels: string[] = [];
  const problems: string[] = [];
  const subj = (test ? 'TEST: ' : '') + subject(d);

  if (recipients.length) {
    const p = pickProvider({ RESEND_API_KEY: Deno.env.get('RESEND_API_KEY'), BREVO_API_KEY: Deno.env.get('BREVO_API_KEY') });
    const from = Deno.env.get('REMINDERS_FROM') ?? '';
    if (!p) problems.push('Email is not set up: add RESEND_API_KEY (or BREVO_API_KEY) in Edge Function secrets');
    else if (!parseFrom(from)) problems.push('Email is not set up: add REMINDERS_FROM, e.g. "ARMINO4 Solar <reminders@your-domain.ph>"');
    else {
      const { url, init } = providerRequest(p.provider, p.key, { from, to: recipients, subject: subj, html: emailHtml(d, APP_URL, test), text: emailText(d, APP_URL, test) });
      const res = await fetch(url, init);
      if (res.ok) channels.push('email');
      else problems.push(`${p.provider} refused the email (${res.status}): ${(await res.text()).slice(0, 300)}`);
    }
  }
  if (webhook) {
    try {
      const res = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(webhookBody(d, APP_URL, test)),
        signal: AbortSignal.timeout(15_000),
      });
      if (res.ok) channels.push('webhook');
      else problems.push(`Webhook answered ${res.status}`);
    } catch (e) {
      problems.push(`Webhook failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (!recipients.length && !webhook) return { status: 'no_recipients', channels, recipients, items: d.count };
  return {
    status: channels.length ? 'sent' : 'failed',
    channels,
    recipients,
    items: d.count,
    subject: subj,
    ...(problems.length ? { error: problems.join('; ').slice(0, 1900) } : {}),
  };
}
