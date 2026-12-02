import { assert, assertEquals, assertStringIncludes } from 'jsr:@std/assert@1';
import { asDigest, emailHtml, emailText, maintenanceLine, parseFrom, permitLine, pickProvider, providerRequest, quoteLine, sameSecret, shortDate, subject, ticketLine, webhookBody } from './logic.ts';

// Shaped like reminder_digest() output for company A in supabase/tests/reminders_test.sql.
const raw = {
  company_id: 'aaaaaaaa-0000-0000-0000-000000000000',
  company: 'Sunny <A> & Co',
  today: '2026-12-02',
  maintenance: [
    { client: 'Overdue', task: 'Production review (remote)', due_on: '2026-09-01', days_left: -92, overdue: true },
    { client: 'Due soon', task: 'Production review (remote)', due_on: '2026-12-10', days_left: 8, overdue: false },
  ],
  quotes: [
    { client: 'Expired last week', quote_no: 'Q-13', option: 'Better', total_php: 700000, valid_until: '2026-11-28', days_left: -4, expired: true, proposal_status: 'open', proposal_views: 3, proposal_last_viewed: null },
    { client: 'Expires Friday', quote_no: 'Q-11', option: 'Better', total_php: 500000, valid_until: '2026-12-04', days_left: 2, expired: false, proposal_status: null, proposal_views: 0, proposal_last_viewed: null },
  ],
  permits: [
    { client: 'Due soon', step: 'LGU electrical permit', submitted_on: '2026-11-25', due_on: '2026-11-30', days_late: 2, reference_no: 'EP-2026-1234', what_to_do: 'Past 3 working days: deemed approved.' },
  ],
  tickets: [
    { client: 'Due soon', title: 'No power since this morning', priority: 'urgent', status: 'open', reported_on: '2026-12-02', age_days: 0, visit_on: null },
  ],
  count: 6,
};

Deno.test('dates read like a calendar', () => {
  assertEquals(shortDate('2026-12-04'), 'Fri 4 Dec');
  assertEquals(shortDate('2026-11-30'), 'Mon 30 Nov');
});

Deno.test('one plain line per item', () => {
  const d = asDigest(raw);
  assertEquals(maintenanceLine(d.maintenance[0]), 'Overdue: Production review (remote), overdue 92 days (was due Tue 1 Sep)');
  assertEquals(maintenanceLine(d.maintenance[1]), 'Due soon: Production review (remote), due Thu 10 Dec (in 8 days)');
  assertEquals(quoteLine(d.quotes[0]), 'Expired last week: Quote Q-13 ₱700,000, expired Sat 28 Nov (4 days ago); proposal link opened 3 times');
  assertEquals(quoteLine(d.quotes[1]), 'Expires Friday: Quote Q-11 ₱500,000, expires Fri 4 Dec (in 2 days)');
  assertEquals(permitLine(d.permits[0]), 'Due soon: LGU electrical permit (EP-2026-1234), submitted Wed 25 Nov, 2 days past the Mon 30 Nov deadline. Past 3 working days: deemed approved.');
  assertEquals(ticketLine(d.tickets[0]), 'Due soon: URGENT "No power since this morning", reported today, no visit set');
});

Deno.test('subject counts each kind', () => {
  const d = asDigest(raw);
  assertEquals(d.count, 6);
  assertEquals(subject(d), 'Sunny <A> & Co: 2 maintenance, 2 quotes, 1 permit, 1 ticket to follow up (Wed 2 Dec)');
  assertEquals(subject(asDigest({ ...raw, maintenance: [], quotes: [], permits: [], tickets: [] })), 'Sunny <A> & Co: nothing due today (Wed 2 Dec)');
});

Deno.test('email escapes names and links to the app', () => {
  const d = asDigest(raw);
  const html = emailHtml(d, 'https://example.pages.dev', false);
  assertStringIncludes(html, 'Sunny &lt;A&gt; &amp; Co');
  assert(!html.includes('<A>'));
  assertStringIncludes(html, 'href="https://example.pages.dev/signin"');
  assert(!html.includes('TEST:'));
  assertStringIncludes(emailHtml(d, 'https://example.pages.dev', true), 'TEST:');
  const text = emailText(d, 'https://example.pages.dev');
  assertStringIncludes(text, 'QUOTES ABOUT TO EXPIRE (2)');
  assertStringIncludes(text, 'PERMITS RUNNING LATE (1)');
  assertStringIncludes(text, 'https://example.pages.dev/signin');
});

Deno.test('webhook carries the text and the items', () => {
  const w = webhookBody(asDigest(raw), 'https://x.dev', true);
  assertEquals(w.event, 'daily_reminders.test');
  assertEquals(w.count, 6);
  assertEquals(w.quotes.length, 2);
  assertStringIncludes(w.text, 'Expires Friday');
});

Deno.test('sender address', () => {
  assertEquals(parseFrom('ARMINO4 Solar <reminders@armino4.ph>'), { name: 'ARMINO4 Solar', email: 'reminders@armino4.ph' });
  assertEquals(parseFrom('"Sunny Solar" <a@b.ph>'), { name: 'Sunny Solar', email: 'a@b.ph' });
  assertEquals(parseFrom('a@b.ph'), { name: null, email: 'a@b.ph' });
  assertEquals(parseFrom('not an email'), null);
});

Deno.test('provider requests', () => {
  assertEquals(pickProvider({}), null);
  assertEquals(pickProvider({ BREVO_API_KEY: 'b' })?.provider, 'brevo');
  assertEquals(pickProvider({ RESEND_API_KEY: 'r', BREVO_API_KEY: 'b' })?.provider, 'resend');
  const mail = { from: 'ARMINO4 Solar <r@x.ph>', to: ['a@x.ph', 'b@x.ph'], subject: 'S', html: '<p>h</p>', text: 't' };
  const r = providerRequest('resend', 'key1', mail);
  assertEquals(r.url, 'https://api.resend.com/emails');
  assertEquals((r.init.headers as Record<string, string>).Authorization, 'Bearer key1');
  assertEquals(JSON.parse(String(r.init.body)).to, ['a@x.ph', 'b@x.ph']);
  const b = providerRequest('brevo', 'key2', mail);
  assertEquals(b.url, 'https://api.brevo.com/v3/smtp/email');
  const bb = JSON.parse(String(b.init.body));
  assertEquals(bb.sender, { name: 'ARMINO4 Solar', email: 'r@x.ph' });
  assertEquals(bb.to, [{ email: 'a@x.ph' }, { email: 'b@x.ph' }]);
  assertEquals(bb.htmlContent, '<p>h</p>');
});

Deno.test('cron secret compare', () => {
  assert(sameSecret('abc123', 'abc123'));
  assert(!sameSecret('abc123', 'abc124'));
  assert(!sameSecret('', ''));
  assert(!sameSecret('abc', 'abcd'));
});
