import { describe, expect, it } from 'vitest';
import {
  computeProject,
  defaultNetMeteringForm,
  MERALCO_NM_FORMS,
  netMeteringPackHtml,
  netMeteringSystem,
  netMeteringWarnings,
  PEE_DISCLAIMER,
  type NetMeteringPackInput,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const best = computeProject(REV_B_INPUT).options.find((o) => o.option.label === 'Best')!;
const form = defaultNetMeteringForm({
  customerName: 'Juan dela Cruz',
  can: '1234567890',
  serviceId: '987654',
  serviceAddress: '12 Sampaguita St, Quezon City',
  contact: '0917 000 0000',
  email: 'juan@example.com',
  installStart: '2026-12-10',
  installEnd: '2026-12-12',
  repName: 'Ana Santos',
  repPosition: 'Project engineer',
  repIdType: 'PRC ID',
  repIdNo: '0123456',
});
const input = (over: Partial<NetMeteringPackInput> = {}): NetMeteringPackInput => ({
  form,
  option: best.option,
  surfaces: REV_B_INPUT.surfaces,
  supplyPhase: 'single',
  exportMode: 'net-metering',
  blockingChecks: 0,
  installer: { name: 'Test Installer', address: 'Pasig City', contact: '0917 111 1111' },
  drawings: { revision: 'A', date: '2026-12-02' },
  today: '2026-12-02',
  ...over,
});
const text = (html: string) => html.replace(/<style[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ');

describe('Meralco net-metering pack for the Rev B design', () => {
  const sys = netMeteringSystem(best.option, 'single');

  it('fills section III of Meralco’s form from the design', () => {
    expect(sys.panel.count).toBe(best.option.production.panels);
    expect(sys.panel.kWp).toBeCloseTo((best.option.production.panels * best.option.panel.watts) / 1000, 2);
    expect(sys.inverter).toMatchObject({ units: 1, frequencyHz: 60, ratedVoltageV: '230', phase: 'Single phase', totalAcKw: best.option.inverter.acKw });
    expect(sys.battery?.parallelStrings).toBe(best.option.batteryCount);
    expect(sys.battery?.totalKwh).toBeCloseTo(best.option.batteryKwh, 2);
    expect(sys.annualKwh).toBe(Math.round(best.option.production.dailyKwh * 365));
  });

  it('prints four A4 sheets with titles, page numbers and the PEE disclaimer', () => {
    const html = netMeteringPackHtml(input());
    expect(html).toContain('size: A4 portrait');
    expect(html).toContain('background: #fff');
    const t = text(html);
    for (let k = 1; k <= 4; k++) expect(t).toContain(`Page ${k} of 4`);
    expect(t.split(PEE_DISCLAIMER).length - 1).toBe(4);
    for (const title of ['Meralco net-metering application pack', 'Application form data', 'Technical summary', 'Authorization Letter']) expect(t).toContain(title);
  });

  it('carries the client’s entries and the equipment onto the form data', () => {
    const t = text(netMeteringPackHtml(input()));
    expect(t).toContain('Juan dela Cruz');
    expect(t).toContain('1234567890');
    expect(t).toContain('10/12/2026');
    expect(t).toContain(best.option.inverter.model);
    expect(t).toContain(best.option.battery.model);
    expect(t).toContain('Ana Santos');
    expect(t).toContain('Test Installer');
    expect(t).toContain('June 2026');
  });

  it('follows Meralco’s checklist and keeps the as-built set on file only', () => {
    const t = text(netMeteringPackHtml(input()));
    expect(t).not.toContain('Where doc 05 and Meralco differ');
    expect(t).toContain('Keep on file (not filed with Meralco): as-built single-line diagram');
    expect(t).toContain('ERC Certificate of Compliance fee, ₱1,500');
    expect(t).toContain('blended generation cost');
  });

  it('escapes typed text', () => {
    const html = netMeteringPackHtml(input({ form: { ...form, customerName: '<script>x</script>' } }));
    expect(html).not.toContain('<script>x');
  });

  it('warns about zero export, red checks, blanks and a small transformer', () => {
    const w = (o: Parameters<typeof netMeteringWarnings>[2], f = form) => netMeteringWarnings(sys, f, o).map((x) => x.text).join(' | ');
    expect(w({ blockingChecks: 0, exportMode: 'net-metering' })).not.toMatch(/blank|zero export|safety/);
    expect(w({ blockingChecks: 0, exportMode: 'zero' })).toMatch(/zero export/);
    expect(w({ blockingChecks: 2, exportMode: 'net-metering' })).toMatch(/2 safety check/);
    expect(w({ blockingChecks: 0, exportMode: 'net-metering' }, { ...form, can: '' })).toMatch(/CAN/);
    expect(w({ blockingChecks: 0, exportMode: 'net-metering' }, { ...form, transformerKva: 10 })).toMatch(/10 kVA transformer is 7 kW/);
  });

  it('says no letter is needed when the customer files in person', () => {
    const t = text(netMeteringPackHtml(input({ form: { ...form, useRepresentative: false } })));
    expect(t).toContain('Not needed: the customer files the application in person.');
  });

  it('links the June 2026 Meralco forms', () => {
    expect(MERALCO_NM_FORMS.map((x) => x.version)).toEqual(['June 2026', 'June 2026', 'June 2026']);
    MERALCO_NM_FORMS.forEach((x) => expect(x.url).toMatch(/^https:\/\/www\.meralco\.com\.ph\//));
  });
});
