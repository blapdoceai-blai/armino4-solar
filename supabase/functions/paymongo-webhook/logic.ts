// Pure logic for paymongo-webhook: verify the Paymongo-Signature header and read a paid checkout event.
// No I/O here (tested in logic_test.ts).

/** "t=1496734173,te=abc…,li=" → { t, te, li } */
export function parseSignature(header: string | null): { t: string; te: string; li: string } | null {
  if (!header) return null;
  const parts = Object.fromEntries(
    header.split(',').map((kv) => {
      const i = kv.indexOf('=');
      return i < 0 ? [kv.trim(), ''] : [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  if (!parts.t || !/^\d+$/.test(parts.t)) return null;
  return { t: parts.t, te: parts.te ?? '', li: parts.li ?? '' };
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(message)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const sameText = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

/**
 * PayMongo signs `${t}.${raw body}` with the webhook's secret key (HMAC-SHA256). The header carries
 * the test-mode signature in `te` and the live one in `li`; the one that is filled in must match.
 */
export async function verifySignature(header: string | null, rawBody: string, secrets: string, livemode: boolean): Promise<boolean> {
  const s = parseSignature(header);
  if (!s) return false;
  const given = (livemode ? s.li : s.te).toLowerCase();
  if (!given) return false;
  // Test-mode and live-mode webhooks have different secret keys; PAYMONGO_WEBHOOK_SECRET may list both, comma-separated.
  for (const secret of secrets.split(',').map((x) => x.trim()).filter(Boolean)) {
    if (sameText(given, await hmacSha256Hex(secret, `${s.t}.${rawBody}`))) return true;
  }
  return false;
}

export interface PaidCheckout {
  eventId: string;
  checkoutId: string;
  amountPhp: number;
  method: string | null;
  livemode: boolean;
  /** When PayMongo says the payment was made (ISO), or null. */
  paidAt: string | null;
  /** The checkout's metadata as the app set it (deposits: { kind: 'proposal_deposit', proposal_id }). */
  metadata: Record<string, string>;
}

// deno-lint-ignore no-explicit-any
type J = Record<string, any>;

/** The paid checkout in a `checkout_session.payment.paid` event, or null for any other event. */
export function readEvent(body: J): { type: string; livemode: boolean; paid: PaidCheckout | null } {
  const ev = body?.data;
  const type = String(ev?.attributes?.type ?? '');
  const livemode = ev?.attributes?.livemode === true;
  if (type !== 'checkout_session.payment.paid') return { type, livemode, paid: null };
  const session = ev?.attributes?.data;
  const payments: J[] = Array.isArray(session?.attributes?.payments) ? session.attributes.payments : [];
  const payment = payments.find((p) => p?.attributes?.status === 'paid');
  if (!ev?.id || !session?.id || !payment) return { type, livemode, paid: null };
  const paidAtSec = Number(payment.attributes.paid_at);
  const meta: Record<string, string> = {};
  if (session.attributes?.metadata && typeof session.attributes.metadata === 'object') {
    for (const [k, v] of Object.entries(session.attributes.metadata)) if (typeof v === 'string') meta[k] = v;
  }
  return {
    type,
    livemode,
    paid: {
      eventId: String(ev.id),
      checkoutId: String(session.id),
      amountPhp: Number(payment.attributes.amount) / 100,
      method: payment.attributes.source?.type ?? payment.attributes.payment_method_type ?? null,
      livemode,
      paidAt: Number.isFinite(paidAtSec) && paidAtSec > 0 ? new Date(paidAtSec * 1000).toISOString() : null,
      metadata: meta,
    },
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Deposits on the proposal link come from webhooks the app registered in each installer's own
 * PayMongo account, at ...?company=<company_id>. Returns that company id, null for ARMINO4's own
 * billing webhook (no ?company), or 'bad' for a malformed one.
 */
export function depositCompany(url: string): string | null | 'bad' {
  let c: string | null;
  try {
    c = new URL(url).searchParams.get('company');
  } catch {
    return 'bad';
  }
  if (c === null) return null;
  return UUID.test(c) ? c.toLowerCase() : 'bad';
}

/** The proposal a deposit checkout belongs to (set by the proposal function in the metadata), or null. */
export function depositProposal(p: PaidCheckout): string | null {
  const id = p.metadata.proposal_id;
  return p.metadata.kind === 'proposal_deposit' && id && UUID.test(id) ? id.toLowerCase() : null;
}
