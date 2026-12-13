import { describe, expect, it } from 'vitest';
import { priceProblem, readingFromTyped, savedText, typedNumber, typedSpec, visibleFields } from './typed-equipment';

const deye6 = {
  phase: 'single',
  acKw: '6',
  batteryType: 'LV',
  batteryVoltageMinV: '40',
  batteryVoltageMaxV: '60',
  mpptCount: '2',
  inputsPerMppt: '1',
  mpptMinV: '150',
  mpptMaxV: '425',
  maxDcV: '500',
  maxInputCurrentPerMpptA: '13',
  maxIscPerMpptA: '17',
};

describe('typed-in equipment', () => {
  it('reads typed numbers with commas and pesos', () => {
    expect(typedNumber('1,200')).toBe(1200);
    expect(typedNumber(' ₱45,000.50 ')).toBe(45000.5);
    expect(typedNumber('')).toBeNull();
    expect(typedNumber('abc')).toBeNull();
  });

  it('turns a typed hybrid inverter into an unverified spec the checks can use', () => {
    const r = typedSpec('inverter', 'Nova', 'NV-6K', deye6);
    expect(r.blocking).toEqual([]);
    expect(r.spec).toMatchObject({
      acKw: 6,
      mpptCount: 2,
      mpptRangeV: [150, 425],
      batteryClass: 'LV',
      batteryVoltageRangeV: [40, 60],
      specsUnverified: true,
    });
    // Max PV not typed: 1.3 × AC, with a yellow note.
    expect(r.spec?.maxPvKwp).toBe(7.8);
    expect(r.notes.some((n) => n.field === 'maxPvKw')).toBe(true);
    // Brand flags never come from the form.
    expect(r.spec?.tier1OrKnownBrand).toBe(false);
  });

  it('asks for every required box before it can save', () => {
    const r = typedSpec('inverter', 'Nova', 'NV-6K', { ...deye6, maxDcV: '' });
    expect(r.spec).toBeNull();
    expect(r.blocking.map((p) => p.field)).toContain('maxDcV');
  });

  it('refuses values that cannot be right (MPPT max above max DC)', () => {
    const r = typedSpec('inverter', 'Nova', 'NV-6K', {
      ...deye6,
      mpptMaxV: '600',
    });
    expect(r.spec).toBeNull();
    expect(r.blocking[0]?.message).toMatch(/above the max DC input/);
  });

  it('grid-tie inverters skip the battery boxes', () => {
    const v = { ...deye6, batteryType: 'none' };
    expect(visibleFields('inverter', v).some((f) => f.key === 'batteryVoltageMinV')).toBe(false);
    const reading = readingFromTyped('inverter', v) as unknown as Record<string, unknown>;
    expect(reading.batteryVoltageMinV).toBeNull();
    expect(typedSpec('inverter', 'Nova', 'NV-6K', v).spec?.batteryClass).toBeUndefined();
  });

  it('panels and batteries', () => {
    const p = typedSpec('panel', 'Acme', 'AC-620', {
      watts: '620',
      vocV: '50.2',
      vmpV: '41.9',
      iscA: '15.6',
      impA: '14.8',
      lengthMm: '2382',
      widthMm: '1134',
    });
    expect(p.spec).toMatchObject({
      watts: 620,
      specsUnverified: true,
      tier1: false,
    });
    const b = typedSpec('battery', 'Acme', 'AB-16', {
      nominalV: '51.2',
      ah: '314',
      kwh: '16.07',
    });
    expect(b.spec).toMatchObject({ kwh: 16.07, knownBrand: false });
    expect(
      typedSpec('battery', 'Acme', 'AB-16', {
        nominalV: '51.2',
        ah: '314',
        kwh: '16070',
      }).spec,
    ).toBeNull();
  });

  it('checks the price box like the database does', () => {
    expect(priceProblem('45,000')).toBeNull();
    expect(priceProblem('0')).toMatch(/more than/);
    expect(priceProblem('')).toMatch(/Type the price/);
    expect(priceProblem('9000000')).toMatch(/too high/);
  });

  it('says what the save did', () => {
    expect(savedText('listed', 'Deye SUN-6K', 'Bravo')).toMatch(/already listed with checked specs/);
    expect(savedText('new', 'Nova NV-6K', 'Bravo')).toMatch(/typed specs, not checked/);
  });
});
