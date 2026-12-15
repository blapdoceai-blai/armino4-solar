import { describe, expect, it } from 'vitest';
import { specFromReading } from '@armino4/solar-engine';
import { readTyped, typedBlocking, typedFields } from './cloud/typedDatasheet';

const panel = {
  brand: 'JA Solar', model: 'JAM66D45-625/LB', watts: '625', vocV: '48.7', vmpV: '40.45', iscA: '16.15', impA: '15.45',
  tempCoeffVocPct: '-0.25', tempCoeffPmaxPct: '-0.29', lengthMm: '2382', widthMm: '1134',
};

describe('datasheet values typed by hand', () => {
  it('offers the form boxes without price columns', () => {
    const keys = typedFields('panel').map((f) => f.key);
    expect(keys.slice(0, 3)).toEqual(['brand', 'model', 'watts']);
    expect(keys).toContain('phWarranty');
    expect(keys).not.toContain('price');
    expect(keys).not.toContain('vat');
    expect(typedFields('inverter').find((f) => f.key === 'phase')?.options).toEqual(['Single-phase', 'Three-phase']);
  });

  it('a complete panel passes and builds a spec, with no price problems', () => {
    const line = readTyped('panel', panel);
    expect(typedBlocking(line)).toEqual([]);
    expect(line.problems.some((p) => p.field === 'price' || p.field === 'vat')).toBe(false);
    const built = specFromReading('panel', line.reading, { id: 'x', brand: line.brand, model: line.model });
    expect(built.spec).toBeTruthy();
    expect(line.productNote).toMatch(/typed in by hand/);
  });

  it('flags a missing Voc coefficient, a non-number and swapped voltages', () => {
    expect(typedBlocking(readTyped('panel', { ...panel, tempCoeffVocPct: '' })).map((p) => p.field)).toContain('tempCoeffVocPct');
    expect(typedBlocking(readTyped('panel', { ...panel, watts: 'abc' })).map((p) => p.field)).toContain('watts');
    expect(typedBlocking(readTyped('panel', { ...panel, vocV: '40.45', vmpV: '48.7' })).length).toBeGreaterThan(0);
    expect(typedBlocking(readTyped('panel', { ...panel, brand: '' })).map((p) => p.field)).toContain('brand');
  });

  it('reads an inverter with different values per MPPT', () => {
    const line = readTyped('inverter', {
      brand: 'Deye', model: 'SUN-12K-SG01LP1-EU-AM3-P', phase: 'Single-phase', acKw: '12', batteryType: 'Hybrid – 48 V battery (LV)',
      batteryVoltageMinV: '40', batteryVoltageMaxV: '60', maxBatteryCurrentA: '240', mpptCount: '3', inputsPerMppt: '2/1/1',
      mpptMinV: '150', mpptMaxV: '425', maxDcV: '500', maxInputCurrentPerMpptA: '36/18/18', maxIscPerMpptA: '54/27/27', maxPvKw: '19.2',
      compatibleBatteries: 'Dyness PowerBrick Plus',
    });
    expect(typedBlocking(line)).toEqual([]);
    expect((line.reading as { mppts: unknown[] }).mppts).toHaveLength(3);
  });

  it('a battery needs its voltage, capacity and energy', () => {
    const ok = readTyped('battery', { brand: 'Dyness', model: 'PowerBrick SC 16.08 kWh', nominalV: '51.2', ah: '314', kwh: '16.08' });
    expect(typedBlocking(ok)).toEqual([]);
    expect(typedBlocking(readTyped('battery', { brand: 'Dyness', model: 'X-1', nominalV: '51.2' })).length).toBeGreaterThan(0);
  });
});
