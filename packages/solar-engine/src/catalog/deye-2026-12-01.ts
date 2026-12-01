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
 * SPECS UNVERIFIED: the Deye datasheets (deyeinverter.com, Sep 2026) could only be read as scrambled
 * text, so the values below are the best published reading and must be checked against the box label
 * or datasheet before a permit design. Conservative where unsure:
 * - The engine holds one current limit for every MPPT, so 36/18/18 and 36/36/18 A models use the
 *   smallest (18 A, 27 A short-circuit) with one string per MPPT. They design as if all MPPTs were the
 *   small one; a second string on the 36 A tracker is not offered until per-MPPT limits exist.
 * - MPPT 150-425 V and 500 V max DC: the same on every Deye LV single-phase sheet read so far.
 * - maxPvKwp = 1.3 x AC rating (the SG01LP1 sheet's ratio), lower than the larger "access power" some
 *   sheets print.
 * - Battery and AC-input currents not cleanly read are taken from the same size in the SG05LP1 /
 *   SG01LP1 families (8 kW 190 A / 40 A, 10 kW 210 A / 50 A, 12 kW 60 A in, 16 kW 290 A / 80 A in).
 *   The 6 kW (140 A) and 12 kW (250 A) battery currents and the 18 kW (380 A) are the sheets' headlines.
 * Grid-to-load pass-through was not readable for any of them, so it is left out.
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

export const DEYE_SG06_6K: InverterSpec = {
  ...b, id: 'deye-sun-6k-sg06lp1', model: 'Deye SUN-6K-SG06LP1-EU 6 kW (specs unverified)', acKw: 6,
  mpptCount: 2, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 7.8,
  maxAcOutputA: 30, maxAcInputA: 30, maxBatteryCurrentA: 140,
};
export const DEYE_SG02_8K: InverterSpec = {
  ...b, id: 'deye-sun-8k-sg02lp1', model: 'Deye SUN-8K-SG02LP1-EU-AM2 8 kW (specs unverified)', acKw: 8,
  mpptCount: 2, inputsPerMppt: 2, maxInputCurrentPerMpptA: 26, maxIscPerMpptA: 44, maxPvKwp: 10.4,
  maxAcOutputA: 36.4, maxAcInputA: 40, maxBatteryCurrentA: 190,
};
export const DEYE_SG06_10K: InverterSpec = {
  ...b, id: 'deye-sun-10k-sg06lp1', model: 'Deye SUN-10K-SG06LP1-EU-CM3 10 kW (specs unverified)', acKw: 10,
  mpptCount: 3, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 13,
  maxAcOutputA: 45.5, maxAcInputA: 50, maxBatteryCurrentA: 210,
};
export const DEYE_SG06_12K: InverterSpec = {
  ...b, id: 'deye-sun-12k-sg06lp1', model: 'Deye SUN-12K-SG06LP1-EU-CM3 12 kW (specs unverified)', acKw: 12,
  mpptCount: 3, inputsPerMppt: 1, maxInputCurrentPerMpptA: 18, maxIscPerMpptA: 27, maxPvKwp: 15.6,
  maxAcOutputA: 54.6, maxAcInputA: 60, maxBatteryCurrentA: 250,
};
export const DEYE_AM3_16K: InverterSpec = {
  ...b, id: 'deye-sun-16k-sg01lp1-am3', model: 'Deye SUN-16K-SG01LP1-EU-AM3-P 16 kW (specs unverified)', acKw: 16,
  mpptCount: 3, inputsPerMppt: 2, maxInputCurrentPerMpptA: 36, maxIscPerMpptA: 54, maxPvKwp: 20.8,
  maxAcOutputA: 72.8, maxAcInputA: 80, maxBatteryCurrentA: 290,
};
export const DEYE_AM3_18K: InverterSpec = {
  ...b, id: 'deye-sun-18k-sg01lp1-am3', model: 'Deye SUN-18K-SG01LP1-EU-AM3-P 18 kW (specs unverified)', acKw: 18,
  mpptCount: 3, inputsPerMppt: 2, maxInputCurrentPerMpptA: 36, maxIscPerMpptA: 54, maxPvKwp: 23.4,
  maxAcOutputA: 81.9, maxAcInputA: 90, maxBatteryCurrentA: 380,
};

export const DEYE_2026_12_INVERTERS: InverterSpec[] = [DEYE_SG06_6K, DEYE_SG02_8K, DEYE_SG06_10K, DEYE_SG06_12K, DEYE_AM3_16K, DEYE_AM3_18K];

const UNVERIFIED = 'UNVERIFIED: best reading of the Deye datasheet';
export const SOURCES: Record<string, string> = {
  [DEYE_SG06_6K.id]: `${UNVERIFIED} SUN-3-6K-SG06LP1-EU-CM2 (deyeinverter.com, 2026-09-11); model matched to One Solar's 18/18 A (Billy 2026-12-01)`,
  [DEYE_SG02_8K.id]: `${UNVERIFIED} SUN-7.6-12K-SG02LP1-EU-AM2 (deyeinverter.com, 2026-09-11); model matched to One Solar's 26/26 A (Billy 2026-12-01)`,
  [DEYE_SG06_10K.id]: `${UNVERIFIED} SUN-7-12K-SG06LP1-EU-CM3 (deyeinverter.com, 2026-09-11); 36/18/18 A held to 18 A per MPPT`,
  [DEYE_SG06_12K.id]: `${UNVERIFIED} SUN-7-12K-SG06LP1-EU-CM3 (deyeinverter.com, 2026-09-11); 36/36/18 A held to 18 A per MPPT`,
  [DEYE_AM3_16K.id]: `${UNVERIFIED} SUN-12-18K-SG01LP1-EU-AM3-P (deyeinverter.com, 2026-09-11)`,
  [DEYE_AM3_18K.id]: `${UNVERIFIED} SUN-12-18K-SG01LP1-EU-AM3-P (deyeinverter.com, 2026-09-11)`,
};
