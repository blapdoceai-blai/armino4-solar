import { describe, expect, it } from 'vitest';
import { noUsageMessage, plainSaveError, typedBillRow } from './bills';

const parse = (s: string) => {
  const v = parseFloat(s.replace(/,/g, ''));
  return Number.isFinite(v) && v >= 0 ? v : null;
};

describe('typedBillRow (Save adds a typed but un-added bill month)', () => {
  it('returns the row Billy typed without tapping Add this bill', () => {
    expect(typedBillRow({ month: '2026-11', kwh: '101', php: '1650' }, parse)).toEqual({ month: '2026-11', kwh: 101, amountPhp: 1650 });
  });
  it('is null when nothing is typed', () => {
    expect(typedBillRow({ month: '', kwh: '', php: ' ' }, parse)).toBeNull();
  });
  it('asks for the month when only kWh is typed', () => {
    expect(typedBillRow({ month: '', kwh: '101', php: '' }, parse)).toEqual({ error: expect.stringContaining('Pick the month') });
  });
  it('asks for kWh or amount when only the month is picked', () => {
    expect(typedBillRow({ month: '2026-11', kwh: '', php: '' }, parse)).toEqual({ error: expect.stringContaining('Type the kWh') });
  });
  it('refuses 0 kWh', () => {
    expect(typedBillRow({ month: '2026-11', kwh: '0', php: '' }, parse)).toEqual({ error: expect.stringContaining('not a number above 0') });
  });
  it('accepts the amount alone, with commas', () => {
    expect(typedBillRow({ month: '2026-11', kwh: '', php: '1,650' }, parse)).toEqual({ month: '2026-11', kwh: null, amountPhp: 1650 });
  });
});

describe('plain save errors', () => {
  it('replaces the raw server message', () => {
    const m = plainSaveError('monthly_kwh must be a positive number', 'bill');
    expect(m).not.toContain('monthly_kwh');
    expect(m).toContain('Add this bill');
  });
  it('points to the appliance list when sizing from appliances', () => {
    expect(noUsageMessage('appliances')).toContain('Appliance list');
  });
  it('leaves other messages alone', () => {
    expect(plainSaveError('Network down', 'bill')).toBe('Network down');
  });
});
