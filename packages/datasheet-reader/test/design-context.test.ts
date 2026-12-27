import { describe, expect, it, vi } from 'vitest';
import type Anthropic from '@anthropic-ai/sdk';
import {
  answerHelpQuestion,
  designContextText,
  helpPrompt,
  HELP_MODEL,
  loadDesignContext,
  MAX_CONTEXT_CHARS,
  roleGetsDesign,
  roleSeesMoney,
  type ContextDb,
  type ContextOption,
  type DesignContextInput,
} from '../src/index.ts';

const panel = { id: 'p1', type: 'panel', brand: 'JA Solar', model: 'JA Solar JAM66D45-630/LB 630 W', specs: { watts: 630, vocV: 49.6, vmpV: 41.4, iscA: 16.03, impA: 15.2, tempCoeffVocPct: -0.25 } };
const inverter = {
  id: 'i1',
  type: 'inverter',
  brand: 'Deye',
  model: 'SUN-6K-SG06LP1-EU',
  specs: { acKw: 6, phase: 'single', batteryClass: 'LV', mpptRangeV: [150, 425], maxDcV: 500, mpptCount: 2, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 12 },
};
const battery = { id: 'b1', type: 'battery', brand: 'Dyness', model: 'PowerBrick Plus', specs: { nominalV: 51.2, kwh: 16.07 } };

const option = (label: string, over: Partial<ContextOption> = {}): ContextOption => ({
  label,
  savedAt: '2026-12-04T03:10:00Z',
  assumptions: { ratePhpPerKwh: 13.47, rateDate: '2026-11', peakSunHours: 4.5, derating: 0.8, nightShare: 0.4, coldVocFactor: 1.02, exportMode: 'zero' },
  results: { production: { kWp: 7.56, monthlyKwh: 816 }, offset: 0.92, batteryKwh: 16.07, savings: { monthlySavingPhp: 9876.4, paybackYears: 4.2 }, bomTotalPhp: 412345 },
  inverter,
  battery,
  batteryCount: 1,
  arrays: [{ surface: 'Main roof (S)', panel, count: 12 }],
  strings: [
    { surface: 'Main roof (S)', mppt: 1, input: 1, series: 11, parallel: 1, voc: 556.5, isc: 16.03 },
    { surface: 'Main roof (S)', mppt: 2, input: 1, series: 1, parallel: 1, voc: 50.6, isc: 16.03 },
  ],
  checks: [
    { code: 'PHASE', status: 'pass', value: null, limit: null, message: 'Single-phase inverter on a single-phase home', overrideReason: null },
    { code: 'VOC_COLD_MPPT1', status: 'fail', value: '556.5 V', limit: '500 V', message: 'String on MPPT 1: cold Voc 556.5 V is above the inverter max 500 V', overrideReason: null },
    { code: 'VMP_HOT_MPPT2', status: 'warn', value: '35 V', limit: '165 V', message: 'String on MPPT 2 is below the MPPT range in the heat', overrideReason: 'Checked on site, will restring before install' },
  ],
  ...over,
});

const input = (over: Partial<DesignContextInput> = {}): DesignContextInput => ({
  clientName: 'Arlyn Santos',
  supplyPhase: 'single',
  unsaved: false,
  showMoney: true,
  options: [option('Good'), option('Better'), option('Best')],
  ...over,
});

describe('open client design summary', () => {
  it('a red check shows its value, limit, the string and how to fix it', () => {
    const t = designContextText(input());
    expect(t).toContain('Check VOC_COLD_MPPT1 RED');
    expect(t).toContain('value 556.5 V | limit 500 V');
    expect(t).toContain('MPPT1 input 1: 11 panels on Main roof (S) cold Voc 556.5 V');
    expect(t).toContain('MPPT range 150–425 V');
    expect(t).toContain('max DC 500 V');
    expect(t).toMatch(/Check notes:\nVOC_COLD_MPPT1: The highest voltage .* Fix: Use fewer panels per string\./);
    expect(t).toContain('overridden by an engineer: "Checked on site');
    expect(t).toContain('Green checks: PHASE');
  });
  it('repeated options are written once', () => {
    const t = designContextText(input());
    expect(t.match(/Check VOC_COLD_MPPT1 RED/g)).toHaveLength(1);
    expect(t).toContain('== Better == same equipment, strings and checks as Good.');
  });
  it('owner, engineer and sales see pesos; crew never do', () => {
    expect(designContextText(input())).toContain('saves ₱9,876/month');
    expect(designContextText(input())).toContain('materials ₱412,345');
    const crew = designContextText(input({ showMoney: false }));
    expect(crew).not.toMatch(/412,345|9,876|payback/);
    expect(crew).toContain('Pesos are hidden');
    // The Meralco rate is a public assumption, not a company price.
    expect(crew).toContain('rate ₱13.47/kWh');
  });
  it('says when the screen has unsaved changes, or nothing is saved yet', () => {
    expect(designContextText(input({ unsaved: true }))).toContain('not saved yet');
    expect(designContextText(input({ options: [] }))).toContain('No saved design yet');
  });
  it('stays short', () => {
    const many = Array.from({ length: 40 }, (_, i) => ({ code: `X${i}`, status: 'fail', value: 'v'.repeat(50), limit: 'l', message: 'm'.repeat(300), overrideReason: null }));
    const t = designContextText(input({ options: [option('Good', { checks: many }), option('Better', { checks: many, batteryCount: 2 })] }));
    expect(t.length).toBeLessThanOrEqual(MAX_CONTEXT_CHARS);
    expect(t.length).toBeLessThan(designContextText(input()).length * 10);
  });
  it('only installer staff get a summary', () => {
    for (const r of ['owner', 'engineer', 'sales', 'crew']) expect(roleGetsDesign(r)).toBe(true);
    for (const r of ['supplier', 'client', null, undefined, '']) expect(roleGetsDesign(r)).toBe(false);
    expect(roleSeesMoney('crew')).toBe(false);
    expect(roleSeesMoney('sales')).toBe(true);
  });
});

/** A tiny stand-in for the Supabase query builder: records filters, returns the table rows that match. */
function fakeDb(tables: Record<string, Record<string, unknown>[]>, opts: { rpc?: boolean } = { rpc: true }) {
  const calls: { table: string; filters: [string, string, unknown][] }[] = [];
  const db: ContextDb = {
    ...(opts.rpc
      ? {
          // client_designs(p_client_id): this company's designs of that client (crew: pesos already taken out).
          rpc(fn: string, args: Record<string, unknown>) {
            const q = db.from(`rpc:${fn}`);
            return q.eq('client_id', args.p_client_id);
          },
        }
      : {}),
    from(table: string) {
      const call = { table, filters: [] as [string, string, unknown][] };
      calls.push(call);
      let rows = [...(tables[table.startsWith('rpc:client_designs') ? 'designs' : table] ?? [])];
      const q = {
        select: () => q,
        eq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] === v)), call.filters.push(['eq', k, v]), q),
        neq: (k: string, v: unknown) => ((rows = rows.filter((r) => r[k] !== v)), q),
        in: (k: string, v: unknown[]) => ((rows = rows.filter((r) => v.includes(r[k]))), call.filters.push(['in', k, v]), q),
        order: (k: string, o?: { ascending?: boolean }) => ((rows = rows.sort((a, b) => (String(a[k]) < String(b[k]) ? -1 : 1) * (o?.ascending === false ? -1 : 1))), q),
        limit: (nn: number) => ((rows = rows.slice(0, nn)), q),
        maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
        then: (res: (x: unknown) => unknown) => res({ data: rows, error: null }),
      };
      return q;
    },
  };
  return { db, calls };
}

describe('fuse, breaker and wire sizes', () => {
  const jinko = { id: 'p2', type: 'panel', brand: 'Jinko Solar', model: 'JKM650N-66QL6-BDV', specs: { watts: 650, vocV: 50.26, iscA: 15.98, maxSeriesFuseA: 35 } };
  const check = (code: string, status: string, value: string) => ({ code, status, value, limit: null, message: '', overrideReason: null });
  const sized = (over: Partial<ContextOption> = {}) =>
    option('Good', {
      arrays: [{ surface: 'Roof', panel: jinko, count: 17 }],
      checks: [
        check('PV06_STRING_FUSE_MPPT1', 'pass', '24.9'),
        check('AC01_AC_BREAKER', 'pass', '100'),
        check('AC02_AC_CONDUCTOR', 'pass', '30 mm² (100 A)'),
        check('BT01_BATTERY_CABLE', 'pass', '95 mm² (298 A)'),
        check('BT02_BATTERY_OCPD', 'warn', '250 A DC MCCB / 250 A class T per battery'),
      ],
      ...over,
    });
  const text = (over: Partial<ContextOption> = {}) => designContextText(input({ options: [sized(over)] }));

  it('gives the fuse and PV wire of the design', () => {
    expect(text()).toContain('25 A gPV fuse, 1000 V DC, on + and on − of every string (1.56 × Isc 15.98 A = 24.9 A; panel max series fuse 35 A)');
    expect(text()).toContain('PV wire: 6 mm² PV1-F');
  });
  it('gives the AC and battery sizes from the saved checks, with their earth wires', () => {
    expect(text()).toContain('AC: 100 A breakers (solar feed, bypass feed, load-out), THHN wire 30 mm² (100 A), earth wire 8 mm² green');
    expect(text()).toContain('Battery circuit: 250 A DC MCCB / 250 A class T per battery, cable 95 mm² (298 A), earth wire 22 mm² green');
  });
  it('never offers a fuse above the panel maximum, and says when the maximum is not on file', () => {
    const withMax = (maxSeriesFuseA?: number) => text({ arrays: [{ surface: 'Roof', panel: { ...jinko, specs: { iscA: 15.98, ...(maxSeriesFuseA ? { maxSeriesFuseA } : {}) } }, count: 17 }] });
    expect(withMax(20)).toContain('no standard gPV fuse size fits');
    expect(withMax(20)).not.toContain('25 A gPV');
    expect(withMax()).toContain('not on file, confirm on the datasheet');
  });
  it('leaves out what an older save does not have', () => {
    const t = text({ checks: [], battery: null, batteryCount: 0 });
    expect(t).not.toContain('AC: ');
    expect(t).not.toContain('Battery circuit');
  });
  it('three different options with every size still fit under the cap', () => {
    const t = designContextText(input({ options: ['Good', 'Better', 'Best'].map((label, i) => ({ ...sized(), label, batteryCount: i + 1 })) }));
    expect(t).not.toContain('summary cut');
  });
});

describe('loading the open client design', () => {
  const tables = {
    clients: [{ id: 'c1', name: 'Arlyn', supply_phase: 'single' }],
    sites: [{ id: 's1', client_id: 'c1', created_at: '2026-11-01' }],
    designs: [
      { id: 'd-old', client_id: 'c1', site_id: 's1', status: 'draft', option_label: 'Better', created_at: '2026-12-01', assumptions: {}, results: null, inverter_id: 'i1', battery_id: 'b1', battery_count: 1 },
      { id: 'd-b', client_id: 'c1', site_id: 's1', status: 'draft', option_label: 'Better', created_at: '2026-12-04', assumptions: {}, results: null, inverter_id: 'i1', battery_id: 'b1', battery_count: 1 },
      { id: 'd-g', client_id: 'c1', site_id: 's1', status: 'checked', option_label: 'Good', created_at: '2026-12-04', assumptions: {}, results: null, inverter_id: 'i1', battery_id: null, battery_count: 0 },
      { id: 'd-x', client_id: 'c1', site_id: 's1', status: 'archived', option_label: 'Best', created_at: '2026-12-05', assumptions: {}, results: null, inverter_id: 'i1', battery_id: 'b1', battery_count: 2 },
    ],
    design_checks: [
      { design_id: 'd-b', check_code: 'VOC_COLD_MPPT1', status: 'fail', value: '556.5 V', limit: '500 V', message: 'too high', override_reason: null },
      { design_id: 'd-old', check_code: 'OLD', status: 'fail', value: null, limit: null, message: 'old', override_reason: null },
    ],
    design_strings: [
      { design_id: 'd-b', surface_id: 'r1', mppt: 2, input: 1, series_count: 6, parallel_count: 1, voc: '303.6', isc: '16.03' },
      { design_id: 'd-b', surface_id: 'r1', mppt: 1, input: 1, series_count: 11, parallel_count: 1, voc: '556.5', isc: '16.03' },
    ],
    design_arrays: [{ design_id: 'd-b', surface_id: 'r1', panel_id: 'p1', count: 17 }],
    surfaces: [{ id: 'r1', name: 'Main roof', direction: 'S' }],
    catalog_items: [panel, inverter, battery],
  };

  it('a client the database does not return (another company) gives no summary', async () => {
    const { db } = fakeDb({ ...tables, clients: [] });
    expect(await loadDesignContext(db, 'c1', { showMoney: true, unsaved: false })).toBeNull();
  });
  it('reads the latest saved design per option, Good to Best, without archived ones', async () => {
    const { db, calls } = fakeDb(tables);
    const ctx = (await loadDesignContext(db, 'c1', { showMoney: false, unsaved: true }))!;
    expect(ctx.options.map((o) => o.label)).toEqual(['Good', 'Better']);
    const better = ctx.options[1]!;
    expect(better.checks.map((c) => c.code)).toEqual(['VOC_COLD_MPPT1']);
    expect(better.strings.map((s) => [s.mppt, s.series, s.voc])).toEqual([[1, 11, 556.5], [2, 6, 303.6]]);
    expect(better.arrays[0]).toMatchObject({ surface: 'Main roof (S)', count: 17 });
    expect(better.battery?.model).toBe('PowerBrick Plus');
    expect(ctx.options[0]!.battery).toBeNull();
    expect(ctx).toMatchObject({ unsaved: true, showMoney: false });
    // Never reads price tables.
    expect(calls.map((c) => c.table)).not.toEqual(expect.arrayContaining(['bom_lines']));
    for (const t of ['bom_lines', 'quotes', 'supplier_prices', 'latest_prices', 'proposals']) expect(calls.some((c) => c.table === t)).toBe(false);
  });
  it('reads designs through client_designs, never the designs table', async () => {
    const { db, calls } = fakeDb(tables);
    await loadDesignContext(db, 'c1', { showMoney: false, unsaved: false });
    expect(calls.some((c) => c.table === 'rpc:client_designs')).toBe(true);
    expect(calls.some((c) => c.table === 'designs')).toBe(false);
  });
  it('falls back to the designs table before migration 66', async () => {
    const { db, calls } = fakeDb(tables, { rpc: false });
    const ctx = (await loadDesignContext(db, 'c1', { showMoney: true, unsaved: false }))!;
    expect(ctx.options.map((o) => o.label)).toEqual(['Good', 'Better']);
    expect(calls.some((c) => c.table === 'designs')).toBe(true);
  });
  it('a client with nothing saved yet', async () => {
    const { db } = fakeDb({ ...tables, designs: [] });
    const ctx = await loadDesignContext(db, 'c1', { showMoney: true, unsaved: false });
    expect(ctx?.options).toEqual([]);
    expect(designContextText(ctx!)).toContain('No saved design yet');
  });
});

describe('the question carries the design', () => {
  it('the design block goes before the question, and only when given', async () => {
    expect(helpPrompt('Why is my string check red?', 'Safety checks', 'engineer', 'Client open on screen: X')).toMatch(
      /<open_client_design>\nClient open on screen: X\n<\/open_client_design>\n\n<question>/,
    );
    expect(helpPrompt('How?', null, null)).not.toContain('open_client_design');
    const parse = vi.fn().mockResolvedValue({ stop_reason: 'end_turn', model: HELP_MODEL, usage: { input_tokens: 900, output_tokens: 80 }, parsed_output: { answer: 'MPPT 1 has 11 panels.', covered_by_guide: true } });
    const client = { beta: { messages: { parse } } } as unknown as Anthropic;
    await answerHelpQuestion(client, { question: 'Why is my string check red?', page: 'Safety checks', role: 'engineer', design: designContextText(input()) });
    const req = parse.mock.calls[0]![0];
    expect(req.messages.at(-1).content).toContain('Check VOC_COLD_MPPT1 RED');
    // The design is in the question, not the cached system prompt, so the guide cache still hits for everyone.
    expect(req.system[0].text).not.toContain('VOC_COLD_MPPT1 RED');
    expect(req.system[0].text).toContain('<open_client_design>');
  });
});
