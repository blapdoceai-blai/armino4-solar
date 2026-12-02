import { describe, expect, it } from 'vitest';
import {
  APPLIANCE_PRESETS,
  applianceFromPreset,
  applianceKwh,
  applyLoadList,
  backupLoadKwOf,
  backupLoadsFromAppliances,
  buildQuoteDocument,
  cleanLoadList,
  computeProject,
  DEFAULT_ASSUMPTIONS,
  DEFAULT_TERMS,
  loadListSummary,
  quoteOptionFromProject,
  starterLoadList,
  type ApplianceLoad,
} from '../src/index.js';
import { REV_B_INPUT } from './rev-b.js';

const A = { ...DEFAULT_ASSUMPTIONS };
const ap = (patch: Partial<ApplianceLoad>): ApplianceLoad => ({
  id: 'x',
  name: 'X',
  watts: 100,
  qty: 1,
  dayHours: 0,
  nightHours: 0,
  useFactor: 1,
  ...patch,
});

describe('load list builder (2026-12-02)', () => {
  it('one appliance: watts × qty × hours × use factor, split day and night', () => {
    // 1 HP inverter aircon: 900 W × 60% × 8 night hours = 4.32 kWh
    expect(applianceKwh(applianceFromPreset('ac-1hp-inv', 'a')!)).toEqual({
      dayKwh: 0,
      nightKwh: expect.closeTo(4.32, 9),
    });
    // 2 fans × 60 W: 4 h day, 8 h night
    const fans = applianceKwh(ap({ watts: 60, qty: 2, dayHours: 4, nightHours: 8 }));
    expect(fans.dayKwh).toBeCloseTo(0.48, 9);
    expect(fans.nightKwh).toBeCloseTo(0.96, 9);
  });

  it('starter house: 10.585 kWh/day listed, +10% = 349.3 kWh/month, 72% at night', () => {
    const s = loadListSummary(starterLoadList(), A);
    // day 0.1 + 0.72 + 0.48 + 0.24 + 0.18 + 0.3 + 0.5 + 0.18 + 0.315 = 3.015
    // night 0.5 + 0.72 + 0.96 + 4.32 + 0.32 + 0.18 + 0.135 + 0.3 + 0.135 = 7.57
    expect(s.listedDailyKwh).toBeCloseTo(10.585, 9);
    expect(s.dayKwh).toBeCloseTo(3.015 * 1.1, 9);
    expect(s.nightKwh).toBeCloseTo(7.57 * 1.1, 9);
    expect(s.monthlyKwh).toBeCloseTo(349.305, 6);
    expect(s.nightShare).toBeCloseTo(7.57 / 10.585, 9);
    expect(s.monthlyPhp).toBeCloseTo(349.305 * 16.82, 6);
    expect(s.biggest[0]!.name).toBe('Aircon 1 HP split, inverter');
    expect(s.rows.reduce((t, r) => t + r.share, 0)).toBeCloseTo(1, 9);
  });

  it('the allowance is editable; 0 means only the listed appliances', () => {
    const s = loadListSummary(starterLoadList(), { ...A, loadAllowance: 0 });
    expect(s.monthlyKwh).toBeCloseTo(10.585 * 30, 6);
  });

  it('hours are capped at 12 per half-day and the use factor at 100%; empty rows count zero', () => {
    expect(applianceKwh(ap({ watts: 1000, dayHours: 20, nightHours: -3, useFactor: 2 }))).toEqual({ dayKwh: 12, nightKwh: 0 });
    expect(applianceKwh(ap({ watts: 0, dayHours: 5 }))).toEqual({
      dayKwh: 0,
      nightKwh: 0,
    });
    expect(loadListSummary([], A).nightShare).toBe(0);
  });

  it('brownout list: every appliance, ticked when marked backup, hours = on-hours × use factor', () => {
    const b = backupLoadsFromAppliances(starterLoadList());
    expect(b).toHaveLength(11);
    const ref = b.find((x) => x.name.startsWith('Refrigerator'))!;
    expect(ref).toMatchObject({
      watts: 150,
      hoursPerDay: 9.6,
      on: true,
      motor: true,
    });
    expect(b.find((x) => x.name.startsWith('Aircon'))!.on).toBe(false);
    // lights 100 + ref 150 + fans 120 + TV 80 + router 15 + phones 45 W
    expect(backupLoadKwOf({ backupLoadKw: 3, backupLoads: b })).toBeCloseTo(0.51, 9);
  });

  it('bill mode, or an empty list, leaves the inputs alone', () => {
    const x = {
      monthlyKwh: 1566,
      assumptions: { ...A, loadList: starterLoadList() },
    };
    expect(applyLoadList(x)).toBe(x);
    const y = {
      monthlyKwh: 1566,
      assumptions: { ...A, usageSource: 'appliances' as const, loadList: [] },
    };
    expect(applyLoadList(y)).toBe(y);
  });

  it('appliance mode sets the monthly kWh, night share and brownout loads, which drive sizing and the backup checks', () => {
    const x = applyLoadList({
      ...REV_B_INPUT,
      assumptions: {
        ...A,
        usageSource: 'appliances' as const,
        loadList: starterLoadList(),
      },
    });
    expect(x.monthlyKwh).toBe(349.3);
    expect(x.assumptions.nightShare).toBe(0.715);
    expect(x.surfaces).toBe(REV_B_INPUT.surfaces);
    const r = computeProject(x);
    expect(r.consumption.monthlyKwh).toBe(349.3);
    expect(r.consumption.nightKwh).toBeCloseTo((349.3 / 30) * 0.715, 9);
    // A smaller house than the reference: fewer panels than the 1,566 kWh design.
    const ref = computeProject(REV_B_INPUT);
    expect(r.options[2]!.option.production.panels).toBeLessThan(ref.options[2]!.option.production.panels);
    // The essential-loads checks use the brownout appliances (0.51 kW), not the flat 3 kW.
    const inv = r.options[2]!.option.checks.find((c) => c.code === 'BACKUP_INVERTER')!;
    expect(inv.value).toBe(0.51);
  });

  it('the quote says the use was estimated from the appliance list', () => {
    const x = applyLoadList({
      ...REV_B_INPUT,
      assumptions: {
        ...A,
        usageSource: 'appliances' as const,
        loadList: starterLoadList(),
      },
    });
    const r = computeProject(x);
    const options = r.options.map((po) =>
      quoteOptionFromProject(po, {
        designId: po.option.label,
        panel: REV_B_INPUT.panel,
        batteryName: REV_B_INPUT.battery.model,
      }),
    );
    const doc = buildQuoteDocument({
      company: { name: 'Co' },
      client: { name: 'Client' },
      monthlyUseKwh: x.monthlyKwh,
      monthlyBillPhp: x.monthlyKwh * A.ratePhpPerKwh,
      assumptions: x.assumptions,
      options,
      selected: 'Best',
      terms: { ...DEFAULT_TERMS, issuedOn: '2026-12-02', warranties: {} },
      quoteNo: 'Q-1',
    });
    expect(doc.assumptions.join(' ')).toContain("estimated from the client's appliance list");
    expect(doc.assumptions.join(' ')).toContain('72% of daily use (from the appliance list)');
  });

  it('cleans a list sent from the browser', () => {
    const out = cleanLoadList([
      {
        id: 'a',
        name: '  Aircon  ',
        watts: '900',
        qty: 1.6,
        dayHours: 30,
        nightHours: 8,
        useFactor: 0.6,
        backup: true,
        motor: true,
      },
      { name: '', watts: 10 },
      'junk',
      { name: 'Fan', watts: -5, qty: 2, dayHours: 4, nightHours: 4 },
    ])!;
    expect(out).toEqual([
      {
        id: 'a',
        name: 'Aircon',
        watts: 900,
        qty: 2,
        dayHours: 12,
        nightHours: 8,
        useFactor: 0.6,
        backup: true,
        motor: true,
      },
      {
        id: 'appliance-3',
        name: 'Fan',
        watts: 0,
        qty: 2,
        dayHours: 4,
        nightHours: 4,
        useFactor: 1,
      },
    ]);
    expect(cleanLoadList('x')).toBeUndefined();
  });

  it('every preset has sane values', () => {
    for (const p of APPLIANCE_PRESETS) {
      expect(p.watts).toBeGreaterThan(0);
      expect(p.dayHours).toBeLessThanOrEqual(12);
      expect(p.nightHours).toBeLessThanOrEqual(12);
      expect(p.useFactor).toBeGreaterThan(0);
      expect(p.useFactor).toBeLessThanOrEqual(1);
    }
    expect(new Set(APPLIANCE_PRESETS.map((p) => p.key)).size).toBe(APPLIANCE_PRESETS.length);
  });
});
