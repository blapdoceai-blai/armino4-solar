/**
 * Deye single-phase LV hybrids that One Solar (Main Quezon City) sells, list of 2026-11-03, priced by
 * Billy's canvass on 2026-12-01. Billy (2026-12-01): match each size to the MPPT currents on the
 * store's list and use the store's prices.
 *   6 kW  18/18 A     -> SUN-6K-SG06LP1-EU (2 MPPT x 1)
 *   8 kW  26/26 A     -> SUN-8K-SG02LP1-EU-AM2 (2 MPPT x 2)
 *   10 kW 36/18/18 A  -> SUN-10K-SG06LP1-EU-CM3 (3 MPPT, 2+1+1 strings)
 *   12 kW 36/36/18 A  -> SUN-12K-SG06LP1-EU-CM3 (3 MPPT, 2+2+1 strings)
 *   16/18 kW 36/36/36 A -> SUN-16K/18K-SG01LP1-EU-AM3-P (3 MPPT x 2)
 *
 * VERIFIED 2026-12-01 from the datasheets Billy uploaded (read from the page-2 tables):
 * - SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3 (2026-07-06): 10 kW 36+18+18 A, Isc 54+27+27 A, 2/1+1 strings,
 *   12 kW 36+36+18 A, Isc 54+54+27 A, 2/2+1; battery 220 / 250 A; max AC input/output 50/47.9 and
 *   60/57.4 A; pass-through 65 / 70 A. Each tracker carries its own limit (`mppts`).
 * - SUN-12/14/16/18K-SG01LP1-EU-AM3-P (2026-09-11): 36+36+36 A, Isc 54 A each, 3/2+2+2; battery
 *   290 / 380 A; max AC 80/76.6 and 90/86.1 A; pass-through 100 / 200 A.
 * - All: MPPT 150-425 V, max DC 500 V, battery 40-60 V.
 * - maxPvKwp is the sheet's "Max. PV access power" (array size), as for the SG05LP1 entries; the
 *   inverter converts up to the "Max. PV input power" and clips the rest.
 * STILL UNVERIFIED: the 6 kW SG06LP1 and the 8 kW SG02LP1 (no datasheet for either yet). The 6 kW
 * uses the SG05LP1 6 kW sheet's values, which has the same 18+18 A trackers. The 8 kW's 26 A
 * matches none of the uploaded sheets (SG01LP1-EU 8K is 22+22 A, SG05LP1 8K is 32+32 A, SG06LP1 8K
 * is 36+18+18 A), so it stays as read from the SG02LP1 sheet online.
 * The Deye sheets give no battery model list.
 */
import type { InverterSpec } from '../types.js';

const b: Omit<InverterSpec, 'id' | 'model' | 'acKw' | 'mpptCount' | 'inputsPerMppt' | 'maxInputCurrentPerMpptA' | 'maxIscPerMpptA' | 'maxPvKwp'> = {
  brand: 'Deye',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  mpptRangeV: [150, 425],
  maxDcV: 500,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

const big = { inputs: 2, maxInputCurrentA: 36, maxIscA: 54 };
const small = { inputs: 1, maxInputCurrentA: 18, maxIscA: 27 };

export const DEYE_SG06_6K: InverterSpec = {
  ...b, id: 'deye-sun-6k-sg06lp1', model: 'Deye SUN-6K-SG06LP1-EU 6 kW (specs unverified)', acKw: 6, specsUnverified: true,
  mpptCount: 2, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 12,
  maxAcOutputA: 28.7, maxAcInputA: 30, acPassThroughA: 40, maxBatteryCurrentA: 135,
};
export const DEYE_SG02_8K: InverterSpec = {
  ...b, id: 'deye-sun-8k-sg02lp1', model: 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)', acKw: 8, specsUnverified: true,
  mpptCount: 2, inputsPerMppt: 2, maxInputCurrentPerMpptA: 26, maxIscPerMpptA: 44, maxPvKwp: 10.4,
  maxAcOutputA: 38.3, maxAcInputA: 40, maxBatteryCurrentA: 190,
};
export const DEYE_SG06_10K: InverterSpec = {
  ...b, id: 'deye-sun-10k-sg06lp1', model: 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW', acKw: 10,
  mpptCount: 3, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, mppts: [big, small, small], maxPvKwp: 20,
  maxAcOutputA: 47.9, maxAcInputA: 50, acPassThroughA: 65, maxBatteryCurrentA: 220,
};
export const DEYE_SG06_12K: InverterSpec = {
  ...b, id: 'deye-sun-12k-sg06lp1', model: 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW', acKw: 12,
  mpptCount: 3, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, mppts: [big, big, small], maxPvKwp: 24,
  maxAcOutputA: 57.4, maxAcInputA: 60, acPassThroughA: 70, maxBatteryCurrentA: 250,
};
export const DEYE_AM3_16K: InverterSpec = {
  ...b, id: 'deye-sun-16k-sg01lp1-am3', model: 'Deye SUN-16K-SG01LP1-EU-AM3-P 16 kW', acKw: 16,
  mpptCount: 3, inputsPerMppt: 2, maxInputCurrentPerMpptA: 36, maxIscPerMpptA: 54, maxPvKwp: 32,
  maxAcOutputA: 76.6, maxAcInputA: 80, acPassThroughA: 100, maxBatteryCurrentA: 290,
};
export const DEYE_AM3_18K: InverterSpec = {
  ...b, id: 'deye-sun-18k-sg01lp1-am3', model: 'Deye SUN-18K-SG01LP1-EU-AM3-P 18 kW', acKw: 18,
  mpptCount: 3, inputsPerMppt: 2, maxInputCurrentPerMpptA: 36, maxIscPerMpptA: 54, maxPvKwp: 36,
  maxAcOutputA: 86.1, maxAcInputA: 90, acPassThroughA: 200, maxBatteryCurrentA: 380,
};

export const DEYE_2026_12_INVERTERS: InverterSpec[] = [DEYE_SG06_6K, DEYE_SG02_8K, DEYE_SG06_10K, DEYE_SG06_12K, DEYE_AM3_16K, DEYE_AM3_18K];

const SG06 = 'Deye datasheet SUN-7/7.6/8/10/12K-SG06LP1-EU-CM3 2026-07-06 (PDF from Billy 2026-12-01)';
const AM3 = 'Deye datasheet SUN-12/14/16/18K-SG01LP1-EU-AM3-P 2026-09-11 (PDF from Billy 2026-12-01)';
export const SOURCES: Record<string, string> = {
  [DEYE_SG06_6K.id]: 'UNVERIFIED: no SG06LP1 6 kW datasheet yet; values from the SUN-6K-SG05LP1-EU-AM2-P sheet (same 18+18 A, One Solar list); verify from the box label',
  [DEYE_SG02_8K.id]: 'UNVERIFIED: no SG02LP1 datasheet yet; best reading of SUN-7.6-12K-SG02LP1-EU-AM2 online; model matched to One Solar\'s 26/26 A (Billy 2026-12-01)',
  [DEYE_SG06_10K.id]: SG06,
  [DEYE_SG06_12K.id]: SG06,
  [DEYE_AM3_16K.id]: AM3,
  [DEYE_AM3_18K.id]: AM3,
};
