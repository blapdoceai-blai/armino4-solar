/**
 * Deye SUN-12K-SG01LP1-EU-AM3-P (single-phase, 48 V LV hybrid): the inverter Billy bought for the
 * doc 04 reference project (confirmed 2026-12-07).
 *
 * Values from doc 04 Rev C "Inverter limits", read 2026-12-07 from the Deye datasheet
 * "SUN-12/14/16/18K-SG01LP1-EU-AM3-P" (2026-09-11 version) via an online copy.
 * TODO(datasheet): check every value against the PDF and save it in Reference_Files/datasheets/.
 *
 * maxPvKwp is the sheet's 19.2 kW "Max. PV input power" (doc 07 acceptance), not the 24 kW
 * "Max. PV access power" used for the other Deye entries; this is the stricter of the two.
 * The Deye sheet gives no battery model list, so compatibleBatteryIds stays empty until a written
 * Deye compatibility record is on file (doc 07: Dyness passes only with that record).
 */
import type { InverterSpec } from '../types.js';

export const DEYE_AM3_12K: InverterSpec = {
  id: 'deye-sun-12k-sg01lp1-am3',
  brand: 'Deye',
  model: 'Deye SUN-12K-SG01LP1-EU-AM3-P 12 kW',
  phase: 'single',
  acKw: 12,
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  mpptCount: 3,
  inputsPerMppt: 2,
  mpptRangeV: [150, 425],
  maxDcV: 500,
  maxInputCurrentPerMpptA: 36,
  maxIscPerMpptA: 54,
  maxPvKwp: 19.2,
  maxAcOutputA: 57.4,
  maxAcInputA: 60,
  acPassThroughA: 100,
  maxBatteryCurrentA: 220,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

export const SOURCE =
  'Deye datasheet SUN-12/14/16/18K-SG01LP1-EU-AM3-P 2026-09-11, online copy read 2026-12-07 (doc 04 Rev C); PDF not on file';
