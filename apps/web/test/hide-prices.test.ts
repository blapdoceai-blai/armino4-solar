import { describe, expect, it } from 'vitest';
import { HIDE_PRICES_KEY, readHiddenPrices, writeHiddenPrices } from '../src/hide-prices';

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};

describe('Hide prices switch on Sizing (Billy 2026-12-10)', () => {
  it('shows prices by default and remembers the choice', () => {
    const s = mem();
    expect(readHiddenPrices(s)).toBe(false);
    writeHiddenPrices(true, s);
    expect(s.m.get(HIDE_PRICES_KEY)).toBe('1');
    expect(readHiddenPrices(s)).toBe(true);
    writeHiddenPrices(false, s);
    expect(readHiddenPrices(s)).toBe(false);
  });
  it('never throws when storage is blocked', () => {
    const bad = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); }, removeItem: () => { throw new Error('x'); } };
    expect(readHiddenPrices(bad)).toBe(false);
    expect(() => writeHiddenPrices(true, bad)).not.toThrow();
  });
});
