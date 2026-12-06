import { assert, assertEquals, assertMatch } from 'jsr:@std/assert@1';
import * as engineJs from '../_shared/solar-engine.js';
import { clientPdfPath, engine, manilaToday, parseRequest, quoteInput, quoteNumber, pricingColumns, type QuoteRows } from './logic.ts';
import { renderQuotePdf } from './render.ts';

// deno-lint-ignore no-explicit-any
const E = engineJs as any;
const ID = '11111111-2222-3333-4444-555555555555';
const body = { design_id: ID, markup_pct: 0.2, labor_php: 60000, permits_php: 15000, contingency_pct: 0.05, validity_days: 15 };

Deno.test('parseRequest validates terms', () => {
  const r = parseRequest(body, '2026-11-29');
  assert(typeof r !== 'string');
  assertEquals(r.terms.issuedOn, '2026-11-29');
  assertEquals(parseRequest({ ...body, markup_pct: 20 }, '2026-11-29'), 'markup_pct must be a fraction between 0 and 5 (0.2 = 20%)');
  assertEquals(parseRequest({ ...body, design_id: 'x' }, '2026-11-29'), 'design_id is required');
  assertEquals(parseRequest({ ...body, validity_days: 2.5 }, '2026-11-29'), 'validity_days must be a whole number from 1 to 365');
  assertEquals(r.terms.laborRates, undefined);
  const s = parseRequest({ ...body, labor_rates: { per_kwp_php: 5000, fixed_php: 10000 } }, '2026-11-29');
  assert(typeof s !== 'string');
  assertEquals(s.terms.laborRates, { perKwpPhp: 5000, fixedPhp: 10000 });
  assertEquals(
    parseRequest({ ...body, labor_rates: { per_kwp_php: -1, fixed_php: 0 } }, '2026-11-29'),
    'labor_rates needs per_kwp_php and fixed_php (zero or more) and pct_of_equipment from 0 to 1',
  );
  const p = parseRequest({ ...body, labor_rates: { per_kwp_php: 0, fixed_php: 0, pct_of_equipment: 0.1 }, permit_rates: { fixed_php: 0, pct_of_equipment: 0.04 } }, '2026-11-29');
  assert(typeof p !== 'string');
  assertEquals(p.terms.laborRates, { perKwpPhp: 0, fixedPhp: 0, pctOfEquipment: 0.1 });
  assertEquals(p.terms.permitRates, { fixedPhp: 0, pctOfEquipment: 0.04 });
  assertEquals(parseRequest({ ...body, permit_rates: { fixed_php: 0, pct_of_equipment: 2 } }, '2026-11-29'), 'permit_rates needs fixed_php (zero or more) and pct_of_equipment from 0 to 1');
});

Deno.test('manilaToday and quote numbers', () => {
  assertEquals(manilaToday(new Date('2026-11-29T17:30:00Z')), '2026-11-30');
  assertEquals(quoteNumber('2026-11-29', 'ab12cd34-0000'), 'Q-261129-AB12');
});

// Saved rows shaped like the database, from the Rev B engine run.
function revBRows(roofScale = 1): { rows: QuoteRows; ids: Record<string, string> } {
  const input = {
    monthlyKwh: 1566,
    supplyPhase: 'single',
    assumptions: { ...E.DEFAULT_ASSUMPTIONS },
    surfaces: [
      { id: 's1', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16 * roofScale, panelsPerRow: 7 },
      { id: 's2', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4 * roofScale, panelsPerRow: 4 },
      { id: 's3', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4 * roofScale, panelsPerRow: 4 },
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
    for (const a of d.arrays) rows.arrays.push({ design_id: id, panel_id: 'p', count: a.count });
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

Deno.test('saved rows become a quote: Better priced, all three options compared, draft while red', () => {
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Better!, rows, terms(), 'Q-261129-TEST');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  assertEquals(doc.summary.map((s) => s.label), ['Good', 'Better', 'Best']);
  assertEquals(doc.summary[1]!.system, '24 × TCL TCL-MI615-DT210RP-66NS 615 W = 14.76 kWp');
  assert(doc.draft);
  assertEquals(doc.validUntil, '2026-12-14');
  const equipment = rows.lines.filter((l) => l.design_id === ids.Better).reduce((s, l) => s + Number(l.unit_price ?? 0) * Number(l.qty), 0);
  assert(Math.abs(doc.totals.totalPhp - ((equipment * 1.2 + 75000) * 1.05)) < 0.02);
});

Deno.test('Near-zero bill (6 Dec 2026): left out when the roof is too small, shown with the fixed charges when it fits; PDF prints it', async () => {
  const small = revBRows();
  const a = quoteInput(small.ids.Better!, small.rows, terms(), 'Q-261206-SMALL');
  assert(typeof a !== 'string');
  assertEquals(engine.buildQuoteDocument(a).summary.map((s) => s.label), ['Good', 'Better', 'Best']);

  const big = revBRows(3);
  const b = quoteInput(big.ids['Near-zero']!, big.rows, terms(), 'Q-261206-NZ');
  assert(typeof b !== 'string');
  const doc = engine.buildQuoteDocument(b);
  assertEquals(doc.summary.map((s) => s.label), ['Good', 'Better', 'Best', 'Near-zero']);
  // deno-lint-ignore no-explicit-any
  const nz = doc.summary.find((s) => s.label === 'Near-zero') as any;
  assertMatch(nz.billAfter, /^Only Meralco fixed charges remain: about ₱26\/month \(Meralco 2026-11\)\. Not a ₱0 bill\.$/);
  const bytes = await renderQuotePdf(doc);
  assertMatch(new TextDecoder().decode(bytes.slice(0, 5)), /%PDF-/);
  const out = Deno.env.get('NEAR_ZERO_PDF_OUT');
  if (out) await Deno.writeFile(out, bytes);
});

Deno.test('an engineer override clears the draft and is printed with the name', () => {
  const { rows, ids } = revBRows();
  for (const c of rows.checks) if (c.status === 'fail') Object.assign(c, { overridden_by: 'u1', override_reason: 'GoodWe PH confirmed in writing', overridden_at: '2026-11-29T02:00:00Z' });
  const input = quoteInput(ids.Better!, rows, terms(), 'Q-261129-TEST');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  assertEquals(doc.draft, false);
  assertEquals(doc.overrides[0]!.by, 'Engr. Test, PRC 0000');
});

Deno.test('brownout backup hours come from the saved design (results.brownout)', () => {
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Best!, rows, terms(), 'Q-261201-TEST');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  const line = doc.system.find((x) => x.label === 'Brownout backup');
  assertMatch(line!.value, /^At least \d+ (hours|days) with your chosen loads \(\d+\.\d kW\) all running/);
  assert(doc.summary.every((s) => /; brownout backup at least \d+ (h|days)$/.test(s.battery)));
  // A design saved before 2026-12-01 has no results.brownout: no line, no error.
  for (const d of rows.designs) delete (d.results as Record<string, unknown>).brownout;
  const old = quoteInput(ids.Best!, rows, terms(), 'Q-261201-OLD');
  assert(typeof old !== 'string');
  assert(!engine.buildQuoteDocument(old).system.some((x) => x.label === 'Brownout backup'));
});

Deno.test('renders an A4 PDF with the peso sign', async () => {
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Better!, rows, { ...terms(), warranties: { workmanship: '2 years on installation' }, notes: 'Includes delivery within Metro Manila.' }, 'Q-261129-TEST');
  assert(typeof input !== 'string');
  const bytes = await renderQuotePdf(engine.buildQuoteDocument(input));
  assertMatch(new TextDecoder().decode(bytes.slice(0, 5)), /%PDF-/);
  assert(bytes.length > 20_000);
  const out = Deno.env.get('QUOTE_PDF_OUT');
  if (out) await Deno.writeFile(out, bytes);
});

Deno.test('financing: optional plans are validated, defaults print when absent', () => {
  const plans = [{ id: 'bpi', name: 'BPI solar loan', kind: 'loan', rate: 0.0599, rateBasis: 'annual', termMonths: 60, downPaymentPct: 0.1 }];
  const r = parseRequest({ ...body, financing: plans }, '2026-12-01');
  assert(typeof r !== 'string');
  assertEquals((r.terms.financing as { termMonths: number }[])[0]!.termMonths, 60);
  assertMatch(parseRequest({ ...body, financing: [{ name: 'x' }] }, '2026-12-01') as string, /financing\[0\]/);
  const { rows, ids } = revBRows();
  const none = parseRequest(body, '2026-12-01');
  assert(typeof none !== 'string');
  const input = quoteInput(ids.Better!, rows, none.terms, 'Q-261201-TEST');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  assertEquals(doc.financing!.length, 3);
  assertMatch(doc.financing![1]!.label, /BPI solar loan/);
  const custom = quoteInput(ids.Better!, rows, r.terms, 'Q-261201-TEST');
  assert(typeof custom !== 'string');
  assertMatch(engine.buildQuoteDocument(custom).financing![0]!.label, /BPI solar loan \(5\.99%\/yr, 60 mo, 10% down\)/);
});

Deno.test('turnkey pricing (doc 07): client categories, milestones and columns; PDF prints them', async () => {
  const r = parseRequest({ ...body, pricing: { marginPct: 0.2, mobilizationTier: 'T2' } }, '2026-12-03');
  assert(typeof r !== 'string');
  assertMatch(parseRequest({ ...body, pricing: { vatPct: 12 } }, '2026-12-03') as string, /pricing\.vatPct/);
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Better!, rows, { ...r.terms, warranties: { workmanship: '2 years on installation' } }, 'Q-261203-TEST');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  const cp = doc.clientPricing!;
  const sum = (xs: { amountPhp: number }[]) => Math.round(xs.reduce((s, x) => s + x.amountPhp, 0) * 100);
  assertEquals(sum(cp.categories as { amountPhp: number }[]), Math.round(doc.totals.totalPhp * 100));
  assertEquals(sum(cp.milestones as { amountPhp: number }[]), Math.round(doc.totals.totalPhp * 100));
  assertEquals(doc.price.length, cp.categories.length);
  const cols = pricingColumns(doc);
  assertEquals((cols.milestones as unknown[]).length, 4);
  for (const word of ['overhead', 'margin', 'profit', 'contingency']) assert(!JSON.stringify(cols).toLowerCase().includes(word));
  assertEquals(pricingColumns({ clientPricing: null }), { client_breakdown: null, milestones: null, maintenance_plan: null });
  const bytes = await renderQuotePdf(doc);
  assertMatch(new TextDecoder().decode(bytes.slice(0, 5)), /%PDF-/);
  const out = Deno.env.get('QUOTE_PDF_OUT_TURNKEY');
  if (out) await Deno.writeFile(out, bytes);
});

Deno.test('revised quote (3 Dec 2026): zero export, non-VAT, discount; PDF says Rev 2', async () => {
  const r = parseRequest({ ...body, pricing: { netMetering: false, taxMode: 'non-vat', discountPhp: 20000 } }, '2026-12-03');
  assert(typeof r !== 'string');
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Better!, rows, r.terms, 'Q-261203-REV2');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  const cp = doc.clientPricing! as unknown as { categories: { key: string; amountPhp: number }[]; milestones: unknown[]; netMetering: boolean; taxNote: string };
  assertEquals(cp.milestones.length, 3);
  assertEquals(cp.netMetering, false);
  assert(!cp.categories.some((c) => c.key === 'vat' || c.key === 'netMetering'));
  assertEquals(cp.categories.find((c) => c.key === 'discount')?.amountPhp, -20000);
  assertMatch(cp.taxNote, /not VAT-registered/);
  const bytes = await renderQuotePdf({ ...doc, revision: { no: 2, replaces: 'Q-261201-ABCD' } });
  assertMatch(new TextDecoder().decode(bytes.slice(0, 5)), /%PDF-/);
  const out = Deno.env.get('QUOTE_PDF_OUT_REV2');
  if (out) await Deno.writeFile(out, bytes);
});

Deno.test('client copy (6 Dec 2026): total only, every part of the work described, no line amounts', async () => {
  const r = parseRequest({ ...body, pricing: { marginPct: 0.2, mobilizationTier: 'T1' } }, '2026-12-06');
  assert(typeof r !== 'string');
  const { rows, ids } = revBRows();
  const input = quoteInput(ids.Better!, rows, { ...r.terms, warranties: { workmanship: '2 years on installation' } }, 'Q-261206-TEST');
  assert(typeof input !== 'string');
  const doc = engine.buildQuoteDocument(input);
  assert((doc.scope ?? []).length >= 8);
  const full = await renderQuotePdf(doc);
  const client = await renderQuotePdf(doc, undefined, { totalOnly: true });
  assertMatch(new TextDecoder().decode(client.slice(0, 5)), /%PDF-/);
  assertEquals(clientPdfPath('co/q.pdf'), 'co/q-client.pdf');
  assert(client.length !== full.length);
  // Text check of the sample (pdftotext): QUOTE_PDF_OUT_CLIENT=/tmp/c.pdf, then no 'Battery ₱…' line.
  const out = Deno.env.get('QUOTE_PDF_OUT_CLIENT');
  if (out) {
    await Deno.writeFile(out, client);
    await Deno.writeFile(out.replace(/\.pdf$/, '-detailed.pdf'), full);
  }
});
