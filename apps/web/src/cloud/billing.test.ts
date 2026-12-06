import { describe, expect, it } from 'vitest';
import { allowanceText, quotesLeft, trialBadge, trialDaysLeft, trialLeft, type BillingStatus } from './billing';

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
