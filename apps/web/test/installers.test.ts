import { describe, expect, it } from 'vitest';
import { followUps, installerTotals, planText, regionText, sortInstallers, type InstallerRow } from '../src/installers';

const now = new Date('2026-12-07T02:00:00Z');
const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000).toISOString();
const row = (o: Partial<InstallerRow>): InstallerRow => ({
  companyId: 'c', companyName: 'Sun Co', region: null, createdAt: inDays(-5), isTest: false, ownerEmail: 'o@x.ph',
  plan: 'trial', planUntil: null, trialUntil: inDays(25), trialQuotesLeft: 3, quoteCredits: 0, users: 1, maxUsers: 1,
  lastActive: inDays(-1), clients: 2, quotesThisMonth: 1, quotesTotal: 1, paidQuotesThisMonth: 0, payments: 0, paidPhp: 0,
  lastPaidAt: null, paymentsWaiting: 0, ...o,
});

describe('installer region', () => {
  it('names the region or says Not set', () => {
    expect(regionText(null)).toBe('Not set');
    expect(regionText('')).toBe('Not set');
    expect(regionText('NCR')).toMatch(/NCR|Metro Manila|National Capital/);
  });
});

describe('installer follow-ups', () => {
  it('leaves a fresh trial alone and names its days left', () => {
    expect(followUps(row({}), now)).toEqual([]);
    expect(planText(row({}), now)).toBe('Free trial, 25 days left');
  });
  it('flags a trial ending within 7 days, or out of free quotes', () => {
    expect(followUps(row({ trialUntil: inDays(3) }), now)).toEqual(['Trial ends in 3 days']);
    expect(followUps(row({ trialQuotesLeft: 0 }), now)).toEqual(['Free quotes used up']);
    expect(followUps(row({ trialQuotesLeft: 0, quoteCredits: 5 }), now)).toEqual([]);
  });
  it('flags an ended trial or plan with nothing to quote with', () => {
    expect(followUps(row({ trialUntil: inDays(-2) }), now)).toEqual(['Trial ended, no plan']);
    expect(followUps(row({ plan: 'solo', planUntil: inDays(-1) }), now)).toEqual(['Plan ended, not renewed']);
    expect(followUps(row({ plan: 'solo', planUntil: inDays(5) }), now)).toEqual(['Plan ends in 5 days']);
    expect(followUps(row({ plan: 'solo', planUntil: inDays(20) }), now)).toEqual([]);
    expect(planText(row({ plan: 'solo', planUntil: inDays(1) }), now)).toBe('Solo, 1 day left');
  });
  it('never flags Enterprise for its plan', () => {
    expect(followUps(row({ plan: 'enterprise', trialUntil: inDays(-30), trialQuotesLeft: 0 }), now)).toEqual([]);
    expect(planText(row({ plan: 'enterprise' }), now)).toBe('Enterprise (no end)');
  });
  it('flags waiting payments first, then quiet companies', () => {
    expect(followUps(row({ paymentsWaiting: 1, lastActive: inDays(-20) }), now)).toEqual(['1 payment waiting on the Payments tab', 'Not used for 20 days']);
    expect(followUps(row({ lastActive: inDays(-13.5) }), now)).toEqual([]);
    expect(followUps(row({ lastActive: null }), now)).toEqual(['Never used the app']);
  });
  it('totals and sorts follow-ups first', () => {
    const a = row({ companyId: 'a', createdAt: inDays(-1) });
    const b = row({ companyId: 'b', createdAt: inDays(-9), trialUntil: inDays(2) });
    const c = row({ companyId: 'c', plan: 'solo', planUntil: inDays(30), paidPhp: 1990, quotesThisMonth: 4 });
    expect(sortInstallers([a, b, c], now).map((r) => r.companyId)).toEqual(['b', 'a', 'c']);
    expect(installerTotals([a, b, c], now)).toEqual({ companies: 3, paying: 1, onTrial: 2, needFollowUp: 1, quotesThisMonth: 6, paidPhp: 1990 });
  });
});
