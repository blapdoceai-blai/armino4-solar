import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TASKS } from '../src/aftersales';
import { PERMIT_STEPS, addWorkingDays } from '../src/permits';
import { DEFAULT_REMINDERS, hourLabel, parseEmails, SEND_HOURS, webhookProblem } from '../src/cloud/reminders';

const sql = readFileSync(new URL('../../../supabase/migrations/20261202000036_daily_reminders.sql', import.meta.url), 'utf8');

describe('daily reminders: database defaults match the app', () => {
  it('every maintenance task with its default interval', () => {
    for (const t of TASKS) {
      expect(sql, t.code).toMatch(new RegExp(`\\('${t.code}',\\s*'${t.title.replace(/[()]/g, '\\$&')}',\\s*${t.everyMonths},`));
    }
    expect((sql.match(/^\s+\('[a-z_]+',\s+'[^']+',\s+\d+, \d\)/gm) ?? []).length).toBe(TASKS.length);
  });
  it('every permit deadline in working days', () => {
    const withDeadline = PERMIT_STEPS.filter((s) => s.deadline);
    expect(withDeadline.length).toBeGreaterThan(0);
    for (const s of withDeadline) {
      expect(sql, s.code).toMatch(new RegExp(`\\('${s.code}',\\s*'[^']+',\\s*${s.deadline!.workingDays},`));
    }
  });
  it('the same working-day count as the Permits tab', () => {
    expect(addWorkingDays('2026-11-25', 3)).toBe('2026-11-30'); // checked in reminders_test.sql too
    expect(addWorkingDays('2026-11-27', 7)).toBe('2026-12-08');
  });
  it('settings defaults', () => {
    expect(sql).toMatch(/send_hour\s+integer not null default 7/);
    expect(sql).toMatch(/maintenance_days\s+integer not null default 14/);
    expect(sql).toMatch(/quote_days\s+integer not null default 3/);
    expect(DEFAULT_REMINDERS).toMatchObject({ sendHour: 7, maintenanceDays: 14, quoteDays: 3, roles: ['owner'] });
  });
});

describe('daily reminders: settings form', () => {
  it('reads typed email addresses', () => {
    expect(parseEmails(' Office@Sunny.ph, eng@gmail.com\nOFFICE@sunny.ph ')).toEqual({ emails: ['office@sunny.ph', 'eng@gmail.com'], bad: null });
    expect(parseEmails('a@b.ph, nope').bad).toBe('nope');
    expect(parseEmails('')).toEqual({ emails: [], bad: null });
  });
  it('webhook must be https', () => {
    expect(webhookProblem('')).toBeNull();
    expect(webhookProblem('https://n8n.example.ph/webhook/x')).toBeNull();
    expect(webhookProblem('http://n8n.example.ph/webhook/x')).toMatch(/https/);
  });
  it('hours 5 AM to 9 PM', () => {
    expect(SEND_HOURS[0]).toBe(5);
    expect(SEND_HOURS.at(-1)).toBe(21);
    expect(hourLabel(7)).toBe('7 AM');
    expect(hourLabel(12)).toBe('12 PM');
    expect(hourLabel(18)).toBe('6 PM');
  });
});
