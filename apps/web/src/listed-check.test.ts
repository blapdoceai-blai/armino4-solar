import { describe, expect, it } from 'vitest';
import { listedAnswer, listedNext, listedQueryTokens, listedState, type ListedProduct } from './listed-check';

const p = (o: Partial<ListedProduct>): ListedProduct => ({
  id: 'x',
  type: 'inverter',
  name: 'Deye SUN-12K-SG06LP1-EU-CM3',
  status: 'approved',
  hiddenNoPrice: false,
  hasDatasheet: true,
  specsReview: 'checked',
  priced: true,
  pricePhp: null,
  priceDate: null,
  priceSupplier: null,
  exact: false,
  ...o,
});

describe('listedQueryTokens', () => {
  it('keeps brand and model words, drops filler', () => {
    expect(listedQueryTokens('Deye 12K SG06')).toEqual(['deye', '12k', 'sg06']);
    expect(listedQueryTokens('Jinko Solar Tiger Neo 590W panel')).toEqual(['jinko', 'tiger', 'neo', '590']);
  });
  it('splits a full model code into words that each match the stored code', () => {
    expect(listedQueryTokens('SUN-12K-SG06LP1')).toEqual(['sun', '12k', 'sg06lp1']);
  });
  it('drops units from numbers', () => {
    expect(listedQueryTokens('Deye 12kW')).toEqual(['deye', '12k']);
    expect(listedQueryTokens('Dyness 16.07 kWh')).toEqual(['dyness', '1607']);
    expect(listedQueryTokens('Deye 7.6K')).toEqual(['deye', '76k']);
    expect(listedQueryTokens('LONGi 650 W')).toEqual(['longi', '650']);
  });
  it('nothing useful typed gives no words', () => {
    expect(listedQueryTokens('  solar inverter ')).toEqual([]);
    expect(listedQueryTokens('a - b')).toEqual([]);
  });
  it('stops at 8 words and removes repeats', () => {
    expect(listedQueryTokens('aa bb aa cc dd ee ff gg hh ii jj')).toHaveLength(8);
  });
});

describe('listed answer', () => {
  it('no match opens the upload', () => {
    expect(listedAnswer([]).listed).toBe(false);
  });
  it('a shown product needs no upload', () => {
    expect(listedAnswer([p({})])).toEqual({
      listed: true,
      text: 'Yes, it is already listed. No upload needed.',
    });
  });
  it('a hidden product with no datasheet asks for the datasheet', () => {
    const r = p({ status: 'retired', hasDatasheet: false });
    expect(listedState(r)).toBe('needs_datasheet');
    expect(listedAnswer([r]).text).toContain('Upload the datasheet to bring it back');
    expect(listedNext(r, false)).toBe('Upload its datasheet to bring it back.');
  });
  it('unpriced: supplier adds a price, team uploads a price list', () => {
    const r = p({ hiddenNoPrice: true, priced: false });
    expect(listedState(r)).toBe('needs_price');
    expect(listedNext(r, false)).toContain('Add your price');
    expect(listedNext(r, true)).toContain('price list');
  });
  it('a supplier that already priced it is told so', () => {
    expect(listedNext(p({ pricePhp: 95000 }), false)).toContain('Your price is on it');
  });
  it('pending waits for the team', () => {
    expect(listedState(p({ status: 'pending' }))).toBe('pending');
  });
});
