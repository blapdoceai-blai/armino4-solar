import { describe, expect, it } from 'vitest';
import { compute } from '../src/compute';
import { referenceProject } from '../src/state';
import {
  addMonths,
  addYears,
  afterSalesRecordHtml,
  alerts,
  companyAlerts,
  datasheetWarranty,
  mergeWarranties,
  nextTicket,
  suggestedWarranties,
  taskViews,
  warrantyView,
  yearsFromText,
  type TicketRecord,
  type WarrantyRecord,
} from '../src/aftersales';

const p = referenceProject();
const c = compute(p);
const v = c.options.find((o) => o.option.label === 'Better')!;
const ctx = { panel: c.eq.panel, panels: v.option.production.panels, inverter: v.option.inverter, battery: c.eq.battery, batteryCount: v.option.batteryCount };

const ticket = (x: Partial<TicketRecord> = {}): TicketRecord => ({
  id: 't1',
  title: 'No power',
  category: 'no_power',
  priority: 'normal',
  status: 'open',
  description: null,
  reportedOn: '2027-03-01',
  reportedBy: null,
  visitOn: null,
  assignedTo: null,
  warrantyCode: null,
  resolution: null,
  resolvedOn: null,
  costPhp: null,
  chargeable: false,
  ...x,
});

describe('dates', () => {
  it('adds months and years, clamping to the end of a shorter month', () => {
    expect(addMonths('2026-12-08', 6)).toBe('2027-06-08');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addYears('2028-02-29', 1)).toBe('2029-02-28');
    expect(addYears('2026-12-08', 12)).toBe('2038-12-08');
  });
});

describe('warranties', () => {
  it('reads years from the quote text', () => {
    expect(yearsFromText('12 years product, 30 years output')).toEqual({ first: 12, second: 30 });
    expect(yearsFromText('2 years on installation')).toEqual({ first: 2, second: null });
    expect(yearsFromText('Per manufacturer')).toEqual({ first: null, second: null });
  });
  it('suggests panels, inverter, battery and workmanship from the installed design', () => {
    const ws = suggestedWarranties(ctx);
    expect(ws.map((w) => w.code)).toEqual(v.option.batteryCount > 0 ? ['panels', 'inverter', 'battery', 'workmanship'] : ['panels', 'inverter', 'workmanship']);
    expect(ws[0]!.product).toContain(`${v.option.production.panels} ×`);
    expect(ws.every((w) => w.unsaved)).toBe(true);
    expect(suggestedWarranties({ ...ctx, batteryCount: 0 }).some((w) => w.code === 'battery')).toBe(false);
  });
  it('quote text wins over the datasheet; datasheet years fill in when the quote is blank', () => {
    const jinko = { ...ctx, panel: { ...ctx.panel, brand: 'JinKo' } };
    const fromSheet = suggestedWarranties(jinko)[0]!;
    expect([fromSheet.productYears, fromSheet.performanceYears]).toEqual([12, 30]);
    expect(fromSheet.notes).toContain('datasheet');
    const fromQuote = suggestedWarranties({ ...jinko, quote: { panels: '15 years product, 30 years output', workmanship: '2 years' } });
    expect(fromQuote[0]!.productYears).toBe(15);
    expect(fromQuote.find((w) => w.code === 'workmanship')!.productYears).toBe(2);
    expect(datasheetWarranty('inverter', 'deye')?.productYears).toBe(5);
    expect(datasheetWarranty('panels', 'Unknown Brand')).toBeNull();
  });
  it('the battery warranty comes from the catalog when the quote is blank', () => {
    const b = suggestedWarranties({ ...ctx, battery: { ...ctx.battery, warrantyYears: 10 }, batteryCount: 1 }).find((w) => w.code === 'battery')!;
    expect(b.productYears).toBe(10);
  });
  it('saved rows replace the suggestions and extra items are kept', () => {
    const sug = suggestedWarranties(ctx);
    const saved: WarrantyRecord[] = [
      { ...sug[0]!, productYears: 25, unsaved: false },
      { code: 'other_1', label: 'Mounting', product: 'Rails', serials: null, startOn: null, productYears: 10, performanceYears: null, registeredOn: null, notes: null },
    ];
    const m = mergeWarranties(saved, sug);
    expect(m[0]!.productYears).toBe(25);
    expect(m.at(-1)!.code).toBe('other_1');
    expect(m.length).toBe(sug.length + 1);
  });
  it('starts on commissioning, warns 90 days before the end, and shows expired', () => {
    const w = { ...suggestedWarranties(ctx)[0]!, productYears: 12 };
    expect(warrantyView(w, null, '2027-01-01').status).toBe('no_start');
    expect(warrantyView({ ...w, productYears: null }, '2026-12-08', '2027-01-01').status).toBe('no_years');
    const ok = warrantyView(w, '2026-12-08', '2027-01-01');
    expect([ok.status, ok.start, ok.productEnd]).toEqual(['active', '2026-12-08', '2038-12-08']);
    expect(warrantyView(w, '2026-12-08', '2038-10-01').status).toBe('ending');
    expect(warrantyView(w, '2026-12-08', '2038-12-09').status).toBe('expired');
    expect(warrantyView({ ...w, startOn: '2027-01-15' }, '2026-12-08', '2027-02-01').productEnd).toBe('2039-01-15');
  });
});

describe('maintenance', () => {
  it('first visit falls due one interval after commissioning, then after each visit', () => {
    const before = taskViews([], [], true, null, '2027-01-01');
    expect(before.every((t) => t.status === 'no_start')).toBe(true);
    const ts = taskViews([], [], true, '2026-12-08', '2027-06-01');
    const clean = ts.find((t) => t.def.code === 'panel_cleaning')!;
    expect([clean.nextDue, clean.status]).toEqual(['2027-06-08', 'due_soon']);
    const after = taskViews([], [{ id: 'v1', taskCode: 'panel_cleaning', doneOn: '2027-06-05', doneBy: 'Jun', notes: null }], true, '2026-12-08', '2027-06-10');
    expect(after.find((t) => t.def.code === 'panel_cleaning')!.nextDue).toBe('2027-12-05');
    const late = taskViews([{ code: 'panel_cleaning', everyMonths: 3, enabled: true, notes: null }], [], true, '2026-12-08', '2027-04-01');
    expect(late.find((t) => t.def.code === 'panel_cleaning')!.status).toBe('overdue');
    const off = taskViews([{ code: 'panel_cleaning', everyMonths: 3, enabled: false, notes: null }], [], true, '2026-12-08', '2027-04-01');
    expect(off.find((t) => t.def.code === 'panel_cleaning')!.status).toBe('off');
  });
});

describe('tickets and alerts', () => {
  it('resolving stamps the date, reopening clears it, a visit date schedules an open ticket', () => {
    const t = ticket();
    expect(nextTicket(t, { status: 'resolved' }, '2027-03-04').resolvedOn).toBe('2027-03-04');
    expect(nextTicket({ ...t, status: 'resolved', resolvedOn: '2027-03-04' }, { status: 'in_progress' }, '2027-03-05').resolvedOn).toBeNull();
    expect(nextTicket(t, { visitOn: '2027-03-03' }, '2027-03-02').status).toBe('scheduled');
  });
  it('raises urgent tickets, overdue maintenance and warranties ending soon', () => {
    const ws = [warrantyView({ ...suggestedWarranties(ctx)[1]!, productYears: 5 }, '2026-12-08', '2031-10-01')];
    const ts = taskViews([], [], true, '2026-12-08', '2031-10-01');
    const a = alerts(ws, ts, [ticket({ priority: 'urgent' }), ticket({ id: 't2', status: 'closed', resolvedOn: '2027-03-02' })], '2031-10-01');
    expect(a.some((x) => x.kind === 'ticket' && x.level === 'fail')).toBe(true);
    expect(a.filter((x) => x.kind === 'ticket').length).toBe(1);
    expect(a.some((x) => x.kind === 'maintenance' && x.level === 'fail')).toBe(true);
    expect(a.some((x) => x.kind === 'warranty' && x.text.includes('ends in 68 days (2031-12-08)'))).toBe(true);
  });
  it('company alerts list only clients with something due, worst first', () => {
    const base = { warranties: [], tasks: [], visits: [], tickets: [], hasBattery: false };
    const out = companyAlerts(
      {
        quiet: { ...base, commissionedOn: null },
        due: { ...base, commissionedOn: '2026-12-08' },
        urgent: { ...base, commissionedOn: null, tickets: [ticket({ priority: 'urgent' })] },
      },
      new Date('2027-03-01T03:00:00Z'),
    );
    expect(out.map((x) => x.clientId)).toEqual(['urgent', 'due']);
  });
});

describe('after-sales record', () => {
  it('prints warranties, the plan, visits and tickets on A4 with page numbers', () => {
    const ws = suggestedWarranties(ctx).map((w) => warrantyView({ ...w, productYears: w.productYears ?? 5, serials: 'SN-001\nSN-002' }, '2026-12-08', '2027-07-01'));
    const html = afterSalesRecordHtml({
      clientName: 'Billy <Residence>',
      siteAddress: 'Quezon City',
      companyName: 'Installer',
      systemText: '24 panels',
      commissionedOn: '2026-12-08',
      warranties: ws,
      tasks: taskViews([], [{ id: 'v1', taskCode: 'panel_cleaning', doneOn: '2027-06-05', doneBy: 'Jun', notes: 'Bird droppings' }], true, '2026-12-08', '2027-07-01'),
      tickets: [ticket({ status: 'resolved', resolvedOn: '2027-03-03', resolution: 'Replaced SPD', costPhp: 1500, chargeable: false })],
      printedOn: '2027-07-01',
      photos: [],
    });
    expect(html).toContain('size: A4 portrait');
    expect(html).toContain('counter(pages)');
    expect(html).toContain('Billy &lt;Residence&gt;');
    expect(html).toContain('SN-001<br>SN-002');
    expect(html).toContain('Bird droppings');
    expect(html).toContain('Replaced SPD');
    expect(html).toContain('₱1,500.00, no charge');
  });
});
