// Supabase Edge Function: paymongo-webhook
// PayMongo calls this when a checkout is paid (event checkout_session.payment.paid). The signature
// is checked against PAYMONGO_WEBHOOK_SECRET (shown by PayMongo when the webhook is created), then
// apply_payment() adds the plan months or quote credits once. Deploy with JWT verification OFF:
// PayMongo cannot send a Supabase login, the signature is the check.
// Secrets: PAYMONGO_WEBHOOK_SECRET (whsk_…; the test and live webhook secrets comma-separated). Set PAYMONGO_LIVE=true at launch so test-mode
// payments are ignored and only real money adds plans or quotes.
//
// Deposits on the proposal link (migration 40) arrive here too, at ?company=<company_id>, from the
// webhook the proposal function registered in that INSTALLER's own PayMongo account. Those are checked
// with the installer's webhook secret (company_payment_keys.webhook_secret), not PAYMONGO_WEBHOOK_SECRET,
// and apply_deposit_payment() marks the proposal paid once.

import { createClient } from '@supabase/supabase-js';
import { depositCompany, depositProposal, readEvent, verifySignature } from './logic.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const company = depositCompany(req.url);
  if (company === 'bad') return json({ error: 'Bad company' }, 400);
  if (company) return await deposit(req, company);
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

// ---------------------------------------------------------------- installer deposits (proposal link)

async function deposit(req: Request, companyId: string) {
  const raw = await req.text();
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: k, error: kErr } = await admin.from('company_payment_keys').select('webhook_secret').eq('company_id', companyId).maybeSingle();
  if (kErr) return json({ error: kErr.message }, 500); // PayMongo retries
  const secret = (k?.webhook_secret as string | null | undefined) ?? null;
  // No key or no webhook any more (disconnected): answer 200 so PayMongo stops retrying, do nothing.
  if (!secret) return json({ ok: true, ignored: 'no webhook for this company' });
  const ev = readEvent(body);
  if (!(await verifySignature(req.headers.get('Paymongo-Signature'), raw, secret, ev.livemode))) return json({ error: 'Bad signature' }, 401);
  if (!ev.paid) return json({ ok: true, ignored: ev.type || 'unknown event' });
  const p = ev.paid;
  const proposalId = depositProposal(p);
  if (!proposalId && p.metadata.kind) return json({ ok: true, ignored: `not a deposit (${p.metadata.kind})` }); // the installer's other checkouts
  const { data, error } = await admin.rpc('apply_deposit_payment', {
    p_company: companyId,
    p_proposal: proposalId,
    p_checkout: p.checkoutId,
    p_event: p.eventId,
    p_amount_php: p.amountPhp,
    p_method: p.method,
    p_livemode: p.livemode,
    p_paid_at: p.paidAt,
  });
  if (error) {
    console.error('apply_deposit_payment failed', error.message);
    return json({ error: error.message }, 500);
  }
  if (!data?.applied) console.warn('deposit not applied', companyId, p.checkoutId, JSON.stringify(data));
  return json({ ok: true, result: data });
}
