/** Doc 04 reference project (Billy residence) as engine inputs. */
import { catalog, withAssumptions, type InverterSpec, type PanelSpec, type Surface } from '../src/index.js';
import type { PanelRow } from '../src/mounting.js';

export const A = withAssumptions(); // doc 02 §1 defaults: ₱15.55, 4.5 h, 0.80, 40% night, 90% DoD, 95% eff, ×1.02 cold

export const BILL_PHP = 26_000;

/**
 * Panel implied by doc 04's string table: 8 × Voc × 1.02 ≈ 443 V → Voc ≈ 54.3 V; 2 strings ≈ 28.6 A → Isc 14.3 A
 * (doc 02 §4 uses the same 14.3 A). This is NOT the TCL 615 W datasheet (49.2 V / 15.6 A).
 */
export const DOC04_PANEL: PanelSpec = {
  ...catalog.TCL_615,
  id: 'doc04-implied-615',
  vocV: 54.3,
  iscA: 14.3,
  vmpV: 45.5,
  impA: 13.5,
  lengthMm: 2384, // doc 02 §7 / doc 04
};

/** Generic 48 V LV hybrid with the doc 02 §4 example limits (500 V max DC, 125–500 V MPPT, 29 A Isc/MPPT). */
export const DOC02_LV_HYBRID: InverterSpec = {
  ...catalog.GOODWE_ES_UNIQ_12K,
  id: 'doc02-generic-lv-12k',
  model: 'Generic 12 kW LV hybrid (doc 02 example limits)',
  mpptRangeV: [125, 500],
  maxDcV: 500,
  standbyDcV: undefined,
  maxIscPerMpptA: 29,
  maxInputCurrentPerMpptA: 29,
  maxInputCurrentPerInputA: undefined,
  maxPvKwp: 18,
};

export const SURFACES: Surface[] = [
  { id: 'roof1', name: 'Roof 1', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 16 },
  { id: 'roof2', name: 'Roof 2', type: 'roof', direction: 'unknown', orientationFactor: 1, maxPanels: 4 },
  { id: 'westwall', name: 'West wall', type: 'wall', direction: 'W', orientationFactor: 0.5, maxPanels: 4 },
  { id: 'carport', name: 'Carport', type: 'carport', direction: 'unknown', orientationFactor: 1, maxPanels: 4 },
];

export const ARRAYS_24 = [
  { surfaceId: 'roof1', panels: 16 },
  { surfaceId: 'roof2', panels: 4 },
  { surfaceId: 'westwall', panels: 4 },
];
export const ARRAYS_28 = [...ARRAYS_24, { surfaceId: 'carport', panels: 4 }];

/** Doc 04 "Strings (24-panel design)": parallel pairs combined onto one input per MPPT. */
export const STRINGS_24_DOC04 = [
  { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
  { surfaceId: 'roof1', series: 8, mppt: 1, input: 1 },
  { surfaceId: 'roof2', series: 4, mppt: 2, input: 1 },
  { surfaceId: 'westwall', series: 4, mppt: 2, input: 1 },
];

/** Doc 04 panel fit at 300 mm: Roof 1 = 2 portrait rows of 7 + 1 landscape row of 2; Roof 2 = 3 portrait + 1 landscape; wall 4; carport 4. */
export const ROWS_28: PanelRow[] = [
  { surfaceId: 'roof1', panels: 7, orientation: 'portrait' },
  { surfaceId: 'roof1', panels: 7, orientation: 'portrait' },
  { surfaceId: 'roof1', panels: 2, orientation: 'landscape' },
  { surfaceId: 'roof2', panels: 3, orientation: 'portrait' },
  { surfaceId: 'roof2', panels: 1, orientation: 'landscape' },
  { surfaceId: 'westwall', panels: 4, orientation: 'portrait' },
  { surfaceId: 'carport', panels: 4, orientation: 'portrait' },
];

/** Prime Tech purchase list quantities for 28 panels / 2 batteries (doc 04, Nov 28, 2026). */
export const PURCHASED_28 = {
  panels: 28,
  inverter: 1,
  batteries: 2,
  rails: 34,
  splices: 22,
  lFeet: 66,
  midClamps: 46,
  endClamps: 32,
  lugs: 14,
  clips: 46,
  dc6RedRolls: 2,
  dc6BlackRolls: 2,
  mc4Pairs: 20,
};
