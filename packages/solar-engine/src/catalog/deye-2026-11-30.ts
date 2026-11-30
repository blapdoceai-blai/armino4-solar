/**
 * Deye single-phase low-voltage hybrids, SUN-6K/8K/10K-SG05LP1-EU-AM2-P, from the datasheet
 * (2026-09-11) Billy sent on 2026-11-30. Only the 6, 8 and 10 kW sizes the app designs with.
 * No supplier price yet: they show as "price TBD" and lose to a priced inverter of the same size.
 * maxPvKwp is the sheet's "Max. PV access power" (array size); the inverter converts up to the
 * "Max. PV input power" (9.6 / 12.8 / 16 kW) and clips the rest.
 * MPPT range 150–425 V (higher floor than GoodWe/SOFAR), max 500 V DC.
 */
import type { InverterSpec } from '../types.js';

const base: Omit<InverterSpec, 'id' | 'model' | 'acKw' | 'inputsPerMppt' | 'maxInputCurrentPerMpptA' | 'maxIscPerMpptA' | 'maxPvKwp'> = {
  brand: 'Deye',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  mpptCount: 2,
  mpptRangeV: [150, 425],
  maxDcV: 500,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

export const DEYE_6K: InverterSpec = { ...base, id: 'deye-sun-6k-sg05lp1', model: 'Deye SUN-6K-SG05LP1-EU-AM2-P 6 kW', acKw: 6, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 12 };
export const DEYE_8K: InverterSpec = { ...base, id: 'deye-sun-8k-sg05lp1', model: 'Deye SUN-8K-SG05LP1-EU-AM2-P 8 kW', acKw: 8, inputsPerMppt: 2, maxInputCurrentPerMpptA: 32, maxIscPerMpptA: 48, maxPvKwp: 16 };
export const DEYE_10K: InverterSpec = { ...base, id: 'deye-sun-10k-sg05lp1', model: 'Deye SUN-10K-SG05LP1-EU-AM2-P 10 kW', acKw: 10, inputsPerMppt: 2, maxInputCurrentPerMpptA: 32, maxIscPerMpptA: 48, maxPvKwp: 20 };

export const DEYE_INVERTERS: InverterSpec[] = [DEYE_6K, DEYE_8K, DEYE_10K];

const SRC = 'Deye datasheet SUN-3.6-10K-SG05LP1-EU-AM2-P 2026-09-11 (PDF from Billy 2026-11-30)';
export const SOURCES: Record<string, string> = Object.fromEntries(DEYE_INVERTERS.map((x) => [x.id, SRC]));
