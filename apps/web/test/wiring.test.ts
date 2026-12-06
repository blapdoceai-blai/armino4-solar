import { describe, expect, it } from 'vitest';
import { wiringText } from '../src/format';

describe('wiringText PV input numbers', () => {
  const surfaces = [{ id: 's1', name: 'Roof 1' }, { id: 's2', name: 'Roof 2' }];
  it('counts inputs per MPPT on uneven trackers (Deye SG06LP1-CM3: 2 + 1 + 1)', () => {
    const strings = [
      { surfaceId: 's1', series: 8, mppt: 1, input: 1 },
      { surfaceId: 's1', series: 8, mppt: 1, input: 2 },
      { surfaceId: 's2', series: 8, mppt: 2, input: 1 },
      { surfaceId: 's2', series: 8, mppt: 3, input: 1 },
    ];
    expect(wiringText(strings, surfaces, [2, 1, 1])).toEqual([
      'Roof 1: 2 groups of 8 panels in series → MPPT 1 (PV1, PV2)',
      'Roof 2: 2 groups of 8 panels in series → MPPT 2 (PV3), MPPT 3 (PV4)',
    ]);
  });
  it('keeps the old numbering for equal trackers', () => {
    expect(wiringText([{ surfaceId: 's1', series: 8, mppt: 2, input: 1 }], surfaces, 2)).toEqual(['Roof 1: 1 group of 8 panels in series → MPPT 2 (PV3)']);
  });
});

describe('wiringText with different lengths per MPPT (2026-12-06)', () => {
  it('says which string length goes on which MPPT', () => {
    const strings = [
      { surfaceId: 's1', series: 8, mppt: 1, input: 1 },
      { surfaceId: 's1', series: 8, mppt: 1, input: 2 },
      { surfaceId: 's1', series: 7, mppt: 3, input: 1 },
    ];
    expect(wiringText(strings, [{ id: 's1', name: 'Surface 1' }], [2, 1, 1])).toEqual([
      'Surface 1: 2 groups of 8 → MPPT 1 (PV1, PV2); 1 group of 7 → MPPT 3 (PV4) (panels in series)',
    ]);
  });
});
