import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  batteryProblems,
  batteryVoltageFits,
  dynessPowerbrick,
  inverterFromReading,
  inverterProblems,
  runSafetyChecks,
  suitableInverters,
  type InverterReading,
} from '../src/index.js';

// Deye SUN-3K-SG04LP1-24-EU-SM1 (datasheet read 2026-12-04): a 24 V battery input (20–30 V), sold next to the 48 V SUN-3K-SG04LP1-EU-SM1.
const DEYE_3K_24V: InverterReading = {
  phase: 'single', acKw: 3, batteryType: 'LV', batteryVoltageMinV: 20, batteryVoltageMaxV: 30, maxBatteryCurrentA: 140,
  mpptCount: 1, inputsPerMppt: 1, mpptMinV: 150, mpptMaxV: 425, maxDcV: 500, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27,
  mppts: null, maxPvKw: 6, maxAcOutputA: 14.4, maxAcInputA: 15, acPassThroughA: 35,
};
const DEYE_3K_48V: InverterReading = { ...DEYE_3K_24V, batteryVoltageMinV: 40, batteryVoltageMaxV: 60, maxBatteryCurrentA: 70 };

const inv24 = inverterFromReading(DEYE_3K_24V, { id: 'deye-3k-24', brand: 'Deye', model: 'SUN-3K-SG04LP1-24-EU-SM1' }).spec!;
const inv48 = inverterFromReading(DEYE_3K_48V, { id: 'deye-3k-48', brand: 'Deye', model: 'SUN-3K-SG04LP1-EU-SM1' }).spec!;
const battery48 = dynessPowerbrick.DYNESS_POWERBRICK_PLUS;

describe('24 V battery inverters', () => {
  it('are never paired with a 48 V battery', () => {
    expect(battery48.nominalV).toBeGreaterThan(48);
    expect(batteryVoltageFits(inv24, battery48)).toBe(false);
    expect(batteryVoltageFits(inv48, battery48)).toBe(true);
    expect(suitableInverters([inv24, inv48], 'single', battery48).map((i) => i.id)).toEqual(['deye-3k-48']);
  });
  it('fail the battery checks when picked by hand with a 48 V battery', () => {
    const checks = runSafetyChecks({
      supplyPhase: 'single', panel: { id: 'p', brand: 'JA Solar', model: 'x', watts: 630, vocV: 48.9, vmpV: 40.7, iscA: 16.18, impA: 15.48, tempCoeffVocPct: -0.25, tempCoeffPmaxPct: -0.29, lengthMm: 2382, widthMm: 1134, tier1: true },
      inverter: inv24, battery: battery48, batteryCount: 1, strings: [], surfaces: [], totalPanels: 0, assumptions: DEFAULT_ASSUMPTIONS,
    });
    const cls = checks.find((c) => c.code === 'BATTERY_CLASS')!;
    expect(cls.status).toBe('fail');
    expect(cls.message).toContain('24 V battery');
    expect(checks.find((c) => c.code === 'BATTERY_VOLTAGE')!.status).toBe('fail');
  });
  it('the datasheet review says it is a 24 V input, and 24 V batteries can be added', () => {
    expect(inverterProblems(inv24).some((p) => p.message.includes('24 V battery'))).toBe(true);
    expect(inverterProblems(inv48).some((p) => p.message.includes('24 V battery'))).toBe(false);
    expect(batteryProblems({ ...battery48, nominalV: 25.6, ah: 200, kwh: 5.12 }).filter((p) => p.field === 'nominalV')).toEqual([]);
    expect(batteryProblems({ ...battery48, nominalV: 36 }).some((p) => p.field === 'nominalV')).toBe(true);
  });
});
