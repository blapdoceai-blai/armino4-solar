import { describe, expect, it } from 'vitest';
import { monitoringLink } from '../src/cloud/portal';
import { newPortalToken, portalToken, portalUrl, portalViews, sameSummary, type PortalData, type PortalSummary } from '../src/portal/view';
import { proposalToken } from '../src/proposal/view';

const T = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';

const summary: PortalSummary = {
  systemText: '24 × TCL 615 W · Deye SUN-12K · 2 × Dyness 5.12 kWh',
  kWp: 14.76,
  hasBattery: true,
  installedOption: 'Better',
  backup: null,
  monthlySavingPhp: 9800,
  warranties: [
    { code: 'panels', label: 'Solar panels', product: '24 × TCL 615 W', serials: null, startOn: null, productYears: 12, performanceYears: 30, registeredOn: null, notes: null },
    { code: 'inverter', label: 'Inverter', product: 'Deye SUN-12K', serials: null, startOn: null, productYears: 5, performanceYears: null, registeredOn: null, notes: null },
    { code: 'workmanship', label: 'Workmanship (installer)', product: null, serials: null, startOn: null, productYears: null, performanceYears: null, registeredOn: null, notes: null },
  ],
};

const data = (over: Partial<PortalData> = {}): PortalData => ({
  today: '2027-06-20',
  company: { name: 'Sunny Installers', address: null, contact: '0917 000 0000' },
  client: { name: 'Ana Cruz', address: 'Quezon City' },
  supportContact: null,
  welcomeNote: null,
  monitoring: null,
  allowTickets: true,
  summary,
  commissionedOn: '2027-01-10',
  installedOption: 'Better',
  warranties: [],
  tasks: [],
  visits: [],
  tickets: [],
  photos: [],
  proposals: [],
  ...over,
});

describe('client portal link', () => {
  it('finds the token in /c/<token> or ?portal=, and does not clash with proposals', () => {
    expect(portalToken(`/c/${T}`)).toBe(T);
    expect(portalToken(`/c/${T}/`)).toBe(T);
    expect(portalToken('/', `?portal=${T}`)).toBe(T);
    expect(portalToken('/c/short')).toBeNull();
    expect(portalToken(`/p/${T}`)).toBeNull();
    expect(proposalToken(`/c/${T}`)).toBeNull();
    expect(portalUrl('https://armino4-solar.pages.dev/', T)).toBe(`https://armino4-solar.pages.dev/c/${T}`);
  });

  it('makes long random tokens the database accepts', () => {
    const a = newPortalToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newPortalToken()).not.toBe(a);
  });

  it('accepts only https monitoring links, adding https:// when left out', () => {
    expect(monitoringLink('home.solarmanpv.com')).toBe('https://home.solarmanpv.com');
    expect(monitoringLink(' https://semsportal.com/x ')).toBe('https://semsportal.com/x');
    expect(monitoringLink('')).toBeNull();
    expect(monitoringLink('http://x.com')).toBe('bad');
    expect(monitoringLink('javascript:alert(1)')).toBe('bad');
  });

  it('saved warranties win over the suggestions; dates run from commissioning', () => {
    const v = portalViews(
      data({ warranties: [{ code: 'workmanship', label: 'Workmanship (installer)', product: 'Installation', serials: null, startOn: null, productYears: 2, performanceYears: null, registeredOn: null, notes: null }] }),
    );
    expect(v.warranties.map((w) => w.w.code)).toEqual(['panels', 'inverter', 'workmanship']);
    expect(v.warranties[0]!.productEnd).toBe('2039-01-10');
    expect(v.warranties[2]!.productEnd).toBe('2029-01-10');
    expect(v.warranties[2]!.status).toBe('active');
  });

  it('maintenance comes due from commissioning or the last visit; switched-off tasks are hidden', () => {
    const v = portalViews(
      data({
        tasks: [{ code: 'monitoring_review', everyMonths: 3, enabled: false, notes: null }],
        visits: [{ id: '1', taskCode: 'panel_cleaning', doneOn: '2027-01-05', doneBy: null, notes: null }],
        today: '2027-06-25',
      }),
    );
    expect(v.tasks.some((t) => t.def.code === 'monitoring_review')).toBe(false);
    const cleaning = v.tasks.find((t) => t.def.code === 'panel_cleaning')!;
    expect(cleaning.nextDue).toBe('2027-07-05');
    expect(cleaning.status).toBe('due_soon');
    expect(v.notices.some((n) => n.startsWith('Panel cleaning is due in 10 days'))).toBe(true);
    expect(v.nextTask?.def.code).toBe('panel_cleaning');
  });

  it('before commissioning there is no plan and warranties wait', () => {
    const v = portalViews(data({ commissionedOn: null }));
    expect(v.tasks).toEqual([]);
    expect(v.warranties.every((w) => w.status === 'no_start')).toBe(true);
  });

  it('compares summaries regardless of key order (Postgres jsonb reorders keys)', () => {
    const reordered = JSON.parse(JSON.stringify({ warranties: summary.warranties, kWp: summary.kWp, ...summary }));
    expect(sameSummary(reordered, summary)).toBe(true);
    expect(sameSummary({ ...summary, kWp: 10 }, summary)).toBe(false);
    expect(sameSummary({}, summary)).toBe(false);
  });
});
