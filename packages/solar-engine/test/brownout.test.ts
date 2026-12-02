import { describe, expect, it } from 'vitest';
import {
  BACKUP_LOAD_PRESETS,
  backupChecks,
  backupDailyKwh,
  backupLoadKwOf,
  backupRunningKw,
  brownoutBackup,
  buildQuoteDocument,
  cleanBackupLoads,
  computeProject,
  DEFAULT_TERMS,
  goodwe6k,
  hoursText,
  atLeastHoursText,
  quoteBrownoutFrom,
  quoteOptionFromProject,
  type BackupLoad,
} from '../src/index.js';
import { A } from './fixtures.js';
import { REV_B_INPUT } from './rev-b.js';

const L = (watts: number, qty: number, hoursPerDay: number, on = true): BackupLoad => ({ id: `l${watts}`, name: `Load ${watts} W`, watts, qty, hoursPerDay, on });

describe('brownout loads (2026-12-01)', () => {
  it('typical ticked list: lights, ref, wifi, fans, TV, chargers, 1 HP aircon', () => {
    // 80 + 150 + 15 + 120 + 80 + 65 + 900 W
    expect(backupRunningKw(BACKUP_LOAD_PRESETS)).toBeCloseTo(1.41, 6);
    // 0.48 + 1.5 + 0.36 + 0.96 + 0.4 + 0.26 + 7.2 kWh
    expect(backupDailyKwh(BACKUP_LOAD_PRESETS)).toBeCloseTo(11.16, 6);
  });

  it('only ticked loads count; hours are capped at 24', () => {
    const loads = [L(100, 2, 30), L(1000, 1, 5, false)];
    expect(backupRunningKw(loads)).toBeCloseTo(0.2);
    expect(backupDailyKwh(loads)).toBeCloseTo(4.8);
  });

  it('hours = battery × DoD × efficiency ÷ load', () => {
    // 10 kWh × 0.9 × 0.95 = 8.55 kWh; 1 kW all on → 8.55 h; 12 kWh/day = 0.5 kW → 17.1 h
    const a = { ...A, backupLoads: [L(1000, 1, 12)], backupEfficiency: 0.95 };
    const b = brownoutBackup({ batteryKwh: 10, socAt6pm: 1, inverterKw: 6, assumptions: a })!;
    expect(b.usableKwh).toBeCloseTo(8.55);
    expect(b.hoursAllOn).toBeCloseTo(8.55);
    expect(b.hoursTypical).toBeCloseTo(17.1);
    expect(b.hoursFrom6pm).toBeCloseTo(17.1);
    expect(b.overInverter).toBe(false);
    // Half-charged at 6 pm: (0.5 − 0.1) × 10 × 0.95 = 3.8 kWh → 7.6 h
    expect(brownoutBackup({ batteryKwh: 10, socAt6pm: 0.5, inverterKw: 6, assumptions: a })!.hoursFrom6pm).toBeCloseTo(7.6);
  });

  it('flags loads that all on are more than the inverter backup output', () => {
    const a = { ...A, backupLoads: [L(2000, 4, 1)] };
    expect(brownoutBackup({ batteryKwh: 10, socAt6pm: 1, inverterKw: 6, assumptions: a })!.overInverter).toBe(true);
  });

  it('nothing without a battery or ticked loads', () => {
    expect(brownoutBackup({ batteryKwh: 0, socAt6pm: 1, inverterKw: 6, assumptions: A })).toBeNull();
    expect(brownoutBackup({ batteryKwh: 10, socAt6pm: 1, inverterKw: 6, assumptions: { ...A, backupLoads: [L(100, 1, 5, false)] } })).toBeNull();
  });

  it('the ticked loads replace the flat backup kW in the checks; none ticked falls back to it', () => {
    const inv = goodwe6k.GOODWE_ES_UNIQ_6K;
    expect(backupLoadKwOf({ backupLoadKw: 3, backupLoads: [L(2000, 4, 1)] })).toBe(8);
    expect(backupChecks(inv, { ...A, backupLoads: [L(2000, 4, 1)] })[0]).toMatchObject({ code: 'BACKUP_INVERTER', status: 'fail', value: 8 });
    expect(backupLoadKwOf({ backupLoadKw: 3, backupLoads: [L(2000, 4, 1, false)] })).toBe(3);
    expect(backupLoadKwOf({ backupLoadKw: 3 })).toBe(3);
  });

  it('cleans a list sent from the browser', () => {
    expect(cleanBackupLoads('x')).toBeUndefined();
    expect(cleanBackupLoads([{ name: ' Fridge ', watts: '150', qty: 1.4, hoursPerDay: 99, on: true, motor: true }, { name: '' }, null])).toEqual([
      { id: 'load-0', name: 'Fridge', watts: 150, qty: 1, hoursPerDay: 24, on: true, motor: true },
    ]);
    expect(cleanBackupLoads([{ name: 'X', watts: -5, on: 'yes' }])).toEqual([{ id: 'load-0', name: 'X', watts: 0, qty: 0, hoursPerDay: 0, on: false }]);
  });

  it('hours as words', () => {
    expect(hoursText(0.4)).toBe('under 1 hour');
    expect(hoursText(1.2)).toBe('about 1 hour');
    expect(hoursText(20.6)).toBe('about 21 hours');
    expect(hoursText(60)).toBe('about 2 days');
    // Clients see the worst case, rounded down.
    expect(atLeastHoursText(9.7)).toBe('at least 9 hours');
    expect(atLeastHoursText(1.9)).toBe('at least 1 hour');
    expect(atLeastHoursText(0.5)).toBe('under 1 hour');
    expect(atLeastHoursText(71)).toBe('at least 2 days');
  });
});

describe('brownout hours per option, quote and proposal', () => {
  const r = computeProject(REV_B_INPUT);

  it('every option with a battery carries its brownout hours; more battery lasts longer', () => {
    const hours = r.options.map((o) => o.option.brownout!.hoursTypical);
    for (const o of r.options) {
      const b = o.option.brownout!;
      expect(b.usableKwh).toBeCloseTo(o.option.batteryKwh * A.batteryDoD * 0.95, 6);
      expect(b.inverterKw).toBe(o.option.inverter.acKw);
    }
    expect(hours[2]!).toBeGreaterThanOrEqual(hours[0]!);
  });

  it('the quote shows a Brownout backup line, the assumption, and the hours in the comparison', () => {
    const options = r.options.map((po) => quoteOptionFromProject(po, { designId: po.option.label, panel: REV_B_INPUT.panel, batteryName: REV_B_INPUT.battery.model }));
    const doc = buildQuoteDocument({
      company: { name: 'Co' },
      client: { name: 'Client' },
      monthlyUseKwh: 1566,
      monthlyBillPhp: 26000,
      assumptions: { ...A, batteryDoD: 0.9 },
      options,
      selected: 'Best',
      terms: { ...DEFAULT_TERMS, issuedOn: '2026-12-01', warranties: {} },
      quoteNo: 'Q-1',
    });
    const line = doc.system.find((x) => x.label === 'Brownout backup')!;
    // Billy 2026-12-01: one number for clients, the worst case (all chosen loads running).
    expect(line.value).toMatch(/^At least \d+ (hours|days) with your chosen loads \(1\.4 kW\) all running, from a full battery\.$/);
    expect(line.value).not.toMatch(/typical/);
    expect(doc.summary.every((s) => /; brownout backup at least \d+ (h|days)$/.test(s.battery))).toBe(true);
    expect(doc.assumptions.some((x) => x.startsWith('Brownout backup assumes every chosen load runs at once') && x.includes('Refrigerator'))).toBe(true);
  });

  it('reads results.brownout back from a saved design (Infinity saved as null)', () => {
    const saved = JSON.parse(JSON.stringify(r.options[0]!.option.brownout));
    expect(quoteBrownoutFrom(saved)).toMatchObject({ runningKw: saved.runningKw, loadNames: saved.loadNames });
    expect(quoteBrownoutFrom({ ...saved, hoursTypical: null })!.hoursTypical).toBe(Infinity);
    expect(quoteBrownoutFrom({ hoursTypical: 3 })).toBeNull();
    expect(quoteBrownoutFrom(undefined)).toBeNull();
  });
});
