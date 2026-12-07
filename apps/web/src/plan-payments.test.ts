import { describe, expect, it } from 'vitest';
import { howToPayAnswer, manualAccounts, MANUAL_PAYMENT, paymentReference, payLaterLine } from './plan-payments';

const blank = { ...MANUAL_PAYMENT, gcashNumber: '', gcashName: '', bankName: '', bankAccountName: '', bankAccountNumber: '' };

describe('plan payments switch', () => {
  it('manual mode promises only GCash or bank transfer', () => {
    expect(payLaterLine('manual')).toBe('No card needed. Pay later by GCash or bank transfer.');
    expect(howToPayAnswer('manual')).not.toMatch(/PayMongo|Maya|QR Ph|card/);
  });
  it('online mode keeps the PayMongo wording', () => {
    expect(payLaterLine('online')).toBe('No card needed. Pay later with GCash, Maya, QR Ph or card.');
    expect(howToPayAnswer('online')).toMatch(/PayMongo/);
  });
  it('lists only accounts with details filled in', () => {
    expect(manualAccounts(blank)).toEqual([]);
    expect(manualAccounts({ ...blank, gcashNumber: ' 0917 000 0000 ', gcashName: 'A. B.' })).toEqual([{ label: 'GCash', lines: ['0917 000 0000', 'A. B.'] }]);
    expect(manualAccounts({ ...blank, bankAccountNumber: '123', bankName: '' })).toEqual([{ label: 'Bank transfer', lines: ['123'] }]);
  });
  it('makes a short payment reference from the company id', () => {
    expect(paymentReference('1a2b3c4d-5e6f-0000-0000-000000000000')).toBe('A4-1A2B3C4D');
  });
});
