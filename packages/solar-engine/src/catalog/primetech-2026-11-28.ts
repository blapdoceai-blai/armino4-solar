/**
 * Seed catalog: Prime Tech Philippines SRP list dated 2026-11-28 (doc 03).
 * Main equipment valid until 2026-12-27; accessories until 2026-12-17.
 * Specs: TCL 615 W from the TCL catalogue; GoodWe ES Uniq from the GoodWe datasheet V2.1 (2025-04-01),
 * both read 2026-11-29. Re-check before quoting. In the app these rows live in
 * catalog_items / supplier_prices; this file is the seed and the test fixture.
 */
import type { PriceEntry } from '../bom.js';
import type { BatterySpec, InverterSpec, PanelSpec } from '../types.js';

export const SUPPLIER = 'Prime Tech Philippines';
export const PRICE_DATE = '2026-11-28';
const MAIN_VALID = '2026-12-27';
const ACC_VALID = '2026-12-17';

export const TCL_615: PanelSpec = {
  id: 'tcl-615',
  brand: 'TCL',
  model: 'TCL-MI615-DT210RP-66NS 615 W N-type TOPCon bifacial',
  watts: 615,
  vocV: 49.2,
  vmpV: 41.8,
  iscA: 15.6,
  impA: 14.72,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 30,
  lengthMm: 2413, // TCL catalogue; doc 02 §7 / doc 04 use 2,384 — confirm with Prime Tech datasheet
  widthMm: 1134,
  // Not found on the BNEF Tier 1 list Q4 2026 (dated 18 Nov 2026), checked 4 Dec 2026; Billy chose to drop the flag.
  tier1: false,
};

export const GOODWE_ES_UNIQ_12K: InverterSpec = {
  id: 'goodwe-gw12k-es-c10',
  brand: 'GoodWe',
  model: 'GoodWe ES Uniq 12 kW (GW12K-ES-C10)',
  phase: 'single',
  batteryClass: 'LV',
  batteryVoltageRangeV: [40, 60],
  acKw: 12,
  mpptCount: 2,
  inputsPerMppt: 2,
  mpptRangeV: [60, 550],
  maxDcV: 600,
  standbyDcV: 560,
  maxInputCurrentPerMpptA: 32,
  maxIscPerMpptA: 48,
  maxInputCurrentPerInputA: 16,
  maxPvKwp: 24,
  compatibleBatteryIds: [], // Tianneng not confirmed in writing (doc 04 open item 2)
  tier1OrKnownBrand: true,
};

/** Three-phase, high-voltage battery. Listed so the engine can flag it (doc 03 / doc 07). Specs approximate — not for design. */
export const GOODWE_GW12K_ET: InverterSpec = {
  id: 'goodwe-gw12k-et',
  brand: 'GoodWe',
  model: 'GoodWe GW12K-ET',
  phase: 'three',
  batteryClass: 'HV',
  acKw: 12,
  mpptCount: 2,
  inputsPerMppt: 2,
  mpptRangeV: [200, 850],
  maxDcV: 1000,
  maxInputCurrentPerMpptA: 25,
  maxIscPerMpptA: 32,
  maxPvKwp: 18,
  compatibleBatteryIds: [],
  tier1OrKnownBrand: true,
};

export const TIANNENG_16: BatterySpec = {
  id: 'tianneng-16kwh',
  brand: 'Tianneng',
  model: 'Tianneng 16 kWh (314 Ah) 51.2 V IP20',
  nominalV: 51.2,
  ah: 314,
  kwh: 16,
  ip: 'IP20',
  knownBrand: true,
};

export const TIANNENG_5: BatterySpec = {
  id: 'tianneng-5kwh',
  brand: 'Tianneng',
  model: 'Tianneng 5 kWh (100 Ah) 51.2 V IP20',
  nominalV: 51.2,
  ah: 100,
  kwh: 5,
  ip: 'IP20',
  knownBrand: true,
};

export const AVOID_BRANDS = ['Ipvisola', 'Hosun'];

const p = (itemId: string, description: string, unitPricePhp: number, validUntil: string): PriceEntry => ({
  itemId,
  description,
  unitPricePhp,
  supplier: SUPPLIER,
  priceDate: PRICE_DATE,
  validUntil,
});

/** Item ids used by the engine's BOM builder. */
export const ITEM = {
  panelTcl615: 'tcl-615',
  inverterEsUniq12: 'goodwe-gw12k-es-c10',
  battery16: 'tianneng-16kwh',
  battery5: 'tianneng-5kwh',
  rail: 'goomax-rail-2400',
  lFoot: 'goomax-lfoot-tek75',
  midClamp: 'goomax-mid-30',
  endClamp: 'goomax-end-30',
  splice: 'goomax-splice',
  lug: 'goomax-ground-lug',
  clip: 'goomax-earth-clip',
  dc6Red: 'leader-dc6-red-100m',
  dc6Black: 'leader-dc6-black-100m',
  dc4Red: 'leader-dc4-red-100m',
  dc4Black: 'leader-dc4-black-100m',
  mc4: 'mc4-6mm-pair',
} as const;

export const PRICES: PriceEntry[] = [
  p(ITEM.panelTcl615, 'TCL Solar 615 W N-type TOPCon bifacial', 6500, MAIN_VALID),
  p('ae-meteor-620', 'AE Meteor 620 Wp N-type bifacial', 6700, MAIN_VALID),
  p('dah-640', 'DAH 640 W bifacial', 6500, MAIN_VALID),
  p('goodwe-hybrid-6k', 'GoodWe hybrid 6 kW', 50800, MAIN_VALID),
  p('goodwe-hybrid-8k', 'GoodWe hybrid 8 kW', 73400, MAIN_VALID),
  p('goodwe-hybrid-10k', 'GoodWe hybrid 10 kW', 82000, MAIN_VALID),
  p(ITEM.inverterEsUniq12, 'GoodWe hybrid 12 kW (confirm: ES Uniq GW12K-ES-C10)', 86000, MAIN_VALID),
  p(ITEM.battery5, 'Tianneng 5 kWh (100 Ah) 51.2 V IP20', 50000, MAIN_VALID),
  p(ITEM.battery16, 'Tianneng 16 kWh (314 Ah) 51.2 V IP20', 110000, MAIN_VALID),
  // FoxESS 5.76 / 11.52 kWh removed 2026-11-30 at Billy's request: high-voltage (192 V) EP6, no inverter in the app fits (migration 15).
  p(ITEM.rail, 'GOOMAX PV rail 2.4 m', 665, ACC_VALID),
  p(ITEM.lFoot, 'GOOMAX L-foot with 75 mm Tek screw', 75, ACC_VALID),
  p(ITEM.midClamp, 'GOOMAX mid clamp 30 mm', 50, ACC_VALID),
  p(ITEM.endClamp, 'GOOMAX end clamp 30 mm', 50, ACC_VALID),
  p(ITEM.splice, 'GOOMAX rail connector splicing kit', 55, ACC_VALID),
  p(ITEM.lug, 'GOOMAX grounding lug', 30, ACC_VALID),
  p(ITEM.clip, 'GOOMAX earthing clip', 25, ACC_VALID),
  p(ITEM.dc4Red, 'DC cable LEADER 4 mm² red, 100 m', 4600, ACC_VALID),
  p(ITEM.dc4Black, 'DC cable LEADER 4 mm² black, 100 m', 4600, ACC_VALID),
  p(ITEM.dc6Red, 'DC cable LEADER 6 mm² red, 100 m', 6600, ACC_VALID),
  p(ITEM.dc6Black, 'DC cable LEADER 6 mm² black, 100 m', 6600, ACC_VALID),
  p('dc4-twin-100m', 'DC cable 4 mm² twin-core, 100 m', 9100, ACC_VALID),
  p('dc6-twin-100m', 'DC cable 6 mm² twin-core, 100 m', 13400, ACC_VALID),
  p(ITEM.mc4, 'MC4 connector 6 mm² (pair)', 85, ACC_VALID),
  p('hanger-m10-200', 'Hanger bolt M10 200 mm', 75, ACC_VALID),
  p('hanger-m10-250', 'Hanger bolt M10 250 mm', 80, ACC_VALID),
];
