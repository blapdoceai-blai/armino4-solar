// deno test supabase/functions/save-design/logic_test.ts
// Rows shaped like the seeded database give the same bundle as the engine test fixture.
import { designBundle, engine, parseRequest, type DbRows, type SaveRequest } from './logic.ts';

const fixture = JSON.parse(await Deno.readTextFile(new URL('../../tests/fixtures/rev_b_bundle.json', import.meta.url)));
const eng = engine as unknown as { catalog: Record<string, any> };
const cat = eng.catalog;

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const items: DbRows['items'] = [cat.TCL_615, cat.GOODWE_ES_UNIQ_12K, cat.GOODWE_GW12K_ET, cat.TIANNENG_16, cat.TIANNENG_5].map((s, i) => ({
  id: `00000000-0000-0000-0000-00000000000${i}`,
  company_id: null,
  type: i === 0 ? 'panel' : i < 3 ? 'inverter' : 'battery',
  brand: s.brand,
  model: s.model,
  engine_key: s.id,
  specs: s,
  avoid: false,
}));
for (const p of cat.PRICES) {
  if (!items.some((it) => it.engine_key === p.itemId)) {
    items.push({ id: `p-${p.itemId}`, company_id: null, type: 'other', brand: '', model: p.description, engine_key: p.itemId, specs: {}, avoid: false });
  }
}
const idOf = (key: string) => items.find((it) => it.engine_key === key)!.id;
const rows: DbRows = {
  client: { supply_phase: 'single' },
  surfaces: [
    { id: '5f000000-0000-0000-0000-000000000001', name: 'Roof 1', type: 'roof', direction: 'unknown', orientation_factor: '1.000', max_panels: 16, panels_per_row: 7 },
    { id: '5f000000-0000-0000-0000-000000000002', name: 'Roof 2', type: 'roof', direction: 'unknown', orientation_factor: '1.000', max_panels: 4, panels_per_row: 4 },
    { id: '5f000000-0000-0000-0000-000000000003', name: 'Carport', type: 'carport', direction: 'unknown', orientation_factor: '1.000', max_panels: 4, panels_per_row: 4 },
  ],
  items,
  prices: cat.PRICES.map((p: any) => ({
    catalog_item_id: idOf(p.itemId),
    price_php: String(p.unitPricePhp),
    price_date: p.priceDate,
    valid_until: p.validUntil ?? null,
    supplier_name: p.supplier,
    company_id: null,
  })),
  compatibility: [],
};
const body = {
  client_id: 'c0000000-0000-0000-0000-00000000000a',
  site_id: '5e000000-0000-0000-0000-000000000001',
  monthly_kwh: 1566,
  panel_id: 'tcl-615',
  battery_id: 'tianneng-16kwh',
  assumptions: { ...(engine.DEFAULT_ASSUMPTIONS as object), evil: 'x', ratePhpPerKwh: -5 },
};

Deno.test('rejects bad requests', () => {
  assert(typeof parseRequest(null) === 'string', 'null body');
  assert(typeof parseRequest({ ...body, client_id: 'nope' }) === 'string', 'bad uuid');
  assert(typeof parseRequest({ ...body, monthly_kwh: -1 }) === 'string', 'negative kWh');
});

Deno.test('drops unknown and out-of-range assumptions', () => {
  const r = parseRequest(body) as SaveRequest;
  assert(!('evil' in r.assumptions), 'unknown key kept');
  assert(r.assumptions.ratePhpPerKwh === (engine.DEFAULT_ASSUMPTIONS as any).ratePhpPerKwh, 'negative rate kept');
});

Deno.test('export mode: only zero or net-metering get through', () => {
  const ok = parseRequest({ ...body, assumptions: { ...(body.assumptions as object), exportMode: 'net-metering', exportCreditPhpPerKwh: 10.63 } }) as SaveRequest;
  assert(ok.assumptions.exportMode === 'net-metering' && ok.assumptions.exportCreditPhpPerKwh === 10.63, 'net metering dropped');
  const bad = parseRequest({ ...body, assumptions: { ...(body.assumptions as object), exportMode: 'sell-at-retail' } }) as SaveRequest;
  assert(bad.assumptions.exportMode === 'zero', 'unknown export mode kept');
  const old = parseRequest({ ...body, assumptions: { ratePhpPerKwh: 16 } }) as SaveRequest;
  assert(old.assumptions.exportMode === 'zero', 'missing export mode is not zero');
});

Deno.test('brownout loads: a cleaned list gets through, anything else keeps the default list', () => {
  const ok = parseRequest({ ...body, assumptions: { ...(body.assumptions as object), backupLoads: [{ name: 'Fridge', watts: 150, qty: 1, hoursPerDay: 10, on: true }, 'x'] } }) as SaveRequest;
  const loads = (ok.assumptions as any).backupLoads;
  assert(loads.length === 1 && loads[0].name === 'Fridge' && loads[0].on === true, 'brownout loads not cleaned');
  const none = parseRequest({ ...body, assumptions: { ratePhpPerKwh: 16, backupLoads: 'all' } }) as SaveRequest;
  assert(JSON.stringify((none.assumptions as any).backupLoads) === JSON.stringify((engine.DEFAULT_ASSUMPTIONS as any).backupLoads), 'default list missing');
});

Deno.test('appliance list: the server re-derives monthly kWh, night share and brownout loads from the list', () => {
  const loadList = (engine as any).starterLoadList();
  const r = parseRequest({ ...body, monthly_kwh: 9999, assumptions: { ...(body.assumptions as object), usageSource: 'appliances', loadList: [...loadList, 'junk'] } }) as SaveRequest;
  assert(r.monthlyKwh === 349.3, `monthly kWh ${r.monthlyKwh}`);
  assert((r.assumptions as any).nightShare === 0.715, 'night share not from the list');
  assert((r.assumptions as any).loadList.length === 11, 'list not cleaned');
  const backup = (r.assumptions as any).backupLoads.filter((x: any) => x.on).map((x: any) => x.name);
  assert(backup.length === 6 && !backup.some((n: string) => n.startsWith('Aircon')), 'brownout loads not from the list');
  // Bill mode keeps the browser's figure even with a list stored.
  const bill = parseRequest({ ...body, assumptions: { ...(body.assumptions as object), usageSource: 'hack', loadList } }) as SaveRequest;
  assert(bill.monthlyKwh === (body as any).monthly_kwh && (bill.assumptions as any).usageSource === 'bill', 'bill mode changed');
});

Deno.test('database rows give the same designs as the engine fixture', () => {
  const b = designBundle(parseRequest(body) as SaveRequest, rows);
  assert(typeof b !== 'string', String(b));
  assert(JSON.stringify(b.designs.map((d) => d.checks)) === JSON.stringify(fixture.designs.map((d: any) => d.checks)), 'checks differ');
  assert(JSON.stringify(b.designs.map((d) => d.strings)) === JSON.stringify(fixture.designs.map((d: any) => d.strings)), 'strings differ');
  assert(JSON.stringify(b.designs.map((d) => d.bom_lines)) === JSON.stringify(fixture.designs.map((d: any) => d.bom_lines)), 'BOM differs');
});

Deno.test('a compatibility row clears BATTERY_COMPAT', () => {
  const b = designBundle(parseRequest(body) as SaveRequest, { ...rows, compatibility: [{ inverter_id: idOf('goodwe-gw12k-es-c10'), battery_id: idOf('tianneng-16kwh') }] });
  assert(typeof b !== 'string', String(b));
  for (const d of b.designs) {
    const c = (d.checks as any[]).find((x) => x.check_code === 'BATTERY_COMPAT');
    assert(c.status === 'pass', `${d.option_label} still ${c.status}`);
  }
});

Deno.test('unknown panel is refused', () => {
  assert(designBundle({ ...(parseRequest(body) as SaveRequest), panelId: 'no-such-panel' }, rows) === 'Unknown panel', 'accepted');
});

Deno.test('a fixed inverter is used and stored; an unknown one is refused', () => {
  const req = parseRequest({ ...body, inverter_id: 'goodwe-gw12k-et', panel_auto: true }) as SaveRequest;
  assert(req.inverterId === 'goodwe-gw12k-et' && req.auto.panel && !req.auto.battery, 'not parsed');
  const b = designBundle(req, rows);
  assert(typeof b !== 'string', String(b));
  for (const d of b.designs) {
    const c = (d.checks as any[]).find((x) => x.check_code === 'PHASE');
    assert(c?.status === 'fail', `${d.option_label} PHASE ${c?.status}`);
  }
  assert(designBundle({ ...req, inverterId: 'no-such-inverter' }, rows) === 'Unknown inverter', 'accepted');
});

Deno.test('the cheapest supplier per item is used; mounting as one set; a company price wins', () => {
  const rail = idOf('goomax-rail-2400');
  const cheaper = [
    ...rows.prices,
    ...['goomax-rail-2400', 'goomax-lfoot-tek75', 'goomax-mid-30', 'goomax-end-30', 'goomax-splice', 'goomax-ground-lug', 'goomax-earth-clip'].map((k) => ({
      catalog_item_id: idOf(k), price_php: '1', price_date: '2026-11-30', valid_until: null, supplier_name: 'Other', company_id: null, description: `OTHER ${k}`,
    })),
    { catalog_item_id: idOf('leader-dc6-red-100m'), price_php: '99999', price_date: '2026-12-01', valid_until: null, supplier_name: 'Newer but dearer', company_id: null },
  ];
  const b = designBundle(parseRequest(body) as SaveRequest, { ...rows, prices: cheaper }) as any;
  assert(typeof b !== 'string', String(b));
  const lines = b.designs[1].bom_lines as any[];
  const railLine = lines.find((l) => String(l.description).startsWith('OTHER goomax-rail'));
  assert(railLine && Number(railLine.unit_price) === 1, 'cheaper rail not used');
  const dc6 = lines.find((l) => String(l.description).includes('6 mm² red'));
  assert(dc6 && Number(dc6.unit_price) === 6600, `dearer newer cable used: ${dc6?.unit_price}`);
  const own = designBundle(parseRequest(body) as SaveRequest, {
    ...rows,
    prices: [...cheaper, { catalog_item_id: rail, price_php: '700', price_date: '2026-01-01', valid_until: null, supplier_name: 'Our stock', company_id: 'co' }],
  }) as any;
  const ownRail = (own.designs[1].bom_lines as any[]).find((l) => Number(l.unit_price) === 700);
  assert(ownRail, 'company price ignored');
});

Deno.test('each option can have its own panel and battery (Good / Better / Best tiers, 2026-12-02)', () => {
  const req = parseRequest({
    ...body,
    option_equipment: {
      Good: { panel_id: 'tcl-615', battery_id: 'tianneng-5kwh', inverter_rule: 'cheapest', picked: { battery: true } },
      Better: { panel_id: 'tcl-615', battery_id: 'tianneng-16kwh', inverter_rule: 'evil' },
    },
  }) as SaveRequest;
  assert(req.optionEquipment.Better!.inverterRule === 'top', 'unknown rule falls back to top');
  const b = designBundle(req, rows);
  assert(typeof b !== 'string', String(b));
  const good = b.designs.find((d) => d.option_label === 'Good')!;
  assert(good.battery_key === 'tianneng-5kwh', 'Good keeps its own battery');
  assert(b.designs.find((d) => d.option_label === 'Best')!.battery_key === 'tianneng-16kwh', 'Best uses the shared battery');
  const unknown = designBundle({ ...req, optionEquipment: { Good: { panelId: 'nope', batteryId: 'tianneng-5kwh', inverterRule: 'top' } } }, rows);
  assert(unknown === 'Unknown panel for Good', 'unknown per-option panel is refused');
});

Deno.test('a Davao job is priced from suppliers serving its region; Manila only when nobody local has it (2026-12-04)', () => {
  const ncr = { supplier_island: 'luzon', supplier_regions: ['NCR'], supplier_nationwide: false };
  const davao = { supplier_island: 'mindanao', supplier_regions: ['XI'], supplier_nationwide: false };
  const panel = idOf('tcl-615');
  const base = rows.prices.map((p) => ({ ...p, ...ncr }));
  const local = { catalog_item_id: panel, price_php: '99999', price_date: '2026-12-01', valid_until: null, supplier_name: 'Davao Solar', company_id: null, ...davao };
  const b = designBundle(parseRequest(body) as SaveRequest, { ...rows, jobRegion: 'XI', prices: [...base, local] }) as any;
  const lines = b.designs[1].bom_lines as any[];
  const panelLine = lines.find((l) => Number(l.unit_price) === 99999);
  assert(panelLine, 'dearer local panel price not used for a Davao job');
  const manila = designBundle(parseRequest(body) as SaveRequest, { ...rows, jobRegion: 'NCR', prices: [...base, local] }) as any;
  assert(!(manila.designs[1].bom_lines as any[]).some((l) => Number(l.unit_price) === 99999), 'Davao price used for a Manila job');
});
