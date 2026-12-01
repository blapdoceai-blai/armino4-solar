/**
 * Panels and inverters from the makers' datasheets, looked up 2026-11-30 at Billy's request so the
 * priced models can be designed with. Values are STC as printed. Each spec names its source sheet.
 *
 * Where a sheet leaves a choice open, the value used is the safer one and says so:
 * - Trina Vertex N: the supplier didn't state the wattage within 610–635 W, so the spec uses the
 *   lowest power (610 W) with the highest Voc and Isc of the range (635 W bin) for the voltage and
 *   fuse checks.
 * - GoodWe GW8000-ES-C10 has 2 strings on MPPT 1 and 1 on MPPT 2 (32 A / 16 A). The engine models
 *   MPPTs as equal, so it is entered as 1 string and 16 A per MPPT.
 * - The GoodWe 8 and 10 kW hybrids on the Prime Tech list don't name a model. They are taken to be
 *   the ES Uniq (GW8000/GW10K-ES-C10), the single-phase low-voltage hybrid of the same family as the
 *   12 kW one. Confirm with Prime Tech.
 * Not added yet (no full datasheet found): DAH 640 W (DHN-78X16/DG), GoodWe GW6000-ES-C10, SOFAR
 * HYD inverters, SOFAR 16 kWh battery (all added later). FoxESS EP6/EP12 are high-voltage (192 V / 384 V) batteries,
 * so they can't go on a GoodWe ES Uniq. Billy removed FoxESS from the app on 2026-11-30 (migration 15).
 */
import type { InverterSpec, PanelSpec } from '../types.js';

/** AE Solar AE CMER-132BDS, datasheet Ver. 24.11.1 (api.ae-solar.com). Not marked Tier 1: verify. */
export const AE_METEOR_620: PanelSpec = {
  id: 'ae-meteor-620',
  brand: 'AE Solar',
  model: 'AE Meteor CMER-132BDS 620 W N-type TOPCon bifacial',
  watts: 620,
  vocV: 49.6,
  vmpV: 41.4,
  iscA: 16.03,
  impA: 14.98,
  tempCoeffVocPct: -0.24,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 30,
  lengthMm: 2382,
  widthMm: 1133,
  tier1: false,
};

/** Trina TSM-NEG19RC.20 610–635 W, datasheet TSM_AUS_EN_2025_C. See the note above on the wattage. */
export const TRINA_VERTEX_N_610: PanelSpec = {
  id: 'trina-vertex-n-610-635',
  brand: 'Trina Solar',
  model: 'Trina Vertex N TSM-NEG19RC.20 610–635 W bifacial (designed as 610 W)',
  watts: 610,
  vocV: 49.1,
  vmpV: 39.79,
  iscA: 16.44,
  impA: 15.33,
  tempCoeffVocPct: -0.24,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35,
  lengthMm: 2382,
  widthMm: 1134,
  tier1: true,
};

/** JA Solar JAM66D45-625/LB, datasheet Global-EN-20250707C; checked 2026-12-01 against Global-EN-20241105A (same values). */
export const JA_625: PanelSpec = {
  id: 'ja-625',
  brand: 'JA Solar',
  model: 'JA Solar JAM66D45-625/LB N-type bifacial',
  watts: 625,
  vocV: 48.7,
  vmpV: 40.45,
  iscA: 16.15,
  impA: 15.45,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35,
  lengthMm: 2382,
  widthMm: 1134,
  tier1: true,
};

const astro = { brand: 'Astronergy', tempCoeffVocPct: -0.25, tempCoeffPmaxPct: -0.29, maxSeriesFuseA: 35, lengthMm: 2382, widthMm: 1134, tier1: true };
/** Astronergy ASTRO N7 CHSM66RN(DG)/F-BH, datasheet 202508. */
export const ASTRONERGY_N7_625: PanelSpec = { ...astro, id: 'astronergy-n7-625', model: 'Astronergy ASTRO N7 CHSM66RN(DG)/F-BH 625 W bifacial', watts: 625, vocV: 49.19, vmpV: 41.69, iscA: 16.19, impA: 14.99 };
export const ASTRONERGY_N7_630: PanelSpec = { ...astro, id: 'astronergy-n7-630', model: 'Astronergy ASTRO N7 CHSM66RN(DG)/F-BH 630 W bifacial', watts: 630, vocV: 49.34, vmpV: 41.82, iscA: 16.27, impA: 15.07 };

/** JinKo Tiger Neo JKM565N-72HL4-(V) F4, mono-facial (datasheet copy on a reseller site; JinKo's own copy not reachable). */
export const JINKO_TIGER_NEO_565: PanelSpec = {
  id: 'jinko-tiger-neo-565',
  brand: 'JinKo',
  model: 'JinKo Tiger Neo JKM565N-72HL4-(V) 565 W N-type mono-facial',
  watts: 565,
  vocV: 50.6,
  vmpV: 41.92,
  iscA: 14.23,
  impA: 13.48,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 25,
  lengthMm: 2278,
  widthMm: 1134,
  tier1: true,
};

export const DATASHEET_PANELS: PanelSpec[] = [AE_METEOR_620, TRINA_VERTEX_N_610, JA_625, ASTRONERGY_N7_625, ASTRONERGY_N7_630, JINKO_TIGER_NEO_565];

const esUniq: Omit<InverterSpec, 'id' | 'model' | 'acKw' | 'inputsPerMppt' | 'maxInputCurrentPerMpptA' | 'maxIscPerMpptA' | 'maxPvKwp'> = {
  brand: 'GoodWe',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  mpptCount: 2,
  mpptRangeV: [60, 550],
  maxDcV: 600,
  standbyDcV: 560,
  maxInputCurrentPerInputA: 16,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

/** GoodWe ES Uniq datasheet (GW8000/GW10K/GW12K-ES-C10). Prime Tech's "GoodWe hybrid 8 kW": model to confirm. */
export const GOODWE_ES_UNIQ_8K: InverterSpec = {
  ...esUniq,
  id: 'goodwe-hybrid-8k',
  model: 'GoodWe ES Uniq 8 kW (GW8000-ES-C10, model to confirm)',
  acKw: 8,
  inputsPerMppt: 1, // really 2 + 1: entered as the smaller MPPT
  maxInputCurrentPerMpptA: 16,
  maxIscPerMpptA: 24,
  maxPvKwp: 16,
};

/** Prime Tech's "GoodWe hybrid 10 kW": model to confirm. */
export const GOODWE_ES_UNIQ_10K: InverterSpec = {
  ...esUniq,
  id: 'goodwe-hybrid-10k',
  model: 'GoodWe ES Uniq 10 kW (GW10K-ES-C10, model to confirm)',
  acKw: 10,
  inputsPerMppt: 2,
  maxInputCurrentPerMpptA: 32,
  maxIscPerMpptA: 48,
  maxPvKwp: 20,
};

export const DATASHEET_INVERTERS: InverterSpec[] = [GOODWE_ES_UNIQ_8K, GOODWE_ES_UNIQ_10K];

/** Where each spec came from, for the catalog's specs_source. */
export const SOURCES: Record<string, string> = {
  'ae-meteor-620': 'AE Solar datasheet AE CMER-132BDS Ver. 24.11.1, read 2026-11-30',
  'trina-vertex-n-610-635': 'Trina datasheet TSM-NEG19RC.20 TSM_AUS_EN_2025_C, read 2026-11-30',
  'ja-625': 'JA Solar datasheet JAM66D45 LB Global-EN-20250707C, read 2026-11-30',
  'astronergy-n7-625': 'Astronergy datasheet ASTRO N7 CHSM66RN(DG)/F-BH 202508, read 2026-11-30',
  'astronergy-n7-630': 'Astronergy datasheet ASTRO N7 CHSM66RN(DG)/F-BH 202508, read 2026-11-30',
  'jinko-tiger-neo-565': 'JinKo datasheet JKM565-585N-72HL4-(V) F4 (reseller copy), read 2026-11-30',
  'goodwe-hybrid-8k': 'GoodWe ES Uniq datasheet GW8000-ES-C10, read 2026-11-30 (model to confirm with Prime Tech)',
  'goodwe-hybrid-10k': 'GoodWe ES Uniq datasheet GW10K-ES-C10, read 2026-11-30 (model to confirm with Prime Tech)',
};
