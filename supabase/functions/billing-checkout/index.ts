// Supabase Edge Function: billing-checkout
// POST { product_code } from a signed-in company owner. Records a pending payment and opens a
// PayMongo Checkout Session (GCash, Maya, QR Ph, card …). Returns { checkout_url }; the app sends the
// buyer there. Nothing is granted here: the plan or quotes are added only when PayMongo's signed
// webhook reaches paymongo-webhook.
// Secrets: PAYMONGO_SECRET_KEY (sk_test_… or sk_live_…). Optional: PAYMONGO_METHODS, APP_URL.

import { createClient } from '@supabase/supabase-js';
import { checkoutBody, parseRequest, paymentMethods, returnBase, seatsProblem } from './logic.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Use POST' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth) return json({ error: 'Sign in first' }, 401);
  const secret = Deno.env.get('PAYMONGO_SECRET_KEY');
  if (!secret) return json({ error: 'Online payment is not set up yet. Please contact ARMINO4 to pay.' }, 503);

  const url = Deno.env.get('SUPABASE_URL')!;
  const db = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } });
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: userData, error: userErr } = await db.auth.getUser();
  if (userErr || !userData.user) return json({ error: 'Sign in first' }, 401);

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return json({ error: 'Body must be JSON' }, 400);
  }
  const r = parseRequest(raw);
  if (typeof r === 'string') return json({ error: r }, 400);

  const { data: profile } = await db.from('profiles').select('company_id, role').eq('user_id', userData.user.id).maybeSingle();
  if (!profile) return json({ error: 'No company profile for this user' }, 403);
  if (profile.role !== 'owner') return json({ error: 'Only the company owner can pay for a plan or quotes' }, 403);

  const [{ data: product }, { data: company }] = await Promise.all([
    admin.from('billing_products').select('code, name, kind, plan, price_php, note, active').eq('code', r.productCode).maybeSingle(),
    admin.from('companies').select('name').eq('id', profile.company_id).single(),
  ]);
  if (!product || !product.active) return json({ error: 'That plan or pack is not on sale' }, 404);

  // A plan for fewer users than the team already has (e.g. Solo for a team of 3) is refused before payment.
  if (product.kind === 'plan') {
    const [{ data: limit }, { count }] = await Promise.all([
      admin.rpc('plan_max_users', { p_plan: product.plan, p_extra: 0 }),
      admin.from('profiles').select('user_id', { count: 'exact', head: true }).eq('company_id', profile.company_id).neq('role', 'client'),
    ]);
    const msg = seatsProblem(product.name, typeof limit === 'number' ? limit : null, count ?? 0);
    if (msg) return json({ error: msg }, 409);
  }

  const pay = await admin
    .from('billing_payments')
    .insert({ company_id: profile.company_id, product_code: product.code, amount_php: product.price_php, created_by: userData.user.id })
    .select('id')
    .single();
  if (pay.error) return json({ error: pay.error.message }, 500);

  const body = checkoutBody({
    product,
    paymentId: pay.data.id,
    companyId: profile.company_id,
    companyName: company?.name ?? 'Company',
    email: userData.user.email,
    methods: paymentMethods(Deno.env.get('PAYMONGO_METHODS')),
    base: returnBase(req.headers.get('Origin'), Deno.env.get('APP_URL')),
  });
  const res = await fetch('https://api.paymongo.com/v2/checkout_sessions', {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${secret}:`)}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => null);
  const checkoutId = out?.data?.id as string | undefined;
  const checkoutUrl = out?.data?.attributes?.checkout_url as string | undefined;
  if (!res.ok || !checkoutId || !checkoutUrl) {
    await admin.from('billing_payments').update({ status: 'failed' }).eq('id', pay.data.id);
    const detail = out?.errors?.map((e: { detail?: string }) => e.detail).filter(Boolean).join('; ');
    console.error('PayMongo checkout failed', res.status, JSON.stringify(out));
    return json({ error: `PayMongo could not open the payment page${detail ? `: ${detail}` : ''}` }, 502);
  }

  const upd = await admin.from('billing_payments').update({ checkout_id: checkoutId }).eq('id', pay.data.id);
  if (upd.error) return json({ error: upd.error.message }, 500);
  return json({ checkout_url: checkoutUrl, payment_id: pay.data.id });
});
