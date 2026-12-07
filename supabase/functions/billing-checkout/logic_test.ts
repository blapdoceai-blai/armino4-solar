import { assertEquals } from 'jsr:@std/assert@1';
import { centavos, checkoutBody, DEFAULT_METHODS, parseRequest, paymentMethods, readPaidSession, returnBase, seatsProblem } from './logic.ts';

Deno.test('amounts are centavos', () => {
  assertEquals(centavos('1990.00'), 199000);
  assertEquals(centavos(250), 25000);
  assertEquals(centavos(19.9), 1990);
});

Deno.test('payment methods default and override', () => {
  assertEquals(paymentMethods(undefined), DEFAULT_METHODS);
  assertEquals(paymentMethods(' gcash, paymaya ,gcash,bad-value'), ['gcash', 'paymaya']);
  assertEquals(paymentMethods(''), DEFAULT_METHODS);
});

Deno.test('request needs a product code', () => {
  assertEquals(parseRequest({ product_code: 'solo_month' }), { productCode: 'solo_month' });
  assertEquals(parseRequest({}), 'product_code is required');
  assertEquals(parseRequest({ product_code: 'x; drop' }), 'product_code is required');
  assertEquals(parseRequest(null), 'Body must be a JSON object');
});

Deno.test('buyer only returns to the app', () => {
  const live = 'https://armino4-solar.pages.dev';
  assertEquals(returnBase(live, undefined), live);
  assertEquals(returnBase('https://armino4solar.com', undefined), 'https://armino4solar.com');
  assertEquals(returnBase('https://evil.example', undefined), 'https://armino4solar.com');
  assertEquals(returnBase('http://localhost:5173', undefined), 'http://localhost:5173');
  assertEquals(returnBase('https://billing.armino4-solar.pages.dev', `${live},https://billing.armino4-solar.pages.dev/`), 'https://billing.armino4-solar.pages.dev');
  assertEquals(returnBase(null, `${live}/`), live);
});

Deno.test('checkout body', () => {
  const b = checkoutBody({
    product: { code: 'quote_10', name: '10 quotes', kind: 'quotes', price_php: '1990.00', note: 'Pay per quote, pack of 10', active: true },
    paymentId: 'pay-1',
    companyId: 'co-1',
    companyName: 'Sun Co',
    email: 'owner@example.com',
    methods: ['qrph', 'gcash'],
    base: 'https://armino4-solar.pages.dev',
  });
  const a = b.data.attributes as Record<string, unknown>;
  assertEquals(a.line_items, [{ name: 'ARMINO4 Solar Edition: 10 quotes', amount: 199000, currency: 'PHP', quantity: 1, description: 'Pay per quote, pack of 10' }]);
  assertEquals(a.payment_method_types, ['qrph', 'gcash']);
  assertEquals(a.reference_number, 'pay-1');
  assertEquals(a.metadata, { payment_id: 'pay-1', company_id: 'co-1', product_code: 'quote_10' });
  assertEquals(a.success_url, 'https://armino4-solar.pages.dev/?billing=paid&payment=pay-1');
  assertEquals(a.cancel_url, 'https://armino4-solar.pages.dev/?billing=cancelled');
  assertEquals(a.billing, { email: 'owner@example.com', name: 'Sun Co' });
});

Deno.test('a plan must fit the team', () => {
  assertEquals(seatsProblem('Solo, 1 month', 1, 1), null);
  assertEquals(seatsProblem('Team, 1 month (3 users)', 3, 3), null);
  assertEquals(seatsProblem('Enterprise', null, 40), null);
  assertEquals(seatsProblem('Solo, 1 month', 1, 3), 'Solo, 1 month is for 1 user, and your team has 3. Choose a plan for more users, or remove people under Company first.');
});

Deno.test('check request and reading a paid session back', () => {
  assertEquals(parseRequest({ check: true }), { check: true });
  assertEquals(readPaidSession({ data: { attributes: { livemode: false, payments: [] } } }), null);
  assertEquals(
    readPaidSession({
      data: { attributes: { livemode: false, payments: [{ id: 'pay_abc', attributes: { status: 'paid', amount: 25000, source: { type: 'card' } } }] } },
    }),
    { paymentId: 'pay_abc', amountPhp: 250, method: 'card', livemode: false },
  );
});
