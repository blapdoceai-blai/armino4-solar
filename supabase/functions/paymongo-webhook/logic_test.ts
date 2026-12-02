import { assert, assertEquals } from 'jsr:@std/assert@1';
import { depositCompany, depositProposal, hmacSha256Hex, parseSignature, readEvent, verifySignature } from './logic.ts';

const event = (type: string, livemode = false, status = 'paid') => ({
  data: {
    id: 'evt_123',
    type: 'event',
    attributes: {
      type,
      livemode,
      data: {
        id: 'cs_abc',
        type: 'checkout_session',
        attributes: {
          metadata: { payment_id: 'pay-1' },
          payments: [{ id: 'pay_x', attributes: { amount: 199000, status, source: { type: 'gcash' } } }],
        },
      },
    },
  },
});

Deno.test('known HMAC-SHA256 vector (RFC 4231 case 2)', async () => {
  assertEquals(await hmacSha256Hex('Jefe', 'what do ya want for nothing?'), '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843');
});

Deno.test('parse signature header', () => {
  assertEquals(parseSignature('t=1496734173,te=abc,li='), { t: '1496734173', te: 'abc', li: '' });
  assertEquals(parseSignature('te=abc'), null);
  assertEquals(parseSignature(null), null);
});

Deno.test('signature: test and live, wrong secret, tampered body', async () => {
  const raw = JSON.stringify(event('checkout_session.payment.paid'));
  const sig = await hmacSha256Hex('whsk_test', `1700000000.${raw}`);
  assert(await verifySignature(`t=1700000000,te=${sig},li=`, raw, 'whsk_test', false));
  assert(await verifySignature(`t=1700000000,te=${sig},li=`, raw, 'whsk_live, whsk_test', false));
  assert(!(await verifySignature(`t=1700000000,te=${sig},li=`, raw, 'whsk_other', false)));
  assert(!(await verifySignature(`t=1700000000,te=${sig},li=`, raw + ' ', 'whsk_test', false)));
  assert(!(await verifySignature(`t=1700000001,te=${sig},li=`, raw, 'whsk_test', false)));
  assert(!(await verifySignature(`t=1700000000,te=${sig},li=`, raw, 'whsk_test', true)), 'live event needs li');
  const live = await hmacSha256Hex('whsk_live', `1700000000.${raw}`);
  assert(await verifySignature(`t=1700000000,te=,li=${live}`, raw, 'whsk_live', true));
});

Deno.test('read a paid checkout event', () => {
  const r = readEvent(event('checkout_session.payment.paid', true));
  assertEquals(r.paid, { eventId: 'evt_123', checkoutId: 'cs_abc', amountPhp: 1990, method: 'gcash', livemode: true, paidAt: null, metadata: { payment_id: 'pay-1' } });
  assertEquals(readEvent(event('payment.paid')).paid, null);
  assertEquals(readEvent(event('checkout_session.payment.paid', false, 'failed')).paid, null);
  assertEquals(readEvent({}).paid, null);
});

Deno.test('deposit webhooks: company in the address, proposal in the metadata', () => {
  const base = 'https://x.supabase.co/functions/v1/paymongo-webhook';
  assertEquals(depositCompany(base), null, 'ARMINO4 billing webhook');
  assertEquals(depositCompany(`${base}?company=AAAAAAAA-0000-0000-0000-000000000000`), 'aaaaaaaa-0000-0000-0000-000000000000');
  assertEquals(depositCompany(`${base}?company=1;drop`), 'bad');
  assertEquals(depositCompany(`${base}?company=`), 'bad');

  const ev = event('checkout_session.payment.paid');
  ev.data.attributes.data.attributes.metadata = { kind: 'proposal_deposit', proposal_id: '99999999-0000-0000-0000-00000000000A' } as never;
  // deno-lint-ignore no-explicit-any
  (ev.data.attributes.data.attributes.payments[0].attributes as any).paid_at = 1764662400;
  const p = readEvent(ev).paid!;
  assertEquals(depositProposal(p), '99999999-0000-0000-0000-00000000000a');
  assertEquals(p.paidAt, '2025-12-02T08:00:00.000Z');
  assertEquals(depositProposal({ ...p, metadata: { proposal_id: '99999999-0000-0000-0000-00000000000a' } }), null, 'needs the deposit kind');
  assertEquals(depositProposal({ ...p, metadata: { kind: 'proposal_deposit', proposal_id: 'x' } }), null);
});
