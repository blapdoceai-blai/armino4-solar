// Supabase Edge Function: proposal
// The online proposal link. One function, POST { action, ... }:
//
//   Client (no sign-in; the token in the link is the key):
//     view   { token }                                        → the frozen proposal and where it stands
//     accept { token, option, name, email?, agree, signature } → signs (PNG drawn on screen), then the deposit
//     pay    { token }                                        → opens a PayMongo checkout for the deposit
//     save   { token, name?, mobile?, email?, note? }          → doc 08 "Save proposal": the installer gets the contact
//     book   { token, name?, mobile?, email?, date, time?, note? } → doc 08 "Book site visit"
//   Staff (signed in; owner, engineer or sales of the company):
//     create   { quote_id, deposit_pct? }   → makes the link from a sent-ready quote
//     withdraw { proposal_id }
//     check_payment { proposal_id }         → asks PayMongo whether the deposit was paid
//     mark_paid { proposal_id, amount_php, note? } → deposit received outside PayMongo (bank, cash)
//     payment_settings {}                   → { connected, livemode, hint, webhook, webhook_error }
//     save_key { paymongo_secret_key | null } (owner only; also registers the deposit webhook)
//     connect_webhook {}                    → registers the deposit webhook again (owner only)
//
// Deposits go to the installer's own PayMongo account (company_payment_keys), never to ARMINO4.
// Payment is confirmed two ways: (1) since migration 40, a webhook the app registers in the
// installer's PayMongo account calls paymongo-webhook?company=<id> the moment the client pays, even if
// the client closes the browser; (2) reading the checkout session back from PayMongo when the client
// returns, anyone opens the proposal, or staff press "Check payment".
// Deploy with Verify JWT OFF: clients have no login; staff actions check the JWT here.
// Optional secrets: APP_URL (return address, default armino4solar.com, www and armino4-solar.pages.dev), PAYMONGO_METHODS.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { engine, manilaToday, quoteInput, type Terms } from '../create-quote/logic.ts';
import { loadQuoteRows } from '../_shared/quote-rows.ts';
import {
  buildProposalContent,
  consentText,
  depositCheckoutBody,
  depositPhp,
  optionDeposit,
  depositWebhookUrl,
  findWebhook,
  KEY,
  newToken,
  parseAccept,
  paymentMethods,
  MAX_REQUESTS_PER_DAY,
  parseClientRequest,
  paymongoError,
  requestWebhookBody,
  priceBreakdownFor,
  publicView,
  readPaidSession,
  readWebhook,
  returnBase,
  serviceTermsFrom,
  sha256Hex,
  stableStringify,
  TOKEN,
  type ProposalRow,
  webhookCreateBody,
} from './logic.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROPOSAL_COLS =
  'id, company_id, quote_id, client_id, token, content, status, deposit_pct, expires_on, accepted_option, accepted_total_php, deposit_php, signer_name, signer_email, signed_at, checkout_id, paid_at, paid_amount_php, paid_method, first_viewed_at, view_count';
const PAYMONGO = 'https://api.paymongo.com/v2/checkout_sessions';
// Reading a session back is a v1 path only (GET /v1/checkout_sessions/{id}); it also returns v2-created sessions.
const PAYMONGO_GET = 'https://api.paymongo.com/v1/checkout_sessions';
const WEBHOOKS = 'https://api.paymongo.com/v1/webhooks';

type Full = ProposalRow & { company_id: string; quote_id: string; client_id: string; signer_email: string | null; first_viewed_at: string | null; view_count: number };

const clientMeta = (req: Request) => ({
  ip: (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim().slice(0, 64) || null,
  user_agent: (req.headers.get('user-agent') ?? '').slice(0, 300) || null,
});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const url = Deno.env.get('SUPABASE_URL')!;
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const action = String(body.action ?? '');
  try {
    if (action === 'view' || action === 'accept' || action === 'pay' || action === 'save' || action === 'book') return await publicAction(req, admin, action, body);
    return await staffAction(req, url, admin, action, body);
  } catch (e) {
    console.error('proposal', action, e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});

// ---------------------------------------------------------------- client side (token)

async function publicAction(req: Request, admin: SupabaseClient, action: string, body: Record<string, unknown>) {
  const token = String(body.token ?? '');
  if (!TOKEN.test(token)) return json({ error: 'This link is not valid' }, 404);
  const { data, error } = await admin.from('proposals').select(PROPOSAL_COLS).eq('token', token).maybeSingle();
  if (error) return json({ error: error.message }, 500);
  if (!data) return json({ error: 'This link is not valid' }, 404);
  let p = data as unknown as Full;
  const today = manilaToday();
  const meta = clientMeta(req);
  const key = await companyKey(admin, p.company_id);
  const { data: co } = await admin.from('companies').select('payment_instructions, logo_path').eq('id', p.company_id).single();
  const logo = (co?.logo_path as string | null) ?? null;
  const pay = { online: !!key, instructions: (co?.payment_instructions as string | null) ?? null };

  if (action === 'view') {
    await admin
      .from('proposals')
      .update({ first_viewed_at: p.first_viewed_at ?? new Date().toISOString(), last_viewed_at: new Date().toISOString(), view_count: p.view_count + 1 })
      .eq('id', p.id);
    if (!p.first_viewed_at) await event(admin, p, 'viewed', meta);
    // Doc 08 §6: every opening, with the device (no more than 50 kept per proposal).
    else if (p.view_count < 50) await event(admin, p, 'opened', meta);
    // Back from PayMongo, or a later visit: confirm the deposit with PayMongo itself.
    if (p.status === 'accepted' && p.checkout_id && key) p = (await confirmPaid(admin, p, key, meta, null)) ?? p;
    return json(publicView(p, today, pay, logo, p.status === 'withdrawn' ? await replacedByPath(admin, p.id) : null));
  }

  if (p.status === 'withdrawn') {
    const next = await replacedByPath(admin, p.id);
    return json({ error: next ? 'This proposal was replaced by a newer one. Open the new link.' : 'The installer has withdrawn this proposal. Please contact them.', replacedBy: next }, 409);
  }

  if (action === 'save' || action === 'book') {
    const r = parseClientRequest(body, today);
    if (typeof r === 'string') return json({ error: r }, 400);
    const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await admin.from('proposal_requests').select('id', { count: 'exact', head: true }).eq('proposal_id', p.id).gte('created_at', since);
    if ((count ?? 0) >= MAX_REQUESTS_PER_DAY) return json({ error: 'We already have your request. The installer will contact you.' }, 429);
    const ins = await admin.from('proposal_requests').insert({
      proposal_id: p.id,
      company_id: p.company_id,
      kind: r.kind,
      name: r.name,
      mobile: r.mobile,
      email: r.email,
      preferred_date: r.preferredDate,
      preferred_time: r.preferredTime,
      note: r.note,
    });
    if (ins.error) return json({ error: ins.error.message }, 400);
    await event(admin, p, r.kind === 'visit' ? 'book_visit' : 'saved', meta, { preferred_date: r.preferredDate });
    // Tell the installer now, through their reminders webhook (n8n → Messenger / Telegram / email), when set.
    const { data: rs } = await admin.from('reminder_settings').select('webhook_url, enabled').eq('company_id', p.company_id).maybeSingle();
    const hook = (rs?.webhook_url as string | null) ?? null;
    if (hook) {
      const payload = requestWebhookBody(
        { company: p.content.company.name, quoteNo: p.content.quoteNo, client: p.content.client.name, path: `/p/${p.token}`, base: returnBase(req.headers.get('origin'), Deno.env.get('APP_URL')) },
        r,
      );
      try {
        const res = await fetch(hook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(8000) });
        if (!res.ok) console.warn('request webhook', res.status);
      } catch (e) {
        console.warn('request webhook failed', e instanceof Error ? e.message : e);
      }
    }
    return json({ ok: true, kind: r.kind });
  }

  if (action === 'accept') {
    if (p.status !== 'open') return json({ error: 'This proposal was already accepted' }, 409);
    if (today > p.expires_on) return json({ error: `This proposal expired on ${p.expires_on}. Please ask the installer for a new one.` }, 409);
    const a = parseAccept(body);
    if (typeof a === 'string') return json({ error: a }, 400);
    const opt = p.content.options.find((o) => o.label === a.option);
    if (!opt) return json({ error: 'That option is not in this proposal' }, 400);
    if (!opt.available) return json({ error: `${opt.label} still needs the engineer's review and cannot be accepted yet` }, 409);
    const dep = optionDeposit(opt, Number(p.deposit_pct)).depositPhp;
    const consent = consentText({ company: p.content.company.name, option: opt.label, totalPhp: opt.totalPhp, quoteNo: p.content.quoteNo, depositPhp: dep });
    if (body.consent_text !== undefined && body.consent_text !== consent) return json({ error: 'The terms changed. Reload the page and sign again.' }, 409);

    const path = `${p.company_id}/${p.id}.png`;
    const up = await admin.storage.from('proposal-signatures').upload(path, a.signature, { contentType: 'image/png', upsert: true });
    if (up.error) return json({ error: `Could not store the signature: ${up.error.message}` }, 500);
    const signedAt = new Date().toISOString();
    const { data: done, error: updErr } = await admin
      .from('proposals')
      .update({
        status: 'accepted',
        accepted_option: opt.label,
        accepted_design_id: opt.designId,
        accepted_total_php: opt.totalPhp,
        deposit_php: dep,
        signer_name: a.name,
        signer_email: a.email,
        signature_path: path,
        consent_text: consent,
        signed_at: signedAt,
        signed_ip: meta.ip,
        signed_user_agent: meta.user_agent,
      })
      .eq('id', p.id)
      .eq('status', 'open') // only once, even if the client taps twice
      .select(PROPOSAL_COLS);
    if (updErr) return json({ error: updErr.message }, 500);
    if (!done?.length) return json({ error: 'This proposal was already accepted' }, 409);
    p = done[0] as unknown as Full;
    const { data: hashRow } = await admin.from('proposals').select('content_sha256').eq('id', p.id).single();
    await event(admin, p, 'accepted', meta, { option: opt.label, total_php: opt.totalPhp, deposit_php: dep, content_sha256: hashRow?.content_sha256 });

    // The quote for the accepted option is now approved; another option needs its own final quote.
    const { data: q } = await admin.from('quotes').select('id, design_id, status').eq('id', p.quote_id).single();
    if (q && q.design_id === opt.designId && q.status !== 'approved') {
      const r = await admin.from('quotes').update({ status: 'approved', approved_at: signedAt }).eq('id', q.id);
      if (r.error) console.warn('quote approve failed', r.error.message);
    }
    const out = publicView(p, today, pay, logo);
    if (dep > 0 && key) {
      const c = await openCheckout(req, admin, p, key, meta);
      if (typeof c !== 'string') return json({ ...out, checkout_url: c.url });
      return json({ ...out, checkout_error: c });
    }
    return json(out);
  }

  // pay
  if (p.status === 'paid') return json({ error: 'The deposit is already paid' }, 409);
  if (p.status !== 'accepted') return json({ error: 'Accept and sign an option first' }, 409);
  if (!key) return json({ error: 'Online payment is not set up for this installer. Please use the payment details shown.' }, 409);
  if (p.checkout_id) {
    const paid = await confirmPaid(admin, p, key, meta, null);
    if (paid) return json({ ...publicView(paid, today, pay, logo) });
  }
  const c = await openCheckout(req, admin, p, key, meta);
  if (typeof c === 'string') return json({ error: c }, 502);
  return json({ checkout_url: c.url });
}

async function companyKey(admin: SupabaseClient, companyId: string): Promise<string | null> {
  const { data } = await admin.from('company_payment_keys').select('paymongo_secret').eq('company_id', companyId).maybeSingle();
  return (data?.paymongo_secret as string | undefined) ?? null;
}

const authHeader = (key: string) => ({ Authorization: `Basic ${btoa(`${key}:`)}`, 'Content-Type': 'application/json', Accept: 'application/json' });

async function openCheckout(req: Request, admin: SupabaseClient, p: Full, key: string, meta: ReturnType<typeof clientMeta>): Promise<{ url: string } | string> {
  const dep = Number(p.deposit_php ?? 0);
  if (dep < 100) return 'The deposit is too small for online payment (PayMongo minimum ₱100). Please use the payment details shown.';
  const body = depositCheckoutBody({
    proposalId: p.id,
    token: p.token,
    company: p.content.company.name,
    option: String(p.accepted_option),
    quoteNo: p.content.quoteNo,
    depositPhp: dep,
    // 0 = the deposit is payment 1 of the quote's schedule, not a percentage of the total.
    depositPct: (() => {
      const o = p.content.options.find((x) => x.label === p.accepted_option);
      return o && optionDeposit(o, Number(p.deposit_pct)).fromSchedule ? 0 : Number(p.deposit_pct);
    })(),
    email: p.signer_email,
    name: String(p.signer_name),
    methods: paymentMethods(Deno.env.get('PAYMONGO_METHODS')),
    base: returnBase(req.headers.get('Origin'), Deno.env.get('APP_URL')),
  });
  const res = await fetch(PAYMONGO, { method: 'POST', headers: authHeader(key), body: JSON.stringify(body) });
  const out = await res.json().catch(() => null);
  const id = out?.data?.id as string | undefined;
  const checkoutUrl = out?.data?.attributes?.checkout_url as string | undefined;
  if (!res.ok || !id || !checkoutUrl) {
    console.error('PayMongo checkout failed', res.status, JSON.stringify(out));
    const detail = out?.errors?.map((e: { detail?: string }) => e.detail).filter(Boolean).join('; ');
    return `The payment page could not open${detail ? `: ${detail}` : ''}. Please use the payment details shown or try again.`;
  }
  await admin.from('proposals').update({ checkout_id: id }).eq('id', p.id).eq('status', 'accepted');
  await event(admin, p, 'checkout', meta, { checkout_id: id, amount_php: dep });
  return { url: checkoutUrl };
}

/** Reads the checkout back from PayMongo; marks the proposal paid when PayMongo says so. */
async function confirmPaid(admin: SupabaseClient, p: Full, key: string, meta: ReturnType<typeof clientMeta>, actor: string | null): Promise<Full | null> {
  if (!p.checkout_id || !/^cs_[A-Za-z0-9]+$/.test(p.checkout_id)) return null;
  const res = await fetch(`${PAYMONGO_GET}/${p.checkout_id}`, { headers: authHeader(key) });
  if (!res.ok) {
    console.warn('PayMongo retrieve failed', res.status);
    return null;
  }
  const paid = readPaidSession(await res.json());
  if (!paid) return null;
  const { data } = await admin
    .from('proposals')
    .update({ status: 'paid', paid_at: paid.paidAt, paid_amount_php: paid.amountPhp, paid_method: paid.method })
    .eq('id', p.id)
    .eq('status', 'accepted')
    .select(PROPOSAL_COLS);
  if (!data?.length) return null;
  await event(admin, p, 'paid', { ...meta, actor }, { amount_php: paid.amountPhp, method: paid.method, checkout_id: p.checkout_id });
  return data[0] as unknown as Full;
}

async function event(
  admin: SupabaseClient,
  p: { id: string; company_id: string },
  kind: string,
  meta: { ip?: string | null; user_agent?: string | null; actor?: string | null },
  detail: Record<string, unknown> = {},
) {
  const r = await admin.from('proposal_events').insert({ proposal_id: p.id, company_id: p.company_id, kind, ip: meta.ip ?? null, user_agent: meta.user_agent ?? null, actor: meta.actor ?? null, detail });
  if (r.error) console.warn('event insert failed', kind, r.error.message);
}

// ---------------------------------------------------------------- staff side (JWT)

async function staffAction(req: Request, url: string, admin: SupabaseClient, action: string, body: Record<string, unknown>) {
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const { data: userData, error: userErr } = await db.auth.getUser();
  if (userErr || !userData.user) return json({ error: 'Sign in first' }, 401);
  const userId = userData.user.id;
  const { data: profile } = await db.from('profiles').select('company_id, role').eq('user_id', userId).maybeSingle();
  if (!profile) return json({ error: 'No company profile for this user' }, 403);
  if (!['owner', 'engineer', 'sales'].includes(profile.role)) return json({ error: 'Your role cannot send proposals' }, 403);
  const companyId = profile.company_id as string;
  const meta = { ...clientMeta(req), actor: userId };

  if (action === 'payment_settings') return json(await settings(admin, companyId));

  if (action === 'save_key') {
    if (profile.role !== 'owner') return json({ error: 'Only the owner can connect PayMongo' }, 403);
    const k = body.paymongo_secret_key;
    if (k === null) {
      await disableWebhook(admin, companyId);
      const r = await admin.from('company_payment_keys').delete().eq('company_id', companyId);
      return r.error ? json({ error: r.error.message }, 500) : json({ connected: false, livemode: false, hint: null, webhook: false, webhook_error: null });
    }
    const key = typeof k === 'string' ? k.trim() : '';
    if (!KEY.test(key)) return json({ error: 'Paste the secret key from PayMongo → Developers → API keys. It starts with sk_test_ or sk_live_.' }, 400);
    // Ask PayMongo whether the key works before saving it (listing checkouts needs a valid secret key).
    const check = await fetch(`https://api.paymongo.com/v1/payments?limit=1`, { headers: authHeader(key) });
    if (check.status === 401) return json({ error: 'PayMongo did not accept that key. Copy the secret key again.' }, 400);
    // A different key may be a different PayMongo account: turn the old account's webhook off first.
    const { data: old } = await admin.from('company_payment_keys').select('paymongo_secret').eq('company_id', companyId).maybeSingle();
    if (old && old.paymongo_secret !== key) await disableWebhook(admin, companyId);
    const row = {
      company_id: companyId,
      paymongo_secret: key,
      key_hint: key.slice(-4),
      livemode: key.startsWith('sk_live_'),
      updated_by: userId,
      updated_at: new Date().toISOString(),
    };
    const r = await admin.from('company_payment_keys').upsert(row);
    if (r.error) return json({ error: r.error.message }, 500);
    await ensureWebhook(admin, url, companyId, key);
    return json(await settings(admin, companyId));
  }

  if (action === 'connect_webhook') {
    if (profile.role !== 'owner') return json({ error: 'Only the owner can connect PayMongo' }, 403);
    const key = await companyKey(admin, companyId);
    if (!key) return json({ error: 'Connect PayMongo first' }, 409);
    await ensureWebhook(admin, url, companyId, key);
    return json(await settings(admin, companyId));
  }

  if (action === 'create') {
    const quoteId = String(body.quote_id ?? '');
    if (!UUID.test(quoteId)) return json({ error: 'quote_id is required' }, 400);
    // Read with the caller's JWT: RLS keeps it inside their company.
    const { data: q, error: qErr } = await db
      .from('quotes')
      .select('id, company_id, design_id, quote_no, total_php, issued_on, valid_until, status, price_snapshot')
      .eq('id', quoteId)
      .maybeSingle();
    if (qErr) return json({ error: qErr.message }, 500);
    if (!q) return json({ error: 'Quote not found' }, 404);
    if (q.status === 'rejected' || q.status === 'expired') return json({ error: `Quote ${q.quote_no} is ${q.status}. Make a new quote.` }, 409);
    if (!q.valid_until || manilaToday() > q.valid_until) return json({ error: `Quote ${q.quote_no} expired on ${q.valid_until}. Make a new quote.` }, 409);
    const terms = (q.price_snapshot as { terms?: Terms } | null)?.terms;
    if (!terms || !q.quote_no || q.total_php == null) return json({ error: 'This quote has no saved terms. Make a new quote.' }, 409);

    const loaded = await loadQuoteRows(db, q.design_id, companyId);
    if (typeof loaded === 'string') return json({ error: loaded }, 500);
    const input = quoteInput(q.design_id, loaded.rows, terms, q.quote_no);
    if (typeof input === 'string') return json({ error: input }, 422);
    // Doc 08 settings: the company's defaults (migration 47), then what the installer set for this link.
    const { data: co } = await db.from('companies').select('*').eq('id', companyId).single();
    const base = engine.parseProposalSettings(co?.proposal_defaults ?? null);
    if (typeof base === 'string') return json({ error: `Company proposal defaults: ${base}` }, 400);
    const parsed = engine.parseProposalSettings(body.settings ?? null, base);
    if (typeof parsed === 'string') return json({ error: parsed }, 400);
    // Net metering follows the quote (the design's export mode), so the savings story matches the price.
    const quoteNm = (input as { assumptions?: { exportMode?: string } }).assumptions?.exportMode === 'net-metering';
    const settings = { ...parsed, netMetering: quoteNm };
    const content = buildProposalContent(
      input,
      { quoteNo: q.quote_no, issuedOn: q.issued_on, validUntil: q.valid_until, totalPhp: Number(q.total_php) },
      // deno-lint-ignore no-explicit-any
      (i) => engine.buildQuoteDocument(i) as any,
      // deno-lint-ignore no-explicit-any
      (a) => engine.proposalStory(a as any) as any,
      {
        settings,
        service: serviceTermsFrom(co?.service_terms),
        cards: (f) => engine.equipmentCards(f),
        // 6 Dec 2026: total only unless the company (Proposal page settings) or this link asks for the breakdown.
        priceBreakdown: priceBreakdownFor(body.settings, co?.proposal_defaults),
      },
    );
    if (typeof content === 'string') return json({ error: content }, 409);

    const dp = body.deposit_pct == null ? Number(co?.deposit_pct ?? 0.3) : Number(body.deposit_pct);
    if (!Number.isFinite(dp) || dp < 0 || dp > 1) return json({ error: 'deposit_pct must be from 0 to 1 (0.3 = 30%)' }, 400);

    const token = newToken();
    const ins = await admin
      .from('proposals')
      .insert({
        company_id: companyId,
        quote_id: q.id,
        client_id: loaded.clientId,
        token,
        content,
        content_sha256: await sha256Hex(stableStringify(content)),
        deposit_pct: dp,
        expires_on: q.valid_until,
        created_by: userId,
      })
      .select('id')
      .single();
    if (ins.error) return json({ error: ins.error.message }, 400);
    await event(admin, { id: ins.data.id, company_id: companyId }, 'created', meta, { quote_id: q.id, quote_no: q.quote_no, deposit_pct: dp });
    if (q.status === 'draft') {
      const r = await admin.from('quotes').update({ status: 'sent' }).eq('id', q.id);
      if (r.error) console.warn('mark sent failed', r.error.message);
    }
    // A revised proposal replaces the client's older open links (signed ones stay on record).
    const older = await admin
      .from('proposals')
      .select('id, company_id')
      .eq('company_id', companyId)
      .eq('client_id', loaded.clientId)
      .eq('status', 'open')
      .neq('id', ins.data.id);
    const replaced: string[] = [];
    for (const o of older.data ?? []) {
      let r = await admin.from('proposals').update({ status: 'withdrawn', superseded_by: ins.data.id }).eq('id', o.id).eq('status', 'open');
      // Before migration 49 there is no superseded_by column: still withdraw the old link.
      if (r.error) r = await admin.from('proposals').update({ status: 'withdrawn' }).eq('id', o.id).eq('status', 'open');
      if (r.error) {
        console.warn('withdraw older proposal failed', o.id, r.error.message);
        continue;
      }
      replaced.push(o.id);
      await event(admin, o, 'withdrawn', meta, { superseded_by: ins.data.id, quote_no: q.quote_no });
    }
    return json({ proposal_id: ins.data.id, token, path: `/p/${token}`, replaced: replaced.length });
  }

  // The rest act on one proposal of the caller's company.
  const id = String(body.proposal_id ?? '');
  if (!UUID.test(id)) return json({ error: 'proposal_id is required' }, 400);
  const { data: row } = await db.from('proposals').select(PROPOSAL_COLS).eq('id', id).maybeSingle();
  if (!row) return json({ error: 'Proposal not found' }, 404);
  const p = row as unknown as Full;

  if (action === 'withdraw') {
    if (p.status !== 'open') return json({ error: 'Only an open proposal can be withdrawn. A signed one stays on record.' }, 409);
    const r = await admin.from('proposals').update({ status: 'withdrawn' }).eq('id', p.id).eq('status', 'open');
    if (r.error) return json({ error: r.error.message }, 500);
    await event(admin, p, 'withdrawn', meta);
    return json({ ok: true });
  }

  if (action === 'check_payment') {
    if (p.status === 'paid') return json({ status: 'paid' });
    const key = await companyKey(admin, companyId);
    if (!key || !p.checkout_id) return json({ status: p.status, note: 'No online payment started yet' });
    const paid = await confirmPaid(admin, p, key, meta, userId);
    return json({ status: paid ? 'paid' : p.status });
  }

  if (action === 'mark_paid') {
    if (p.status !== 'accepted') return json({ error: 'Only a signed proposal that is not yet paid can be marked paid' }, 409);
    const amount = Number(body.amount_php);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return json({ error: 'Type the amount received' }, 400);
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : null;
    const r = await admin
      .from('proposals')
      .update({ status: 'paid', paid_at: new Date().toISOString(), paid_amount_php: amount, paid_method: 'manual', paid_note: note })
      .eq('id', p.id)
      .eq('status', 'accepted');
    if (r.error) return json({ error: r.error.message }, 500);
    await event(admin, p, 'marked_paid', meta, { amount_php: amount, note });
    return json({ ok: true });
  }

  return json({ error: `Unknown action ${action}` }, 400);
}

// ---------------------------------------------------------------- deposit webhook (migration 40)

async function settings(admin: SupabaseClient, companyId: string) {
  const { data, error } = await admin.from('company_payment_keys').select('key_hint, livemode, updated_at, webhook_secret, webhook_error').eq('company_id', companyId).maybeSingle();
  if (error && /webhook_/.test(error.message)) {
    // Before migration 40: the key works, but there is no automatic confirmation yet.
    const { data: d } = await admin.from('company_payment_keys').select('key_hint, livemode, updated_at').eq('company_id', companyId).maybeSingle();
    return { connected: !!d, livemode: d?.livemode ?? false, hint: d?.key_hint ?? null, updated_at: d?.updated_at ?? null, webhook: false, webhook_error: d ? 'Run migration 40 to turn on automatic payment confirmation.' : null };
  }
  return {
    connected: !!data,
    livemode: data?.livemode ?? false,
    hint: data?.key_hint ?? null,
    updated_at: data?.updated_at ?? null,
    webhook: !!data?.webhook_secret,
    webhook_error: (data?.webhook_error as string | null) ?? null,
  };
}

/**
 * Makes sure the installer's PayMongo account has one enabled webhook for paid checkouts that points at
 * paymongo-webhook?company=<id>, and keeps its signing secret. Reuses one already there (reconnect).
 * Never throws: a failure is stored as webhook_error and shown to the owner; deposits still confirm
 * when the client comes back or staff press "Check payment".
 */
async function ensureWebhook(admin: SupabaseClient, supabaseUrl: string, companyId: string, key: string): Promise<void> {
  const hookUrl = depositWebhookUrl(supabaseUrl, companyId);
  const save = (patch: Record<string, unknown>) =>
    admin.from('company_payment_keys').update({ ...patch, webhook_checked_at: new Date().toISOString() }).eq('company_id', companyId);
  try {
    const listRes = await fetch(WEBHOOKS, { headers: authHeader(key) });
    const list = await listRes.json().catch(() => null);
    if (!listRes.ok) throw new Error(paymongoError(list, listRes.status));
    let hook = findWebhook(list, hookUrl);
    if (hook && !hook.events.includes('checkout_session.payment.paid')) {
      const res = await fetch(`${WEBHOOKS}/${hook.id}`, { method: 'PUT', headers: authHeader(key), body: JSON.stringify(webhookCreateBody(hookUrl)) });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(paymongoError(out, res.status));
      hook = readWebhook(out) ?? hook;
    }
    if (hook && hook.status !== 'enabled') {
      const res = await fetch(`${WEBHOOKS}/${hook.id}/enable`, { method: 'POST', headers: authHeader(key) });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(paymongoError(out, res.status));
      hook = readWebhook(out) ?? hook;
    }
    if (!hook) {
      const res = await fetch(WEBHOOKS, { method: 'POST', headers: authHeader(key), body: JSON.stringify(webhookCreateBody(hookUrl)) });
      const out = await res.json().catch(() => null);
      if (!res.ok) throw new Error(paymongoError(out, res.status));
      hook = readWebhook(out);
    }
    if (!hook?.secret) throw new Error('PayMongo did not return the webhook signing secret');
    const r = await save({ webhook_id: hook.id, webhook_secret: hook.secret, webhook_error: null });
    if (r.error) throw new Error(r.error.message);
  } catch (e) {
    const msg = `Automatic payment confirmation is off: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    console.warn('deposit webhook', companyId, msg);
    await save({ webhook_id: null, webhook_secret: null, webhook_error: msg });
  }
}

/** Turns off the webhook in the installer's PayMongo account (disconnect or a different key). Best effort. */
async function disableWebhook(admin: SupabaseClient, companyId: string): Promise<void> {
  const { data } = await admin.from('company_payment_keys').select('paymongo_secret, webhook_id').eq('company_id', companyId).maybeSingle();
  const id = data?.webhook_id as string | null | undefined;
  if (!data || !id || !/^hook_[A-Za-z0-9]+$/.test(id)) return;
  const res = await fetch(`${WEBHOOKS}/${id}/disable`, { method: 'POST', headers: authHeader(String(data.paymongo_secret)) }).catch(() => null);
  if (!res?.ok) console.warn('disable deposit webhook failed', companyId, res?.status);
}

/** The newest link that replaced this proposal (follows a chain of revisions), or null. */
async function replacedByPath(admin: SupabaseClient, id: string): Promise<string | null> {
  let cur = id;
  let token: string | null = null;
  for (let i = 0; i < 10; i++) {
    const { data, error } = await admin.from('proposals').select('superseded_by').eq('id', cur).maybeSingle();
    if (error || !data?.superseded_by) break;
    const next = await admin.from('proposals').select('id, token').eq('id', data.superseded_by).maybeSingle();
    if (!next.data) break;
    cur = next.data.id as string;
    token = next.data.token as string;
  }
  return token ? `/p/${token}` : null;
}
