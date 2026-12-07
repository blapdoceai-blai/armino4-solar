// Pure logic for billing-checkout: validate the request and build the PayMongo Checkout Session body.
// No I/O here (tested in logic_test.ts).

export interface Product {
  code: string;
  name: string;
  kind: 'quotes' | 'plan';
  plan?: string | null;
  price_php: number | string;
  note: string | null;
  active: boolean;
}

/** PayMongo amounts are whole centavos (₱1 = 100). */
export const centavos = (php: number | string) => Math.round(Number(php) * 100);

/**
 * Payment methods offered on the PayMongo page. QR Ph is the cheapest (any GCash, Maya or bank app
 * can scan it); GCash, Maya and card are listed by name too. Override with PAYMONGO_METHODS,
 * e.g. "qrph,gcash,paymaya,card,dob". Only methods enabled on the PayMongo account work.
 */
export const DEFAULT_METHODS = ['qrph', 'gcash', 'paymaya', 'card'];
export function paymentMethods(env: string | undefined): string[] {
  const list = (env ?? '').split(',').map((s) => s.trim()).filter((s) => /^[a-z_]+$/.test(s));
  return list.length ? [...new Set(list)] : DEFAULT_METHODS;
}

export function parseRequest(raw: unknown): { productCode: string } | { check: true } | string {
  if (typeof raw !== 'object' || raw === null) return 'Body must be a JSON object';
  if ((raw as Record<string, unknown>).check === true) return { check: true };
  const code = (raw as Record<string, unknown>).product_code;
  if (typeof code !== 'string' || !/^[a-z0-9_]{1,40}$/.test(code)) return 'product_code is required';
  return { productCode: code };
}

/**
 * Where PayMongo sends the buyer back. Only the app's own address (APP_URL, comma-separated if
 * several, e.g. the live site and a branch preview) or localhost is allowed, so a checkout can never
 * redirect somewhere else.
 */
export function returnBase(origin: string | null, appUrls: string | undefined): string {
  const allowed = (appUrls ?? 'https://armino4solar.com,https://www.armino4solar.com,https://armino4-solar.pages.dev').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  const o = (origin ?? '').replace(/\/+$/, '');
  if (o && (allowed.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o))) return o;
  return allowed[0];
}

export function checkoutBody(p: {
  product: Product;
  paymentId: string;
  companyId: string;
  companyName: string;
  email?: string | null;
  methods: string[];
  base: string;
}) {
  const attributes: Record<string, unknown> = {
    line_items: [
      {
        name: `ARMINO4 Solar Edition: ${p.product.name}`,
        amount: centavos(p.product.price_php),
        currency: 'PHP',
        quantity: 1,
        ...(p.product.note ? { description: p.product.note } : {}),
      },
    ],
    payment_method_types: p.methods,
    description: `${p.product.name} for ${p.companyName}`.slice(0, 255),
    reference_number: p.paymentId,
    send_email_receipt: true,
    show_description: true,
    show_line_items: true,
    success_url: `${p.base}/?billing=paid&payment=${p.paymentId}`,
    cancel_url: `${p.base}/?billing=cancelled`,
    metadata: { payment_id: p.paymentId, company_id: p.companyId, product_code: p.product.code },
  };
  if (p.email) attributes.billing = { email: p.email, name: p.companyName };
  return { data: { attributes } };
}

/** Why a plan cannot be bought for a team of this size, or null when it fits (limit null = no limit). */
export function seatsProblem(planName: string, limit: number | null, members: number): string | null {
  if (limit == null || members <= limit) return null;
  return `${planName} is for ${limit} user${limit === 1 ? '' : 's'}, and your team has ${members}. Choose a plan for more users, or remove people under Company first.`;
}

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

/**
 * A retrieved checkout session (GET /v1/checkout_sessions/{id}; there is no v2 GET): its paid payment, if any. Used when
 * the owner comes back from PayMongo, so a payment is credited even if PayMongo's webhook never
 * arrives (webhook missing, wrong secret, Verify JWT on). apply_payment() credits each checkout once.
 */
export function readPaidSession(body: J): { paymentId: string; amountPhp: number; method: string | null; livemode: boolean } | null {
  const attrs = body?.data?.attributes;
  const payments: J[] = [
    ...(Array.isArray(attrs?.payments) ? attrs.payments : []),
    ...(Array.isArray(attrs?.payment_intent?.attributes?.payments) ? attrs.payment_intent.attributes.payments : []),
  ];
  const p = payments.find((x) => x?.attributes?.status === 'paid');
  if (!p || typeof p.id !== 'string') return null;
  return {
    paymentId: p.id,
    amountPhp: Number(p.attributes.amount) / 100,
    method: p.attributes.source?.type ?? p.attributes.payment_method_type ?? null,
    livemode: attrs?.livemode === true || p.attributes.livemode === true,
  };
}
