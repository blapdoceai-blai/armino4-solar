/**
 * SOFAR single-phase low-voltage hybrids and the SOFAR 16 kWh battery, from the datasheets Billy
 * downloaded from sofarsolar.com on 2026-11-30 (INT versions; the Tunisia versions have the same
 * values and only add a certification list). Priced on the Solar Pricelist (see offers-2026-11-30.ts).
 *
 * - HYD-6K/8K-LS1-PRO (datasheet V2.2, 2026-07-22): MPPT 1 takes 2 strings / 32 A / Isc 40 A,
 *   MPPT 2 takes 1 string / 20 A / Isc 25 A. Since 2026-12-01 each MPPT carries its own limits
 *   (`mppts`); the shared fields hold the smaller MPPT.
 * - HYD-10K/12K-LS1 (datasheet V1.2, 2025-12-02): 2 MPPTs × 2 strings, 40 A / Isc 50 A each.
 * - Both datasheets refer to a separate "SOFAR inverter Model compatible battery list", which we
 *   don't have yet, so no battery is confirmed on the inverter side.
 * - SF-16KWH-L1-PLUS (datasheet V1.1, 2026-09-10, with or without LCD): 16 kWh, 51.2 V, 44.8–57.6 V,
 *   charge 150 A / discharge 200 A max, 90 % DoD, IP65, up to 16 in parallel. The sheet names SOFAR
 *   inverters only (remote monitoring and OTA through a SOFAR inverter); Ah is from the price list (314 Ah).
 */
import type { BatterySpec, InverterSpec } from '../types.js';

const ls1: Pick<InverterSpec, 'brand' | 'phase' | 'batteryClass' | 'batteryVoltageRangeV' | 'mpptCount' | 'tier1OrKnownBrand'> = {
  brand: 'SOFAR',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  mpptCount: 2,
  tier1OrKnownBrand: true,
};

export const SOFAR_HYD_6K_LS1_PRO: InverterSpec = {
  ...ls1,
  compatibleBatteryIds: [],
  id: 'sofar-hyd-6k-ls1-pro',
  model: 'SOFAR HYD-6K-LS1-PRO 6 kW',
  acKw: 6,
  inputsPerMppt: 1, // smaller MPPT; `mppts` has both (2 + 1)
  mpptRangeV: [60, 435],
  maxDcV: 500,
  maxInputCurrentPerMpptA: 20,
  maxIscPerMpptA: 25,
  mppts: [
    { inputs: 2, maxInputCurrentA: 32, maxIscA: 40 },
    { inputs: 1, maxInputCurrentA: 20, maxIscA: 25 },
  ],
  maxPvKwp: 12,
};
export const SOFAR_HYD_8K_LS1_PRO: InverterSpec = { ...SOFAR_HYD_6K_LS1_PRO, compatibleBatteryIds: [], id: 'sofar-hyd-8k-ls1-pro', model: 'SOFAR HYD-8K-LS1-PRO 8 kW', acKw: 8, maxPvKwp: 16 };

export const SOFAR_HYD_10K_LS1: InverterSpec = {
  ...ls1,
  compatibleBatteryIds: [],
  id: 'sofar-hyd-10k-ls1',
  model: 'SOFAR HYD-10K-LS1 10 kW',
  acKw: 10,
  inputsPerMppt: 2,
  mpptRangeV: [60, 500],
  maxDcV: 550,
  maxInputCurrentPerMpptA: 40,
  maxIscPerMpptA: 50,
  maxPvKwp: 20,
};
export const SOFAR_HYD_12K_LS1: InverterSpec = { ...SOFAR_HYD_10K_LS1, compatibleBatteryIds: [], id: 'sofar-hyd-12k-ls1', model: 'SOFAR HYD-12K-LS1 12 kW', acKw: 12, maxPvKwp: 24 };

export const SOFAR_INVERTERS: InverterSpec[] = [SOFAR_HYD_6K_LS1_PRO, SOFAR_HYD_8K_LS1_PRO, SOFAR_HYD_10K_LS1, SOFAR_HYD_12K_LS1];

export const SOFAR_16KWH: BatterySpec = {
  id: 'sofar-sf-16kwh-l1-plus',
  brand: 'SOFAR',
  model: 'SOFAR SF-16KWH-L1-PLUS 16 kWh (314 Ah) 51.2 V IP65',
  nominalV: 51.2,
  ah: 314,
  kwh: 16,
  maxChargeA: 150,
  maxDischargeA: 200,
  ip: 'IP65',
  knownBrand: true,
  inverterBrandsListed: ['SOFAR'],
  cycleLife: 8000,
  dodPct: 90,
  warrantyYears: 10,
};

export const SOFAR_BATTERIES: BatterySpec[] = [SOFAR_16KWH];

export const SOURCES: Record<string, string> = {
  'sofar-hyd-6k-ls1-pro': 'SOFAR datasheet HYD-3-8K-LS1-PRO V2.2 2026-07-22 (INT), from Billy 2026-11-30',
  'sofar-hyd-8k-ls1-pro': 'SOFAR datasheet HYD-3-8K-LS1-PRO V2.2 2026-07-22 (INT), from Billy 2026-11-30',
  'sofar-hyd-10k-ls1': 'SOFAR datasheet HYD-10-12K-LS1 V1.2 2025-12-02 (INT), from Billy 2026-11-30',
  'sofar-hyd-12k-ls1': 'SOFAR datasheet HYD-10-12K-LS1 V1.2 2025-12-02 (INT), from Billy 2026-11-30',
  'sofar-sf-16kwh-l1-plus': 'SOFAR datasheet SF-16KWH-L1-PLUS V1.1 2026-09-10 (INT), from Billy 2026-11-30',
};
