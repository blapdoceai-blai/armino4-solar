import { assert, assertEquals } from 'jsr:@std/assert@1';
import { hmacSha256Hex, parseSignature, readEvent, verifySignature } from './logic.ts';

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
  assertEquals(r.paid, { eventId: 'evt_123', checkoutId: 'cs_abc', amountPhp: 1990, method: 'gcash', livemode: true });
  assertEquals(readEvent(event('payment.paid')).paid, null);
  assertEquals(readEvent(event('checkout_session.payment.paid', false, 'failed')).paid, null);
  assertEquals(readEvent({}).paid, null);
});
