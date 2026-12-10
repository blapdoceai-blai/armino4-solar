import { describe, expect, it } from 'vitest';
import {
  NO_FILTER,
  countEquipment,
  datasheetState,
  filterEquipment,
  matchesSearch,
  shownState,
  sortEquipment,
  usedText,
  whatItNeeds,
  type EquipmentRow,
} from './equipment-monitor';

const row = (o: Partial<EquipmentRow>): EquipmentRow => ({
  id: o.id ?? 'x',
  type: 'panel',
  brand: 'JA Solar',
  model: 'JA Solar JAM66D45-630/LB 630 W',
  engineKey: 'ja-630',
  status: 'approved',
  hiddenNoPrice: false,
  reviewNote: null,
  datasheetPath: 'armino4/ja.pdf',
  specsSource: null,
  specsReview: 'checked',
  tier1: true,
  createdAt: '2026-12-01T00:00:00Z',
  pricePhp: 6050,
  priceDate: '2026-12-01',
  priceSupplier: 'One Solar',
  pricedSuppliers: 1,
  otherPrices: 0,
  designs: 0,
  quotes: 0,
  lastQuotedAt: null,
  ...o,
});

const shown = row({ id: 'shown', designs: 2, quotes: 1 });
const noPrice = row({ id: 'noprice', type: 'inverter', brand: 'Deye', model: 'Deye SUN-12K-SG01LP1-EU 12 kW', engineKey: 'deye-12k', hiddenNoPrice: true, pricePhp: null, datasheetPath: null, specsSource: 'Deye datasheet 2024-04-16' });
const noSheet = row({ id: 'nosheet', type: 'battery', brand: 'Tianneng', model: 'Tianneng 16 kWh', status: 'retired', hiddenNoPrice: true, pricePhp: null, datasheetPath: null });
const rows = [shown, noPrice, noSheet];

describe('equipment monitor', () => {
  it('names the datasheet state', () => {
    expect(datasheetState(shown)).toBe('pdf');
    expect(datasheetState(noPrice)).toBe('specs');
    expect(datasheetState(noSheet)).toBe('none');
  });

  it('says why it is hidden, no datasheet first', () => {
    expect(shownState(shown)).toBe('shown');
    expect(shownState(noPrice)).toBe('no-price');
    expect(shownState(noSheet)).toBe('no-datasheet');
    expect(whatItNeeds(noSheet)).toMatch(/datasheet and a price/);
    expect(whatItNeeds(noPrice)).toMatch(/price/);
    expect(whatItNeeds(shown)).toBe('');
  });

  it('filters by kind, price, datasheet, hidden and use', () => {
    expect(filterEquipment(rows, { ...NO_FILTER, kind: 'battery' }).map((r) => r.id)).toEqual(['nosheet']);
    expect(filterEquipment(rows, { ...NO_FILTER, price: 'unpriced' }).map((r) => r.id)).toEqual(['noprice', 'nosheet']);
    expect(filterEquipment(rows, { ...NO_FILTER, datasheet: 'none' }).map((r) => r.id)).toEqual(['nosheet']);
    expect(filterEquipment(rows, { ...NO_FILTER, datasheet: 'any' }).map((r) => r.id)).toEqual(['shown', 'noprice']);
    expect(filterEquipment(rows, { ...NO_FILTER, shown: 'hidden' }).map((r) => r.id)).toEqual(['noprice', 'nosheet']);
    expect(filterEquipment(rows, { ...NO_FILTER, used: 'used' }).map((r) => r.id)).toEqual(['shown']);
  });

  it('finds a model by loose search words', () => {
    expect(matchesSearch(noPrice, 'deye 12k')).toBe(true);
    expect(matchesSearch(noPrice, 'sg01lp1')).toBe(true);
    expect(matchesSearch(shown, 'JAM66D45 630')).toBe(true);
    expect(matchesSearch(shown, 'deye')).toBe(false);
  });

  it('counts the summary', () => {
    const c = countEquipment(rows);
    expect(c).toMatchObject({ total: 3, shown: 1, hiddenNoDatasheet: 1, hiddenNoPrice: 1, priced: 1, unpriced: 2, pdf: 1, specsOnly: 1, noDatasheet: 1, used: 1 });
    expect(c.byKind).toEqual({ panel: 1, inverter: 1, battery: 1 });
  });

  it('puts hidden items first', () => {
    expect(sortEquipment(rows).map((r) => r.id)).toEqual(['nosheet', 'noprice', 'shown']);
  });

  it('says where it is used', () => {
    expect(usedText(shown)).toBe('Used in 2 designs · 1 quote');
    expect(usedText(noSheet)).toBe('Not used');
  });
});
