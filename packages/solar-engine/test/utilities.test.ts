import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  ELECTRIC_UTILITIES,
  exportCreditDefault,
  nearZeroClientLine,
  OTHER_UTILITY_ID,
  scopeOfWork,
  utilitiesForRegion,
  utilityAssumptions,
  utilityById,
  utilityFromBill,
  utilityMatches,
  utilityOutsideRegion,
  utilityShort,
  withAssumptions,
} from '../src/index.js';

describe('electric utilities (2026-12-07)', () => {
  it('projects without a utility are Meralco, with the doc 04 rate and Nov 2026 charges', () => {
    expect(utilityShort(DEFAULT_ASSUMPTIONS)).toBe('Meralco');
    const m = utilityById('meralco');
    expect(m.ratePhpPerKwh).toBe(DEFAULT_ASSUMPTIONS.ratePhpPerKwh);
    expect(m.generationPhpPerKwh).toBe(DEFAULT_ASSUMPTIONS.exportCreditPhpPerKwh);
    expect(m.fixedChargesPhp).toBe(DEFAULT_ASSUMPTIONS.fixedChargesPhpPerMonth);
  });

  it('every utility has a dated rate with a source', () => {
    for (const u of ELECTRIC_UTILITIES) {
      expect(u.ratePhpPerKwh).toBeGreaterThan(8);
      expect(u.ratePhpPerKwh).toBeLessThan(25);
      expect(u.rateDate).toMatch(/^\d{4}-\d{2}$/);
      expect(u.rateSource.length).toBeGreaterThan(10);
    }
  });

  it('picking Davao Light sets its rate and an estimated export credit; all editable', () => {
    const a = withAssumptions(utilityAssumptions('davao-light'));
    expect(utilityShort(a)).toBe('Davao Light');
    expect(a.ratePhpPerKwh).toBe(13.33);
    expect(a.rateDate).toBe('2026-11');
    expect(exportCreditDefault(utilityById('davao-light')).estimated).toBe(true);
    expect(a.exportCreditPhpPerKwh).toBeCloseTo(13.33 * (10.63 / 16.82), 2);
    expect(a.fixedChargesPhpPerMonth).toBe(25.76);
  });

  it('an electric cooperative is typed in by name', () => {
    const a = withAssumptions(utilityAssumptions(OTHER_UTILITY_ID, 'CEBECO II'));
    expect(utilityShort(a)).toBe('CEBECO II');
    expect(utilityShort(withAssumptions(utilityAssumptions(OTHER_UTILITY_ID)))).toBe('the electric cooperative');
  });

  it('suggests the region’s utility first and flags Meralco outside its franchise', () => {
    expect(utilitiesForRegion('XI')[0]!.id).toBe('davao-light');
    expect(utilitiesForRegion('VII')[0]!.id).toBe('visayan-electric');
    expect(utilitiesForRegion('VIII').at(-1)!.id).toBe(OTHER_UTILITY_ID);
    expect(utilityOutsideRegion(DEFAULT_ASSUMPTIONS, 'VII')).toBe(true);
    expect(utilityOutsideRegion(DEFAULT_ASSUMPTIONS, 'NCR')).toBe(false);
    expect(utilityOutsideRegion(utilityAssumptions(OTHER_UTILITY_ID, 'BATELEC I'), 'IV-A')).toBe(false);
  });

  it('matches the utility printed on a bill loosely', () => {
    expect(utilityMatches('MERALCO', DEFAULT_ASSUMPTIONS)).toBe(true);
    expect(utilityMatches('Manila Electric Company', DEFAULT_ASSUMPTIONS)).toBe(true);
    expect(utilityMatches('Davao Light & Power Co., Inc.', DEFAULT_ASSUMPTIONS)).toBe(false);
    expect(utilityFromBill('Davao Light & Power Co., Inc.')!.id).toBe('davao-light');
    expect(utilityFromBill('VECO')!.id).toBe('visayan-electric');
    expect(utilityFromBill('Cebu II Electric Cooperative')).toBeNull();
    expect(utilityMatches('CEBECO II', utilityAssumptions(OTHER_UTILITY_ID, 'CEBECO II'))).toBe(true);
  });

  it('client wording names the utility; Meralco wording unchanged', () => {
    const nz = { reached: true, blockedBy: null, basis: 'rainy-season-day' as const, fixedChargesPhp: 25.76, fixedChargesDate: '2026-11', highestBillPhp: 26 };
    expect(nearZeroClientLine(nz)).toBe('Only Meralco fixed charges remain: about ₱26/month (Meralco 2026-11). Not a ₱0 bill.');
    expect(nearZeroClientLine(nz, 'Davao Light')).toMatch(/^Only Davao Light fixed charges remain/);
    const scope = scopeOfWork({ price: [{ label: 'Net metering', amountPhp: 1 }], system: [], utility: 'BENECO' });
    expect(scope.find((s) => s.title === 'Net metering service')!.detail).toMatch(/BENECO net-metering application/);
  });
});
