/**
 * GoodWe ES Uniq 6 kW (GW6000-ES-C10) from the ES Uniq datasheet V2.1 Billy sent on 2026-11-30.
 * Prime Tech's "GoodWe hybrid 6 kW" is taken to be this model, as with the 8 and 10 kW: confirm.
 * The same sheet confirms the 8, 10 and 12 kW values already in the catalog.
 * The 6 kW has 1 string per MPPT, so the 20 A per-string limit applies (16 A only when an MPPT has 2 strings).
 */
import type { InverterSpec } from '../types.js';

export const GOODWE_ES_UNIQ_6K: InverterSpec = {
  id: 'goodwe-hybrid-6k',
  brand: 'GoodWe',
  model: 'GoodWe ES Uniq 6 kW (GW6000-ES-C10, model to confirm)',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  acKw: 6,
  mpptCount: 2,
  inputsPerMppt: 1,
  mpptRangeV: [60, 550],
  maxDcV: 600,
  standbyDcV: 560,
  maxInputCurrentPerMpptA: 20,
  maxIscPerMpptA: 26,
  maxInputCurrentPerInputA: 20,
  maxPvKwp: 12,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

export const GOODWE_6K_INVERTERS: InverterSpec[] = [GOODWE_ES_UNIQ_6K];

export const SOURCES: Record<string, string> = {
  'goodwe-hybrid-6k': 'GoodWe ES Uniq datasheet V2.1 GW6000-ES-C10 (PDF from Billy 2026-11-30); model to confirm with Prime Tech',
};
