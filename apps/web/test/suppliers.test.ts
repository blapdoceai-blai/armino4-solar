import { describe, expect, it } from 'vitest';
import {
  datasheetProblem,
  daysOld,
  freshness,
  isExpired,
  manilaToday,
  priceProblem,
  safeFileName,
  supplierInviteMessage,
  supplierLink,
  supplierToken,
  withVat,
} from '../src/cloud/suppliers';

const T = 'a'.repeat(64);

describe('supplier links', () => {
  it('reads the token from /supplier/<token> only', () => {
    expect(supplierToken(`/supplier/${T}`)).toBe(T);
    expect(supplierToken(`/supplier/${T}/`)).toBe(T);
    expect(supplierToken('/supplier/short')).toBeNull();
    expect(supplierToken(`/c/${T}`)).toBeNull();
    expect(supplierToken(`/supplier/${T}/x`)).toBeNull();
  });
  it('builds the link and the message', () => {
    const link = supplierLink('https://armino4-solar.pages.dev/', T);
    expect(link).toBe(`https://armino4-solar.pages.dev/supplier/${T}`);
    const m = supplierInviteMessage('A Solar', link, '2027-01-01T00:00:00Z');
    expect(m).toContain('A Solar');
    expect(m).toContain(link);
    expect(m).toContain('free for suppliers');
    expect(m).toContain('never see our clients');
  });
});

describe('supplier prices', () => {
  it('adds 12% VAT when the price excludes it', () => {
    expect(withVat(5000, false)).toBe(5600);
    expect(withVat(480, false)).toBe(537.6);
    expect(withVat(4800, true)).toBe(4800);
  });
  it('checks a price before saving', () => {
    const ok = { price: 100, minQty: null, priceDate: '2026-12-02', validUntil: null };
    expect(priceProblem(ok, '2026-12-02')).toBeNull();
    expect(priceProblem({ ...ok, price: 0 }, '2026-12-02')).toMatch(/above zero/);
    expect(priceProblem({ ...ok, price: NaN }, '2026-12-02')).toMatch(/above zero/);
    expect(priceProblem({ ...ok, minQty: 0 }, '2026-12-02')).toMatch(/Minimum/);
    expect(priceProblem({ ...ok, minQty: 1.5 }, '2026-12-02')).toMatch(/Minimum/);
    expect(priceProblem({ ...ok, priceDate: '2026-12-03' }, '2026-12-02')).toMatch(/future/);
    expect(priceProblem({ ...ok, validUntil: '2026-12-01' }, '2026-12-02')).toMatch(/Valid-until/);
  });
  it('dates prices in Manila time', () => {
    expect(manilaToday(Date.parse('2026-12-01T17:00:00Z'))).toBe('2026-12-02');
    expect(isExpired('2026-12-01', '2026-12-02')).toBe(true);
    expect(isExpired('2026-12-02', '2026-12-02')).toBe(false);
    expect(isExpired(null, '2026-12-02')).toBe(false);
    expect(daysOld('2026-11-02', '2026-12-02')).toBe(30);
  });
  it('tells the installer how fresh a supplier is', () => {
    expect(freshness({ priceCount: 0, expiredCount: 0, latestPriceDate: null }).text).toBe('No prices yet');
    expect(freshness({ priceCount: 5, expiredCount: 2, latestPriceDate: '2026-12-01' }, '2026-12-02')).toEqual({ ok: false, text: '2 prices past valid-until' });
    expect(freshness({ priceCount: 5, expiredCount: 0, latestPriceDate: '2026-09-01' }, '2026-12-02').ok).toBe(false);
    expect(freshness({ priceCount: 5, expiredCount: 0, latestPriceDate: '2026-11-20' }, '2026-12-02')).toEqual({ ok: true, text: 'Current' });
  });
});

describe('supplier datasheets', () => {
  it('accepts PDF and photos up to 10 MB', () => {
    expect(datasheetProblem({ type: 'application/pdf', size: 1000 })).toBeNull();
    expect(datasheetProblem({ type: 'image/jpeg', size: 1000 })).toBeNull();
    expect(datasheetProblem({ type: 'application/zip', size: 1000 })).toMatch(/PDF/);
    expect(datasheetProblem({ type: 'application/pdf', size: 11 * 1024 * 1024 })).toMatch(/10 MB/);
  });
  it('makes safe storage names', () => {
    expect(safeFileName('JA 630W (bifacial)/v2.pdf')).toBe('JA-630W-bifacial-v2.pdf');
    expect(safeFileName('///')).toBe('datasheet');
  });
});
