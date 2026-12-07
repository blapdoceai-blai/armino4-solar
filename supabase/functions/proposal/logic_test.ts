import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import * as engineJs from '../_shared/solar-engine.js';
import { engine, parseRequest, quoteInput, type QuoteRows } from '../create-quote/logic.ts';
import {
  buildProposalContent,
  consentText,
  depositCheckoutBody,
  depositPhp,
  depositWebhookUrl,
  optionDeposit,
  findWebhook,
  KEY,
  newToken,
  parseAccept,
  paymongoError,
  publicView,
  clientPrices,
  priceBreakdownFor,
  readPaidSession,
  readWebhook,
  returnBase,
  parseClientRequest,
  requestWebhookBody,
  serviceTermsFrom,
  sha256Hex,
  stableStringify,
  TOKEN,
  type ProposalRow,
  webhookCreateBody,
} from './logic.ts';

// deno-lint-ignore no-explicit-any
const E = engineJs as any;
// deno-lint-ignore no-explicit-any
type J = any;
const ID = '11111111-2222-3333-4444-555555555555';
const body = { design_id: ID, markup_pct: 0.2, labor_php: 60000, permits_php: 15000, contingency_pct: 0.05, validity_days: 15 };

// Saved rows shaped like the database, from the Rev B engine run.
function revBRows(): { rows: QuoteRows; ids: Record<string, string> } {
  const input = {
    monthlyKwh: 1566,
    supplyPhase: 'single',
    assumptions: { ...E.DEFAULT_ASSUMPTIONS },
    surfaces: [
      { id: 's1', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16, panelsPerRow: 7 },
      { id: 's2', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
      { id: 's3', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4, panelsPerRow: 4 },
    ],
    panel: E.catalog.TCL_615,
    battery: E.catalog.TIANNENG_16,
    inverters: [E.catalog.GOODWE_ES_UNIQ_12K, E.catalog.GOODWE_GW12K_ET],
    prices: E.catalog.PRICES,
    avoidBrands: E.catalog.AVOID_BRANDS,
  };
  const bundle = E.toDesignBundle(E.computeProject(input), {
    clientId: 'c',
    siteId: 's',
    panel: E.catalog.TCL_615,
    batteryId: 'tianneng-16kwh',
    knownItemIds: () => true,
  });
  const ids: Record<string, string> = {};
  const rows: QuoteRows = {
    company: { name: 'Test Installer Co', brand_name: null, address: 'Quezon City', contact: '0917 000 0000' },
    client: { name: 'Reference residence', address: 'Las Piñas City', contact: null },
    designs: [],
    arrays: [],
    items: [
      { id: 'p', brand: 'TCL', model: E.catalog.TCL_615.model, specs: E.catalog.TCL_615 },
      { id: 'i', brand: 'GoodWe', model: E.catalog.GOODWE_ES_UNIQ_12K.model, specs: {} },
      { id: 'b', brand: 'Tianneng', model: E.catalog.TIANNENG_16.model, specs: {} },
    ],
    lines: [],
    checks: [],
    people: [{ user_id: 'u1', full_name: 'Engr. Test', prc_license: '0000' }],
  };
  // deno-lint-ignore no-explicit-any
  bundle.designs.forEach((d: any, k: number) => {
    const id = `d${k}`;
    ids[d.option_label] = id;
    rows.designs.push({ id, option_label: d.option_label, assumptions: d.assumptions, results: d.results, inverter_id: 'i', battery_id: d.battery_key ? 'b' : null, battery_count: d.battery_count });
    // deno-lint-ignore no-explicit-any
    for (const a of d.arrays)
      rows.arrays.push({ design_id: id, panel_id: 'p', count: a.count, surfaces: { type: a.surface_id === 's3' ? 'carport' : 'roof', direction: 'unknown', orientation_factor: '1.000' } });
    // deno-lint-ignore no-explicit-any
    for (const l of d.bom_lines) rows.lines.push({ design_id: id, description: l.description, section: l.section, qty: String(l.qty), unit_price: l.unit_price == null ? null : String(l.unit_price), price_date: l.price_date, supplier_name: l.supplier_name, sort_order: l.sort_order });
    // deno-lint-ignore no-explicit-any
    for (const c of d.checks) rows.checks.push({ design_id: id, check_code: c.check_code, status: c.status, message: c.message, overridden_by: null, override_reason: null, overridden_at: null });
  });
  return { rows, ids };
}

const terms = () => {
  const r = parseRequest(body, '2026-11-29');
  if (typeof r === 'string') throw new Error(r);
  return r.terms;
};

// deno-lint-ignore no-explicit-any
const build = (i: any) => engine.buildQuoteDocument(i) as any;

function overridden() {
  const { rows, ids } = revBRows();
  for (const c of rows.checks) if (c.status === 'fail') Object.assign(c, { overridden_by: 'u1', override_reason: 'Confirmed in writing', overridden_at: '2026-11-29T02:00:00Z' });
  const input = quoteInput(ids.Better!, rows, terms(), 'Q-261129-TEST');
  if (typeof input === 'string') throw new Error(input);
  const total = engine.buildQuoteDocument(input).totals.totalPhp;
  return { input, ids, total };
}

Deno.test('a quote becomes a proposal with every saved option at its own price', () => {
  const { input, ids, total } = overridden();
  const c = buildProposalContent(input, { quoteNo: 'Q-261129-TEST', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total }, build);
  assert(typeof c !== 'string', String(c));
  assertEquals(c.recommended, 'Better');
  assertEquals(c.options.map((o) => o.label), ['Good', 'Better', 'Best']);
  const better = c.options.find((o) => o.label === 'Better')!;
  assertEquals(better.designId, ids.Better);
  assertEquals(better.totalPhp, total);
  assert(better.available);
  // Each option is priced as if it were the quoted one, so the three totals differ.
  assertEquals(new Set(c.options.map((o) => o.totalPhp)).size, 3);
  assertEquals(c.company.name, 'Test Installer Co');
  assertEquals(c.client, { name: 'Reference residence', address: 'Las Piñas City' });
  assert(c.disclaimers.some((d) => /PEE/.test(d)));
  // Nobody's personal name reaches the client page (engineer overrides stay off it).
  assert(!JSON.stringify(c).includes('Engr. Test'));
  // Monthly payment rows from the engine (PR #40) come through per option.
  assertEquals(better.financing?.[0]?.label, 'Cash');
  assert((better.financing?.length ?? 0) > 1);
});

Deno.test('an option that repeats another is left off the client page', () => {
  const { rows, ids } = revBRows();
  for (const c of rows.checks) if (c.status === 'fail') Object.assign(c, { overridden_by: 'u1', override_reason: 'Confirmed in writing', overridden_at: '2026-11-29T02:00:00Z' });
  // Roof full: Best saved with the same equipment and purchasing list as Better.
  const better = rows.designs.find((d) => d.id === ids.Better)!;
  const best = rows.designs.find((d) => d.id === ids.Best)!;
  Object.assign(best, { results: better.results, battery_count: better.battery_count, battery_id: better.battery_id });
  rows.arrays = rows.arrays.filter((a) => a.design_id !== best.id).concat(rows.arrays.filter((a) => a.design_id === better.id).map((a) => ({ ...a, design_id: best.id })));
  rows.lines = rows.lines.filter((l) => l.design_id !== best.id).concat(rows.lines.filter((l) => l.design_id === better.id).map((l) => ({ ...l, design_id: best.id })));
  const input = quoteInput(ids.Better!, rows, terms(), 'Q');
  if (typeof input === 'string') throw new Error(input);
  const total = engine.buildQuoteDocument(input).totals.totalPhp;
  const c = buildProposalContent(input, { quoteNo: 'Q', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total }, build);
  assert(typeof c !== 'string', String(c));
  assertEquals(c.options.map((o) => o.label), ['Good', 'Better']);
  assertEquals(c.sameAs, [{ label: 'Best', sameAs: 'Better' }]);
  assertEquals(c.recommended, 'Better');
});

Deno.test('a draft quote or moved prices cannot become a proposal', () => {
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Better!, rows, terms(), 'Q');
  assert(typeof input !== 'string');
  const r = buildProposalContent(input, { quoteNo: 'Q', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: 1 }, build);
  assertMatch(String(r), /DRAFT/);
  const o = overridden();
  const moved = buildProposalContent(o.input, { quoteNo: 'Q-1', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: o.total + 500 }, build);
  assertMatch(String(moved), /Prices changed since quote Q-1/);
});

Deno.test('monthly payment rows from the engine are kept when present', () => {
  const { input, total } = overridden();
  const withFin = (i: unknown) => ({ ...build(i), financing: [{ label: 'Bank loan 5 years', value: '₱9,000/month' }] });
  const c = buildProposalContent(input, { quoteNo: 'Q', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total }, withFin);
  assert(typeof c !== 'string');
  assertEquals(c.options[0]!.financing, [{ label: 'Bank loan 5 years', value: '₱9,000/month' }]);
});

Deno.test('hash ignores key order; tokens are long and random', async () => {
  assertEquals(stableStringify({ b: 1, a: [{ d: 2, c: null }] }), '{"a":[{"c":null,"d":2}],"b":1}');
  assertEquals(await sha256Hex(stableStringify({ a: 1, b: 2 })), await sha256Hex(stableStringify({ b: 2, a: 1 })));
  const t = newToken();
  assertEquals(t.length, 43);
  assert(TOKEN.test(t));
  assert(t !== newToken());
  assert(!TOKEN.test('short'));
});

const PNG = 'data:image/png;base64,' + btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...new Array(200).fill(1)));

Deno.test('the accept form needs an option, a name, agreement and a drawn signature', () => {
  const ok = { option: 'Better', name: '  Juan   dela Cruz ', email: 'Juan@Example.com', agree: true, signature: PNG };
  const a = parseAccept(ok);
  assert(typeof a !== 'string');
  assertEquals(a.name, 'Juan dela Cruz');
  assertEquals(a.email, 'juan@example.com');
  assertEquals(parseAccept({ ...ok, option: 'Premium' }), 'Choose an option first');
  assertEquals(parseAccept({ ...ok, name: 'J' }), 'Type your full name');
  assertEquals(parseAccept({ ...ok, agree: false }), 'Tick the box to agree to the terms');
  assertEquals(parseAccept({ ...ok, signature: 'data:image/png;base64,AAAA' }), 'Sign in the box first');
  assertEquals(parseAccept({ ...ok, signature: 'data:image/jpeg;base64,AAAA' }), 'Sign in the box first');
  assertEquals(parseAccept({ ...ok, email: 'not-an-email' }), 'That email address does not look right');
  assertEquals((parseAccept({ ...ok, email: '' }) as { email: unknown }).email, null);
});

Deno.test('deposit, consent text and the public view', () => {
  assertEquals(depositPhp(1_000_000.55, 0.3), 300000);
  const consent = consentText({ company: 'Test Installer Co', option: 'Better', totalPhp: 1000000, quoteNo: 'Q-1', depositPhp: 300000 });
  assertMatch(consent, /Better option of Test Installer Co's quotation Q-1 for ₱1,000,000\.00/);
  assertMatch(consent, /deposit of ₱300,000\.00/);
  assertMatch(consent, /Republic Act 8792/);
  const { input, total } = overridden();
  const content = buildProposalContent(input, { quoteNo: 'Q', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total }, build);
  assert(typeof content !== 'string');
  const row: ProposalRow = {
    id: 'x', token: 't', content, status: 'open', deposit_pct: '0.3000', expires_on: '2026-12-14',
    accepted_option: null, accepted_total_php: null, deposit_php: null, signer_name: null, signed_at: null,
    checkout_id: null, paid_at: null, paid_amount_php: null, paid_method: null,
  };
  const v = publicView(row, '2026-12-01', { online: true, instructions: null });
  assertEquals(v.status, 'open');
  assertEquals(v.depositPct, 0.3);
  assertEquals(v.terms.Better!.depositPhp, depositPhp(total, 0.3));
  assertMatch(v.terms.Better!.consent, /Better option of Test Installer Co's quotation Q /);
  assert(!JSON.stringify(v).includes('designId'));
  assertEquals(publicView(row, '2026-12-15', { online: true, instructions: null }).status, 'expired');
  const signed = { ...row, status: 'accepted' as const, accepted_option: 'Better', accepted_total_php: '1000000.00', deposit_php: '300000.00', signer_name: 'Juan', signed_at: '2026-12-01T04:00:00Z' };
  assertEquals(publicView(signed, '2026-12-20', { online: false, instructions: 'BDO 0000' }).status, 'accepted');
  assertEquals(publicView(signed, '2026-12-01', { online: false, instructions: 'BDO 0000' }).accepted?.depositPhp, 300000);
  // Revised proposal (3 Dec 2026): a replaced link points to the new one; an open link never does.
  const replaced = publicView({ ...row, status: 'withdrawn' }, '2026-12-01', { online: true, instructions: null }, null, '/p/newtoken');
  assertEquals(replaced.status, 'withdrawn');
  assertEquals(replaced.replacedBy, '/p/newtoken');
  assertEquals(publicView(row, '2026-12-01', { online: true, instructions: null }, null, '/p/newtoken').replacedBy, null);
  // 6 Dec 2026 run-through: a quote with a payment schedule asks for its payment 1, not the link's 30%.
  const scheduled = {
    ...row,
    content: {
      ...content,
      options: content.options.map((o) => ({ ...o, pricing: { milestones: [{ no: 1, key: 'signing', label: 'Deposit', due: 'On signing', basis: 'Fixed amount.', amountPhp: 30000 }] } })),
    },
  };
  const sv = publicView(scheduled, '2026-12-01', { online: true, instructions: null });
  assertEquals(sv.terms.Better!.depositPhp, 30000);
  assertEquals(sv.terms.Better!.fromSchedule, true);
  assertMatch(sv.terms.Better!.consent, /deposit of ₱30,000\.00/);
  assertEquals(optionDeposit({ totalPhp: 525855 }, 0.3), { depositPhp: 157757, fromSchedule: false });
});

Deno.test('PayMongo: deposit checkout body, paid session, keys and return address', () => {
  const b = depositCheckoutBody({
    proposalId: 'pid', token: 'tok', company: 'Test Installer Co', option: 'Better', quoteNo: 'Q-1', depositPhp: 300000, depositPct: 0.3,
    email: null, name: 'Juan', methods: ['gcash'], base: 'https://armino4-solar.pages.dev',
  });
  const a = b.data.attributes;
  assertEquals(a.line_items[0].amount, 30_000_000);
  assertEquals(a.success_url, 'https://armino4-solar.pages.dev/p/tok?paid=1');
  assertEquals(a.reference_number, 'pid');
  assertEquals(a.send_email_receipt, false);
  assertEquals(a.billing, { name: 'Juan' });
  assertEquals(readPaidSession({ data: { attributes: { payments: [{ attributes: { status: 'failed', amount: 100 } }] } } }), null);
  const paid = readPaidSession({ data: { attributes: { payments: [{ attributes: { status: 'paid', amount: 30_000_000, paid_at: 1764561600, source: { type: 'gcash' } } }] } } });
  assertEquals(paid, { amountPhp: 300000, method: 'gcash', paidAt: '2025-12-01T04:00:00.000Z' });
  assert(KEY.test('sk_test_abcDEF123456'));
  assert(!KEY.test('pk_test_abcDEF123456'));
  assertEquals(returnBase('https://evil.example', undefined), 'https://armino4solar.com');
  assertEquals(returnBase('https://armino4-solar.pages.dev', undefined), 'https://armino4-solar.pages.dev');
  assertEquals(returnBase('https://www.armino4solar.com', undefined), 'https://www.armino4solar.com');
  assertEquals(returnBase('http://localhost:5173', undefined), 'http://localhost:5173');
});

Deno.test('deposit webhook: address, reuse of an existing one, create body, errors', () => {
  const co = 'aaaaaaaa-0000-0000-0000-000000000000';
  const url = depositWebhookUrl('https://bokdj.supabase.co/', co);
  assertEquals(url, `https://bokdj.supabase.co/functions/v1/paymongo-webhook?company=${co}`);
  const hook = (id: string, u: string, status = 'enabled', secret: string | null = 'whsk_abc123') => ({
    id,
    type: 'webhook',
    attributes: { url: u, status, secret_key: secret, events: ['checkout_session.payment.paid'], livemode: false },
  });
  const list = { data: [hook('hook_other', 'https://example.com/x'), hook('hook_mine', url, 'disabled')] };
  assertEquals(findWebhook(list, url), { id: 'hook_mine', url, status: 'disabled', secret: 'whsk_abc123', events: ['checkout_session.payment.paid'] });
  assertEquals(findWebhook({ data: [] }, url), null);
  assertEquals(findWebhook({}, url), null);
  assertEquals(readWebhook({ data: hook('hook_x', url, 'enabled', 'not-a-secret') })?.secret, null);
  assertEquals(readWebhook({}), null);
  assertEquals(webhookCreateBody(url), { data: { attributes: { url, events: ['checkout_session.payment.paid'] } } });
  assertEquals(paymongoError({ errors: [{ detail: 'url is invalid' }, { detail: 'x' }] }, 400), 'url is invalid; x');
  assertEquals(paymongoError(null as never, 500), 'PayMongo answered 500');
});

Deno.test('doc 08: each option carries its money story and 24-hour day; honesty rules hold', () => {
  const { input, total } = overridden();
  const settings = engine.parseProposalSettings({ netMeteringWaitMonths: 6, fixedChargesPhp: 50 });
  assert(typeof settings !== 'string');
  const service = serviceTermsFrom({ workmanship_yr: 2, response_hr: 24, onsite_hr: 72, monitoring: true, coverage: 'Roof leaks at the mounting points' });
  const c = buildProposalContent(input, { quoteNo: 'Q-261129-TEST', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total }, build, (a) => engine.proposalStory(a), { settings, service });
  assert(typeof c !== 'string', String(c));
  assertEquals(c.version, 2);
  assertEquals(c.service?.workmanshipYears, 2);
  for (const o of c.options) {
    const s = o.story!;
    assertEquals(s.pricePhp, Math.round(o.totalPhp));
    assert(s.savings.savingAfterPhp >= s.savings.savingBeforePhp);
    assert(s.savings.savingAfterPhp <= s.billTodayPhp - 50);
    assert(s.savings.newBillAfterPhp >= 50);
    // 6 Dec 2026: the page's monthly saving is the quote's (same as Sizing), unless capped at bill − fixed charges.
    const q = (input as { options: { label: string; monthlySavingPhp: number }[] }).options.find((x) => x.label === o.label)!;
    assert(s.savings.matchesQuote);
    assertEquals(s.savings.savingAfterPhp, Math.round(Math.min(q.monthlySavingPhp, s.savings.maxSavingPhp)));
    assertEquals(s.days.average.hours.length, 24);
    // Arrays come from the surfaces: Rev B has roofs and a carport only.
    assert(s.assumptions.some((l: string) => /6 months/.test(l)));
    assert(!JSON.stringify(s).match(/guarantee/i));
  }
  // A version 1 build (no story builder) is unchanged.
  const v1 = buildProposalContent(input, { quoteNo: 'Q-261129-TEST', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total }, build);
  assert(typeof v1 !== 'string');
  assertEquals(v1.version, 1);
  assert(!('story' in v1.options[0]!));
  assertEquals(serviceTermsFrom({}), null);
});

Deno.test('doc 08 §7: Save proposal and Book site visit requests', () => {
  const today = '2026-12-03';
  assertMatch(String(parseClientRequest({ action: 'save' }, today)), /mobile number or email/);
  assertMatch(String(parseClientRequest({ action: 'save', mobile: 'call me' }, today)), /mobile/);
  const save = parseClientRequest({ action: 'save', name: '  Juan   dela Cruz ', mobile: '0917 123 4567' }, today);
  assert(typeof save !== 'string');
  assertEquals(save, { kind: 'save', name: 'Juan dela Cruz', mobile: '0917 123 4567', email: null, preferredDate: null, preferredTime: null, note: null });
  assertMatch(String(parseClientRequest({ action: 'book', email: 'a@b.ph' }, today)), /Pick a date/);
  assertMatch(String(parseClientRequest({ action: 'book', email: 'a@b.ph', date: '2026-12-03' }, today)), /tomorrow/);
  assertMatch(String(parseClientRequest({ action: 'book', email: 'a@b.ph', date: '2027-06-01' }, today)), /3 months/);
  const visit = parseClientRequest({ action: 'book', email: 'A@B.PH', date: '2026-12-10', time: 'morning', note: 'Gate code 1234' }, today);
  assert(typeof visit !== 'string');
  assertEquals(visit.kind, 'visit');
  assertEquals(visit.email, 'a@b.ph');
  const hook = requestWebhookBody({ company: 'Test Installer Co', quoteNo: 'Q-1', client: 'Reference residence', path: '/p/x', base: 'https://armino4-solar.pages.dev' }, visit);
  assertEquals(hook.type, 'proposal_book_visit');
  assertEquals(hook.link, 'https://armino4-solar.pages.dev/p/x');
  assertMatch(hook.text, /site visit on 2026-12-10 \(morning\)/);
});

Deno.test('doc 08 §7: equipment cards carry only the badges dated data backs', () => {
  const { input, total } = overridden();
  const q = { quoteNo: 'Q-261129-TEST', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total };
  // deno-lint-ignore no-explicit-any
  const cards = (f: any) => engine.equipmentCards(f) as any;
  const settings = engine.parseProposalSettings({});
  assert(typeof settings !== 'string');
  const c = buildProposalContent(input, q, build, (a) => engine.proposalStory(a), { cards, settings });
  assert(typeof c !== 'string', String(c));
  for (const o of c.options) {
    const items = (o.cards ?? []).map((x) => x.item);
    assertEquals(items.slice(0, 2), ['panels', 'inverter']);
    // TCL is not on the Q4 2026 Tier 1 list; Tianneng's red compatibility check was overridden, not confirmed.
    assertEquals((o.cards ?? []).flatMap((x: J) => x.badges), []);
    assertEquals(o.cards![0]!.qty > 0, true);
  }
  // A JA Solar panel on the list gets the Tier 1 badge with its list date.
  const ja = structuredClone(input);
  // deno-lint-ignore no-explicit-any
  for (const o of (ja as any).options) o.facts.panel.brand = 'JA Solar';
  const c2 = buildProposalContent(ja, q, build, (a) => engine.proposalStory(a), { cards, settings });
  assert(typeof c2 !== 'string');
  assertEquals(c2.options[0]!.cards![0]!.badges.map((b: J) => b.label), ['Tier 1']);
  assertMatch(String(c2.options[0]!.cards![0]!.badges[0]!.detail), /Q4 2026/);
  // Without a story (version 1) or without the cards builder: no cards.
  const v1 = buildProposalContent(input, q, build, undefined, { cards });
  assert(typeof v1 !== 'string');
  assert(!('cards' in v1.options[0]!));
});

Deno.test('client sees the total only unless the installer turns the breakdown on (6 Dec 2026)', () => {
  const { input, total } = overridden();
  const q = { quoteNo: 'Q', issuedOn: '2026-11-29', validUntil: '2026-12-14', totalPhp: total };
  const content = buildProposalContent(input, q, build);
  assert(typeof content !== 'string');
  assertEquals(content.priceBreakdown, false);
  const row: ProposalRow = {
    id: 'x', token: 't', content, status: 'open', deposit_pct: '0.3000', expires_on: '2026-12-14',
    accepted_option: null, accepted_total_php: null, deposit_php: null, signer_name: null, signed_at: null,
    checkout_id: null, paid_at: null, paid_amount_php: null, paid_method: null,
  };
  const v = publicView(row, '2026-12-01', { online: true, instructions: null });
  const better = v.content.options.find((o) => o.label === 'Better')!;
  assertEquals(better.price, []);
  assertEquals(better.totalPhp, total);
  assert((better.scope ?? []).some((s) => s.title === 'Installation labour'));
  // No line amount anywhere in what the page receives (the page's data, not only what it shows).
  const raw = JSON.stringify(v);
  for (const p of content.options.find((o) => o.label === 'Better')!.price) assert(!raw.includes(`"amountPhp":${p.amountPhp}`), p.label);
  assert(!raw.includes('priceBreakdown'));

  // Breakdown on: unchanged.
  const shown = buildProposalContent(input, q, build, undefined, { priceBreakdown: true });
  assert(typeof shown !== 'string');
  const v2 = publicView({ ...row, content: shown }, '2026-12-01', { online: true, instructions: null });
  assert(v2.content.options.find((o) => o.label === 'Better')!.price.length > 0);

  // A link made before 6 Dec 2026 (no scope, no setting): total only, price lines named without amounts.
  const old = { ...content, priceBreakdown: undefined, options: content.options.map(({ scope: _s, taxLine: _t, ...o }) => o) };
  const v3 = publicView({ ...row, content: old }, '2026-12-01', { online: true, instructions: null });
  const o3 = v3.content.options.find((o) => o.label === 'Better')!;
  assertEquals(o3.price, []);
  assert((o3.scope ?? []).every((s) => s.detail === 'Included'));
});

Deno.test('total only takes the battery price out of the assumptions', () => {
  const c = {
    version: 2, quoteNo: 'Q', issuedOn: '', validUntil: '', company: { name: 'X', address: null, contact: null }, client: { name: 'Y', address: null },
    recommended: 'Best', notes: null, disclaimers: [],
    options: [{ label: 'Best', designId: 'd', available: true, headline: {}, totalPhp: 1, system: [], equipment: [], price: [{ label: 'Battery', amountPhp: 316250 }], savings: [], warranties: [], assumptions: [],
      pricing: { sellingPricePhp: 1, vatPhp: 5, taxNote: 'Price includes 12% VAT (₱5).', categories: [{ key: 'battery', label: 'Battery', amountPhp: 316250 }], milestones: [], included: [] },
      story: { assumptions: ['Battery replaced once, in year 15, at about ₱316,250', 'Rate escalation 5% a year'] } }],
  } as unknown as Parameters<typeof clientPrices>[0];
  const out = clientPrices(c).options[0]!;
  assertEquals((out.story as { assumptions: string[] }).assumptions[0], 'Battery replaced once, in year 15 (its cost is counted)');
  assertEquals((out.pricing as { categories: unknown[] }).categories, []);
  assert(!JSON.stringify(out).includes('316'));
});

Deno.test('breakdown setting: this link first, then the company default, else total only', () => {
  assertEquals(priceBreakdownFor(undefined, undefined), false);
  assertEquals(priceBreakdownFor({}, { showPriceBreakdown: true }), true);
  assertEquals(priceBreakdownFor({ showPriceBreakdown: false }, { showPriceBreakdown: true }), false);
  assertEquals(priceBreakdownFor({ showPriceBreakdown: true }, null), true);
});
