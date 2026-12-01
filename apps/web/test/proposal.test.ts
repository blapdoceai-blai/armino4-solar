import { describe, expect, it } from 'vitest';
import { methodName, proposalToken, statusLine } from '../src/proposal/view';

const T = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';

describe('proposal link', () => {
  it('finds the token in /p/<token> or ?proposal=', () => {
    expect(proposalToken(`/p/${T}`)).toBe(T);
    expect(proposalToken(`/p/${T}/`)).toBe(T);
    expect(proposalToken('/', `?proposal=${T}`)).toBe(T);
    expect(proposalToken('/p/short')).toBeNull();
    expect(proposalToken('/')).toBeNull();
    expect(proposalToken(`/x/${T}`)).toBeNull();
  });

  it('says where a proposal stands', () => {
    const base = { status: 'open', expiresOn: '2026-12-14', viewCount: 0, firstViewedAt: null, acceptedOption: null, signerName: null, depositPhp: null, paidAmountPhp: null, paidMethod: null, today: '2026-12-01' };
    expect(statusLine(base)).toBe('Not opened yet');
    expect(statusLine({ ...base, viewCount: 2 })).toBe('Opened 2 times, not signed yet');
    expect(statusLine({ ...base, today: '2026-12-15' })).toBe('Expired 2026-12-14');
    const signed = { ...base, status: 'accepted', acceptedOption: 'Better', signerName: 'Juan dela Cruz', depositPhp: 300000 };
    expect(statusLine(signed)).toBe('Better signed by Juan dela Cruz; deposit ₱300,000 not yet paid');
    expect(statusLine({ ...signed, status: 'paid', paidAmountPhp: 300000, paidMethod: 'gcash' })).toBe('Better signed by Juan dela Cruz; deposit ₱300,000 paid (GCash)');
    expect(statusLine({ ...base, status: 'withdrawn' })).toBe('Withdrawn');
    expect(methodName('manual')).toBe('recorded by the installer');
    expect(methodName(null)).toBe('online');
  });
});
