import { describe, expect, it } from 'vitest';
import { allowanceText, buyable, capResetText, manilaMonthStart, monthLeft, quotesLeft, trialBadge, trialDaysLeft, trialLeft, trialRestartsOn, trialClientsText, type BillingStatus } from './billing';

const now = new Date('2026-12-06T04:00:00Z'); // 12 noon in Manila
const trial = (over: Partial<BillingStatus> = {}): BillingStatus => ({
  plan: 'trial',
  planUntil: null,
  credits: 0,
  trialUsed: 1,
  trialQuotes: 3,
  trialUntil: '2026-12-18T04:00:00Z',
  trialDays: 30,
  reissueFreeDays: 90,
  ...over,
});

describe('30-day free trial (migration 67)', () => {
  it('counts the days left and shows them with the quotes', () => {
    expect(trialDaysLeft(trial(), now)).toBe(12);
    expect(allowanceText(trial(), now)).toBe('2 free trial quotes left. Free trial: 12 days left (ends Dec 18, 2026).');
    expect(trialBadge(trial(), now)).toEqual({ text: 'Free trial · 12 days left', urgent: false });
  });

  it('turns urgent in the last week and says 1 day on the last day', () => {
    expect(trialBadge(trial({ trialUntil: '2026-12-10T04:00:00Z' }), now)?.urgent).toBe(true);
    expect(trialBadge(trial({ trialUntil: '2026-12-06T10:00:00Z' }), now)?.text).toBe('Free trial · 1 day left');
  });

  it('stops free quotes when the 30 days are up, even with quotes left', () => {
    const ended = trial({ trialUntil: '2026-12-01T04:00:00Z' });
    expect(trialLeft(ended, now)).toBe(0);
    expect(quotesLeft(ended, now)).toBe(0);
    expect(allowanceText(ended, now)).toBe('Your free trial ended Dec 1, 2026. No quotes left. Choose a plan or buy quotes under Plan & billing.');
    expect(trialBadge(ended, now)).toEqual({ text: 'Free trial ended', urgent: true });
  });

  it('keeps prepaid quotes after the trial', () => {
    const ended = trial({ trialUntil: '2026-12-01T04:00:00Z', credits: 4 });
    expect(quotesLeft(ended, now)).toBe(4);
    expect(allowanceText(ended, now)).toBe('Your free trial ended Dec 1, 2026. 4 prepaid quotes left.');
  });

  it('shows no chip on a paid plan or before the migration', () => {
    expect(trialBadge(trial({ plan: 'solo', planUntil: '2027-01-01T00:00:00Z' }), now)).toBeNull();
    expect(trialBadge(trial({ trialUntil: null }), now)).toBeNull();
    expect(allowanceText(trial({ trialUntil: null }), now)).toBe('2 free trial quotes left.');
  });
});

describe('Solo fair-use cap (migration 79)', () => {
  const solo = (over: Partial<BillingStatus> = {}): BillingStatus =>
    trial({ plan: 'solo', planUntil: '2027-01-06T04:00:00Z', trialUsed: 3, monthCap: 30, monthUsed: 12, ...over });

  it('shows how many of the 30 are used this month', () => {
    expect(allowanceText(solo(), now)).toBe('Solo plan until Jan 6, 2027: 12 of 30 quotes used this month.');
    expect(monthLeft(solo(), now)).toBe(18);
    expect(quotesLeft(solo(), now)).toBe(18);
  });

  it('at the cap: extra quotes, or the reset date', () => {
    expect(allowanceText(solo({ monthUsed: 30 }), now)).toBe(
      'Solo plan until Jan 6, 2027: 30 of 30 quotes used this month. Buy extra quotes (₱150 each) or wait until January 1.',
    );
    expect(quotesLeft(solo({ monthUsed: 30 }), now)).toBe(0);
    expect(allowanceText(solo({ monthUsed: 30, credits: 2 }), now)).toBe('Solo plan until Jan 6, 2027: 30 of 30 quotes used this month. 2 extra quotes left.');
    expect(quotesLeft(solo({ monthUsed: 30, credits: 2 }), now)).toBe(2);
  });

  it('Team and Solo before migration 79 stay unlimited', () => {
    expect(quotesLeft(solo({ plan: 'team', monthCap: null }), now)).toBeNull();
    expect(allowanceText(solo({ monthCap: undefined }), now)).toBe('Solo plan, unlimited quotes until Jan 6, 2027.');
  });

  it('month start and reset are Manila time', () => {
    expect(manilaMonthStart(new Date('2026-12-31T17:00:00Z'))).toBe('2026-12-31T16:00:00.000Z'); // Jan 1, 1 AM Manila
    expect(manilaMonthStart(now)).toBe('2026-11-30T16:00:00.000Z');
    expect(capResetText(now)).toBe('January 1');
  });

  it('the ₱150 extra quote is offered only on a running Solo plan', () => {
    const extra = { code: 'quote_extra_solo', name: '1 extra quote (Solo)', kind: 'quotes', plan: null, quotes: 1, months: null, pricePhp: 150, note: null, forPlan: 'solo' } as const;
    const pack = { ...extra, code: 'quote_1', pricePhp: 250, forPlan: null };
    expect(buyable([extra, pack], solo(), now).map((p) => p.code)).toEqual(['quote_extra_solo', 'quote_1']);
    expect(buyable([extra, pack], trial(), now).map((p) => p.code)).toEqual(['quote_1']);
    expect(buyable([extra, pack], solo({ planUntil: '2026-12-01T00:00:00Z' }), now).map((p) => p.code)).toEqual(['quote_1']);
  });
});

describe('free trial restarts 2 months after it ends (migration 81)', () => {
  it('names the restart date when nothing is left', () => {
    const ended = trial({ trialUntil: '2026-12-01T04:00:00Z', trialRestartDays: 60 });
    expect(trialRestartsOn(ended)).toBe('2027-01-30T04:00:00.000Z');
    expect(allowanceText(ended, now)).toBe(
      'Your free trial ended Dec 1, 2026. No quotes left. Buy quotes (₱250 each) or choose a plan under Plan & billing. Your free trial starts again on Jan 30, 2027.',
    );
    expect(trialBadge(ended, now)).toEqual({ text: 'Free trial ended · starts again Jan 30, 2027', urgent: true });
  });

  it('never restarts a paid plan or when switched off', () => {
    expect(trialRestartsOn(trial({ plan: 'solo', trialRestartDays: 60 }))).toBeNull();
    expect(trialRestartsOn(trial({ trialRestartDays: 0 }))).toBeNull();
  });
});

describe('free trial clients (migration 88)', () => {
  it('counts clients while there is room', () => {
    expect(trialClientsText({ limit: 3, added: 2, room: 1, trialQuotes: 3 })).toBe('Free trial: 2 of 3 clients added.');
  });
  it('names Solo, Team and the ₱250 quote when the 3 are used', () => {
    const t = trialClientsText({ limit: 3, added: 3, room: 0, trialQuotes: 3 });
    expect(t).toContain('includes 3 clients');
    expect(t).toContain('Solo');
    expect(t).toContain('Team');
    expect(t).toContain('₱250');
  });
});
