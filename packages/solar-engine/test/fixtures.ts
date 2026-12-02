/** Doc 04 reference project (Billy residence) as engine inputs. */
import { catalog, withAssumptions, type Surface } from '../src/index.js';
import type { PanelRow } from '../src/mounting.js';

// Doc 04 was designed at ₱15.55/kWh; keep that as the fixed test input even though the app default is now ₱16.82.
export const A = withAssumptions({ ratePhpPerKwh: 15.55 }); // other doc 02 §1 defaults: 4.5 h, 0.80, 40% night, 90% DoD, 95% eff, ×1.02 cold

export const BILL_PHP = 26_000;

/**
 * Billy, 2026-11-29: use the real TCL TCL-MI615-DT210RP-66NS 615 W datasheet (Voc 49.2 V, Isc 15.6 A, 2,413 mm), not the
 * values implied by doc 04's string table (≈ 54.3 V / 14.3 A).
 */
export const PANEL = catalog.TCL_615;
export const INVERTER = catalog.GOODWE_ES_UNIQ_12K;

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
