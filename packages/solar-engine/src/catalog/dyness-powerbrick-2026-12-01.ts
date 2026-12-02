/**
 * Dyness PowerBrick 16.08 kWh batteries, from the datasheets Billy uploaded on 2026-12-01
 * (PowerBrick Max / SC / Plus, file version 20260520-EN, page-2 tables).
 * All three: LFP 51.2 V, 314 Ah, 16.08 kWh (15.28 kWh usable, 95% DOD), operating 44.8-57.6 V,
 * 200 A max charge and discharge (0.64C), 140 A recommended, 10-year warranty, up to 50 in parallel.
 * Max and SC are IP20 (indoor); Plus is IP65.
 * Compatible inverters on the sheets (brands, not models): SMA, Victron Energy, Ingeteam, Solis, GoodWe,
 * Growatt, Solplanet, Luxpower, Deye, Sungrow. So the compatibility check is a warning (confirm the
 * model on the inverter maker's list), not a fail.
 * The "PowerBrick Max20 20.07 kWh" in dyness-2026-11-29.ts is not on these sheets.
 */
import type { BatterySpec } from '../types.js';

const base = {
  brand: 'Dyness',
  nominalV: 51.2,
  ah: 314,
  kwh: 16.08,
  maxChargeA: 200,
  maxDischargeA: 200,
  knownBrand: true,
  cycleLife: 8000,
  dodPct: 95,
  warrantyYears: 10,
  inverterBrandsListed: ['SMA', 'Victron Energy', 'Ingeteam', 'Solis', 'GoodWe', 'Growatt', 'Solplanet', 'Luxpower', 'Deye', 'Sungrow'],
};

export const DYNESS_POWERBRICK_MAX: BatterySpec = { ...base, id: 'dyness-powerbrick-max', model: 'Dyness PowerBrick Max 16.08 kWh (314 Ah) 51.2 V IP20', ip: 'IP20' };
export const DYNESS_POWERBRICK_SC: BatterySpec = { ...base, id: 'dyness-powerbrick-sc', model: 'Dyness PowerBrick SC 16.08 kWh (314 Ah) 51.2 V IP20', ip: 'IP20' };
export const DYNESS_POWERBRICK_PLUS: BatterySpec = { ...base, id: 'dyness-powerbrick-plus', model: 'Dyness PowerBrick Plus 16.08 kWh (314 Ah) 51.2 V IP65', ip: 'IP65' };

export const DYNESS_POWERBRICKS: BatterySpec[] = [DYNESS_POWERBRICK_MAX, DYNESS_POWERBRICK_SC, DYNESS_POWERBRICK_PLUS];

export const SOURCES: Record<string, string> = {
  [DYNESS_POWERBRICK_MAX.id]: 'Dyness datasheet PowerBrick Max 20260520-EN (PDF from Billy 2026-12-01)',
  [DYNESS_POWERBRICK_SC.id]: 'Dyness datasheet PowerBrick SC 20260520-EN (PDF from Billy 2026-12-01)',
  [DYNESS_POWERBRICK_PLUS.id]: 'Dyness datasheet PowerBrick Plus 20260520-EN (PDF from Billy 2026-12-01)',
};
