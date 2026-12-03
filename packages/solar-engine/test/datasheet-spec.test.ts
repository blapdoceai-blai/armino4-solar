import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  batteryFromReading,
  datasheets202612,
  deye202612,
  dynessPowerbrick,
  emptyReading,
  inverterFromReading,
  panelFromReading,
  rankBatteries,
  readingCanBeVerified,
  runSafetyChecks,
  type BatteryReading,
  type InverterReading,
  type PanelReading,
} from '../src/index.js';

// Readings typed from the same datasheets the hand-built catalog entries came from, so the
// reading -> spec conversion must land on the same numbers.
const JA_630_READING: PanelReading = {
  watts: 630, vocV: 48.9, vmpV: 40.7, iscA: 16.18, impA: 15.48, tempCoeffVocPct: -0.25, tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35, lengthMm: 2382, widthMm: 1134, maxSystemVoltageV: 1500, productWarrantyYears: 12,
};

const DEYE_10K_READING: InverterReading = {
  phase: 'single', acKw: 10, batteryType: 'LV', batteryVoltageMinV: 40, batteryVoltageMaxV: 60, maxBatteryCurrentA: 220,
  mpptCount: 3, inputsPerMppt: null, mpptMinV: 150, mpptMaxV: 425, maxDcV: 500, maxInputCurrentPerMpptA: null, maxIscPerMpptA: null,
  mppts: [
    { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 },
    { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
    { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 },
  ],
  maxPvKw: 20, maxAcOutputA: 47.9, maxAcInputA: 50, acPassThroughA: 65,
};

const POWERBRICK_READING: BatteryReading = {
  nominalV: 51.2, ah: 314, kwh: 16.08, maxChargeA: 200, maxDischargeA: 200, ip: 'ip65', cycleLife: 8000, dodPct: 95, warrantyYears: 10,
  inverterBrandsListed: ['SMA', 'Victron Energy', 'Ingeteam', 'Solis', 'GoodWe', 'Growatt', 'Solplanet', 'Luxpower', 'Deye', 'Sungrow'],
};

describe('datasheet readings to engine specs', () => {
  it('a panel reading gives the same spec as the hand-entered JA 630, flagged unverified', () => {
    const r = panelFromReading(JA_630_READING, { id: 'ja-630', brand: 'JA Solar', model: datasheets202612.JA_630.model, tier1: true });
    expect(r.problems.filter((p) => p.level !== 'check')).toEqual([]);
    expect(r.spec).toEqual({ ...datasheets202612.JA_630, specsUnverified: true });
    expect(readingCanBeVerified(r)).toBe(true);
  });

  it('per-tracker MPPT limits come through like the Deye 10K entry', () => {
    const r = inverterFromReading(DEYE_10K_READING, { id: 'deye-sun-10k-sg06lp1', brand: 'Deye', model: deye202612.DEYE_SG06_10K.model, knownBrand: true });
    expect(r.problems).toEqual([]);
    expect(r.spec).toEqual({ ...deye202612.DEYE_SG06_10K, specsUnverified: true });
  });

  it('a battery reading gives the PowerBrick Plus spec', () => {
    const r = batteryFromReading(POWERBRICK_READING, { id: 'dyness-powerbrick-plus', brand: 'Dyness', model: dynessPowerbrick.DYNESS_POWERBRICK_PLUS.model, knownBrand: true });
    expect(r.problems).toEqual([]);
    expect(r.spec).toEqual({ ...dynessPowerbrick.DYNESS_POWERBRICK_PLUS, specsUnverified: true });
  });

  it('brand flags never come from the datasheet', () => {
    const r = panelFromReading(JA_630_READING, { id: 'x', brand: 'Unknown Co', model: 'UC-630' });
    expect(r.spec?.tier1).toBe(false);
    const i = inverterFromReading(DEYE_10K_READING, { id: 'y', brand: 'NoName', model: 'NN-10K' });
    expect(i.spec?.tier1OrKnownBrand).toBe(false);
  });

  it('missing values give no spec and say what to look for', () => {
    const r = panelFromReading({ ...JA_630_READING, vocV: null }, { id: 'x', brand: 'JA Solar', model: 'm' });
    expect(r.spec).toBeNull();
    expect(r.problems).toEqual([expect.objectContaining({ field: 'vocV', level: 'missing' })]);
    expect(readingCanBeVerified(r)).toBe(false);
    const empty = inverterFromReading(emptyReading('inverter') as InverterReading, { id: 'y', brand: 'b', model: 'm' });
    expect(empty.spec).toBeNull();
    expect(empty.problems.map((p) => p.field)).toContain('maxDcV');
  });

  it('catches swapped and impossible values', () => {
    const swapped = panelFromReading({ ...JA_630_READING, vocV: 40.7, vmpV: 48.9 }, { id: 'x', brand: 'b', model: 'm' });
    expect(swapped.problems.some((p) => p.field === 'vmpV' && p.level === 'error')).toBe(true);
    expect(readingCanBeVerified(swapped)).toBe(false);
    const hv = inverterFromReading({ ...DEYE_10K_READING, batteryType: 'HV' }, { id: 'y', brand: 'b', model: 'm' });
    expect(hv.problems.some((p) => p.field === 'batteryType' && p.level === 'error')).toBe(true);
    const range = inverterFromReading({ ...DEYE_10K_READING, mpptMaxV: 550 }, { id: 'y', brand: 'b', model: 'm' });
    expect(range.problems.some((p) => p.field === 'mpptMaxV' && p.level === 'error')).toBe(true);
    const wh = batteryFromReading({ ...POWERBRICK_READING, kwh: 16080 }, { id: 'z', brand: 'b', model: 'm' });
    expect(wh.problems.some((p) => p.field === 'kwh' && p.level === 'error')).toBe(true);
  });

  it('notes a NOCT column mix-up without blocking', () => {
    const r = panelFromReading({ ...JA_630_READING, impA: 12.4 }, { id: 'x', brand: 'b', model: 'm' });
    expect(r.problems).toEqual([expect.objectContaining({ field: 'watts', level: 'check' })]);
    expect(readingCanBeVerified(r)).toBe(true);
  });

  it('fills a missing max PV input with 1.3 × AC and says so', () => {
    const r = inverterFromReading({ ...DEYE_10K_READING, maxPvKw: null }, { id: 'y', brand: 'b', model: 'm' });
    expect(r.spec?.maxPvKwp).toBe(13);
    expect(r.problems).toEqual([expect.objectContaining({ field: 'maxPvKw', level: 'check' })]);
  });
});

describe('unverified specs in designs', () => {
  const surfaces = [{ id: 's1', name: 'Roof', type: 'roof' as const, direction: 'S' as const, orientationFactor: 1, maxPanels: 20 }];
  const base = {
    supplyPhase: 'single' as const,
    panel: datasheets202612.JA_630,
    inverter: deye202612.DEYE_SG06_10K,
    battery: dynessPowerbrick.DYNESS_POWERBRICK_PLUS,
    batteryCount: 1,
    strings: [{ surfaceId: 's1', series: 8, mppt: 1, input: 1 }],
    surfaces,
    totalPanels: 8,
    assumptions: DEFAULT_ASSUMPTIONS,
  };

  it('checked equipment gives no SPECS_UNVERIFIED warning', () => {
    expect(runSafetyChecks(base).find((c) => c.code === 'SPECS_UNVERIFIED')).toBeUndefined();
  });

  it('warns, naming each unchecked item, and never blocks the quote', () => {
    const c = runSafetyChecks({
      ...base,
      panel: { ...base.panel, specsUnverified: true },
      battery: { ...base.battery, specsUnverified: true },
    }).find((x) => x.code === 'SPECS_UNVERIFIED');
    expect(c?.status).toBe('warn');
    expect(c?.message).toContain('panel JA Solar JAM66D45-630/LB');
    expect(c?.message).toContain('battery Dyness PowerBrick Plus');
    expect(c?.message).not.toContain('inverter');
  });

  it('an unchecked battery is never ranked above the same battery checked', () => {
    const checked = dynessPowerbrick.DYNESS_POWERBRICK_PLUS;
    const unchecked = { ...checked, id: 'copy', specsUnverified: true };
    const ranked = rankBatteries([unchecked, checked], [deye202612.DEYE_SG06_10K], 'single', []);
    expect(ranked[0]!.id).toBe(checked.id);
  });
});
