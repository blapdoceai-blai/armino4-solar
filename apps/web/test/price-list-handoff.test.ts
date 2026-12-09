import { describe, expect, it } from 'vitest';
import { matchSupplier, supplierKey } from '../src/cloud/priceListHandoff';
import { isPriceListHold } from '../src/cloud/datasheets';

describe('price list put into the datasheet upload', () => {
  const sups = [
    { id: 'a', name: 'Angel Solar New Energy Corporation' },
    { id: 'b', name: 'OneSolar' },
    { id: 'c', name: 'Primetech Solar Trading' },
  ];
  it('finds the supplier printed on the list, ignoring Corp./Inc. and punctuation', () => {
    expect(supplierKey('Angel Solar New Energy Corp.')).toBe('angelsolarnewenergy');
    expect(matchSupplier('ANGEL SOLAR NEW ENERGY CORP.', sups)?.id).toBe('a');
    expect(matchSupplier('Primetech Solar', sups)?.id).toBe('c');
    expect(matchSupplier('Sunwise Power', sups)).toBeNull();
    expect(matchSupplier('', sups)).toBeNull();
  });
  it('spots a held price list, including holds made before the reader knew price lists', () => {
    expect(isPriceListHold({ reason: 'This is a price list, not a datasheet. It is from Angel Solar.', sheetProduct: 'other' })).toBe(true);
    expect(isPriceListHold({ reason: 'This is not a panel, inverter or battery datasheet. This is a distributor price list from Angel Solar.', sheetProduct: 'other' })).toBe(true);
    expect(isPriceListHold({ reason: 'The brand is not printed clearly on the sheet.', sheetProduct: 'panel' })).toBe(false);
  });
});
