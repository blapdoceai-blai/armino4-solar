/**
 * Deye single-phase low-voltage hybrids SUN-12K/14K/16K-SG01LP1-EU, from the datasheet (2024-04-16)
 * Billy sent on 2026-11-30 (his earlier record named the SUN-12K-SG01LP1-EU-AM3-P variant).
 * 3 MPPT × 2 strings, 26 A operating / 44 A short-circuit per MPPT, MPPT 150–425 V, max 500 V DC,
 * battery 40–60 V, 220/250/290 A charge and discharge, 100 A continuous grid-to-load pass-through.
 * maxPvKwp is the sheet's "Max. PV input power" (15.6 / 18.2 / 20.8 kW); the sheet gives no larger
 * "access power" figure, so the array is held to it.
 * No supplier price yet: they show as "price TBD" and lose to a priced inverter of the same size.
 */
import type { InverterSpec } from '../types.js';

const base: Omit<InverterSpec, 'id' | 'model' | 'acKw' | 'maxPvKwp'> = {
  brand: 'Deye',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  mpptCount: 3,
  inputsPerMppt: 2,
  mpptRangeV: [150, 425],
  maxDcV: 500,
  maxInputCurrentPerMpptA: 26,
  maxIscPerMpptA: 44,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

export const DEYE_12K: InverterSpec = { ...base, id: 'deye-sun-12k-sg01lp1', model: 'Deye SUN-12K-SG01LP1-EU 12 kW', acKw: 12, maxPvKwp: 15.6 };
export const DEYE_14K: InverterSpec = { ...base, id: 'deye-sun-14k-sg01lp1', model: 'Deye SUN-14K-SG01LP1-EU 14 kW', acKw: 14, maxPvKwp: 18.2 };
export const DEYE_16K: InverterSpec = { ...base, id: 'deye-sun-16k-sg01lp1', model: 'Deye SUN-16K-SG01LP1-EU 16 kW', acKw: 16, maxPvKwp: 20.8 };

export const DEYE_SG01LP1_INVERTERS: InverterSpec[] = [DEYE_12K, DEYE_14K, DEYE_16K];

const SRC = 'Deye datasheet SUN-12/14/16K-SG01LP1-EU 2024-04-16 (PDF from Billy 2026-11-30)';
export const SOURCES: Record<string, string> = Object.fromEntries(DEYE_SG01LP1_INVERTERS.map((x) => [x.id, SRC]));
