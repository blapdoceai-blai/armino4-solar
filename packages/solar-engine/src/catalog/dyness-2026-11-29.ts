/**
 * Dyness 51.2 V LFP batteries, from the datasheets Billy uploaded 2026-11-29.
 * Each datasheet lists "GoodWe" as a compatible inverter brand (not model-specific), so the
 * compatibility check shows a warning until GoodWe confirms them for the chosen inverter.
 * No supplier price yet: the BOM shows the battery line without a price until one is added.
 * DL5.0F, re-sent 2026-11-30 (file version 20260325-EN): ≥8000 cycles at 95% DoD, 10-year warranty,
 * and a longer brand list (incl. Deye). The other models' sheets were not re-read for cycle life.
 */
import type { BatterySpec } from '../types.js';

const base = { brand: 'Dyness', nominalV: 51.2, knownBrand: true, inverterBrandsListed: ['GoodWe'] };

export const DYNESS_DL5: BatterySpec = {
  ...base,
  id: 'dyness-dl5.0f',
  model: 'Dyness DL5.0F 5.12 kWh (100 Ah) 51.2 V IP20',
  ah: 100,
  kwh: 5.12,
  maxChargeA: 75,
  maxDischargeA: 100,
  ip: 'IP20',
  inverterBrandsListed: ['SMA', 'Schneider', 'Victron Energy', 'Ingeteam', 'Solis', 'GoodWe', 'Growatt', 'Solplanet', 'Luxpower', 'Deye', 'APsystems'],
  cycleLife: 8000,
  dodPct: 95,
  warrantyYears: 10,
};
export const DYNESS_STACK_LV: BatterySpec = { ...base, id: 'dyness-stack-lv', model: 'Dyness STACK LV module 5.12 kWh (100 Ah) 51.2 V IP20', ah: 100, kwh: 5.12, maxChargeA: 75, maxDischargeA: 100, ip: 'IP20' };
export const DYNESS_POWERDEPOT_G2: BatterySpec = { ...base, id: 'dyness-powerdepot-g2', model: 'Dyness PowerDepot G2 5.12 kWh (100 Ah) 51.2 V IP66', ah: 100, kwh: 5.12, maxChargeA: 75, maxDischargeA: 100, ip: 'IP66' };
export const DYNESS_POWERBOX_G3: BatterySpec = { ...base, id: 'dyness-powerbox-g3', model: 'Dyness Powerbox G3 10.24 kWh (200 Ah) 51.2 V IP65', ah: 200, kwh: 10.24, maxChargeA: 100, maxDischargeA: 200, ip: 'IP65' };
export const DYNESS_POWERBRICK_MAX20: BatterySpec = { ...base, id: 'dyness-powerbrick-max20', model: 'Dyness PowerBrick Max20 20.07 kWh (392 Ah) 51.2 V IP20', ah: 392, kwh: 20.07, maxChargeA: 210, maxDischargeA: 210, ip: 'IP20' };

export const DYNESS_BATTERIES: BatterySpec[] = [DYNESS_DL5, DYNESS_STACK_LV, DYNESS_POWERDEPOT_G2, DYNESS_POWERBOX_G3, DYNESS_POWERBRICK_MAX20];
