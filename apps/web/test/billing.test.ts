import { describe, expect, it } from 'vitest';
import { allowanceText, perMonth, perQuote, planActive, quotesLeft, takeReturnFlag, type BillingStatus, type Product } from '../src/cloud/billing';

const now = new Date('2026-12-01T00:00:00Z');
const trial: BillingStatus = { plan: 'trial', planUntil: null, credits: 0, trialUsed: 0, trialQuotes: 3, reissueFreeDays: 90 };

describe('billing status', () => {
  it('counts trial and prepaid quotes', () => {
    expect(quotesLeft(trial, now)).toBe(3);
    expect(allowanceText(trial, now)).toBe('3 free trial quotes left.');
    expect(allowanceText({ ...trial, trialUsed: 2, credits: 1 }, now)).toBe('1 free trial quote and 1 prepaid quote left.');
    expect(quotesLeft({ ...trial, trialUsed: 3 }, now)).toBe(0);
    expect(allowanceText({ ...trial, trialUsed: 3 }, now)).toBe('No quotes left. Choose a plan or buy quotes under Plan & billing.');
  });

  it('a running plan is unlimited; an ended one falls back to credits', () => {
    const solo: BillingStatus = { ...trial, plan: 'solo', planUntil: '2027-01-01T03:00:00Z', trialUsed: 3, credits: 4 };
    expect(planActive(solo, now)).toBe(true);
    expect(quotesLeft(solo, now)).toBeNull();
    expect(allowanceText(solo, now)).toBe('Solo plan, unlimited quotes until Jan 1, 2027.');
    const ended = { ...solo, planUntil: '2026-11-15T03:00:00Z' };
    expect(planActive(ended, now)).toBe(false);
    expect(allowanceText(ended, now)).toBe('Your Solo plan ended Nov 15, 2026. 4 prepaid quotes left.');
    expect(planActive({ ...trial, plan: 'enterprise', planUntil: null }, now)).toBe(true);
  });

  it('price per month and per quote', () => {
    const year: Product = { code: 'solo_year', name: 'Solo, 12 months', kind: 'plan', plan: 'solo', quotes: null, months: 12, pricePhp: 19900, note: null };
    const pack: Product = { code: 'quote_10', name: '10 quotes', kind: 'quotes', plan: null, quotes: 10, months: null, pricePhp: 1990, note: null };
    expect(perMonth(year)).toBe(1658);
    expect(perQuote(pack)).toBe(199);
    expect(perMonth(pack)).toBeNull();
  });

  it('reads and clears the PayMongo return flag', () => {
    let url = '';
    const hist = { replaceState: (_s: unknown, _t: string, u: string) => (url = u) } as unknown as History;
    expect(takeReturnFlag({ search: '?billing=paid&payment=x&tab=1', pathname: '/', hash: '' } as Location, hist)).toBe('paid');
    expect(url).toBe('/?tab=1');
    expect(takeReturnFlag({ search: '?billing=evil', pathname: '/', hash: '' } as Location, hist)).toBeNull();
  });
});

describe('payment status words', () => {
  it('names manual payments by what the owner waits for', async () => {
    const { paymentStatusText, methodName } = await import('../src/cloud/billing');
    expect(paymentStatusText({ status: 'pending', provider: 'manual' })).toBe('Waiting for ARMINO4 to confirm');
    expect(paymentStatusText({ status: 'failed', provider: 'manual' })).toBe('Not received');
    expect(paymentStatusText({ status: 'paid', provider: 'manual' })).toBe('Paid');
    expect(paymentStatusText({ status: 'pending', provider: 'paymongo' })).toBe('Not completed');
    expect(methodName('bank')).toBe('Bank transfer');
  });
});
