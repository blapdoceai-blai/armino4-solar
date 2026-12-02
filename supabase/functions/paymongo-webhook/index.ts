// Supabase Edge Function: paymongo-webhook
// PayMongo calls this when a checkout is paid (event checkout_session.payment.paid). The signature
// is checked against PAYMONGO_WEBHOOK_SECRET (shown by PayMongo when the webhook is created), then
// apply_payment() adds the plan months or quote credits once. Deploy with JWT verification OFF:
// PayMongo cannot send a Supabase login, the signature is the check.
// Secrets: PAYMONGO_WEBHOOK_SECRET (whsk_…; the test and live webhook secrets comma-separated). Set PAYMONGO_LIVE=true at launch so test-mode
// payments are ignored and only real money adds plans or quotes.

import { createClient } from '@supabase/supabase-js';
import { readEvent, verifySignature } from './logic.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const secret = Deno.env.get('PAYMONGO_WEBHOOK_SECRET');
  if (!secret) return json({ error: 'Webhook secret not set' }, 503);

  const raw = await req.text(); // the signature covers the body exactly as sent
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const ev = readEvent(body);
  if (!(await verifySignature(req.headers.get('Paymongo-Signature'), raw, secret, ev.livemode))) {
    return json({ error: 'Bad signature' }, 401);
  }
  const liveOnly = Deno.env.get('PAYMONGO_LIVE') === 'true';
  if (liveOnly && !ev.livemode) return json({ ok: true, ignored: 'test event' });
  if (!ev.paid) return json({ ok: true, ignored: ev.type || 'unknown event' }); // 200 so PayMongo does not retry

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const p = ev.paid;
  const { data, error } = await admin.rpc('apply_payment', {
    p_checkout: p.checkoutId,
    p_event: p.eventId,
    p_amount_php: p.amountPhp,
    p_method: p.method,
    p_livemode: p.livemode,
  });
  if (error) {
    console.error('apply_payment failed', error.message);
    return json({ error: error.message }, 500); // PayMongo retries
  }
  if (!data?.applied) console.warn('payment not applied', p.checkoutId, JSON.stringify(data));
  return json({ ok: true, result: data });
});
