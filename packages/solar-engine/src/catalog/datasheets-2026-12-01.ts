/**
 * Panel datasheets Billy uploaded on 2026-12-01, read from the PDFs (page 2 tables, read visually):
 * - JA Solar JAM66D45 LB 605–630 W, version Global-EN-20241105A. Also confirms the JA 625 values in
 *   datasheets-2026-11-30.ts, which had been read from a scrambled table.
 * - JA Solar JAM66D46 LB 695–720 W, version Global-EN-20241112A (2384 × 1303 mm, 33 per pallet).
 * - IAN Solar IAN-144BC dual-glass 655–685 W (ID202602001). The file is named "660 W": the 660 W row
 *   is used. IAN Solar's price list sells a 670 W IAN670-132BCDGF (132 cells), a different module,
 *   so this one has no price yet. IAN Solar is not on the BNEF Tier 1 list: flagged as unknown brand.
 */
import type { PanelSpec } from '../types.js';

const jaD45 = { brand: 'JA Solar', tempCoeffVocPct: -0.25, tempCoeffPmaxPct: -0.29, maxSeriesFuseA: 35, lengthMm: 2382, widthMm: 1134, tier1: true };

export const JA_630: PanelSpec = { ...jaD45, id: 'ja-630', model: 'JA Solar JAM66D45-630/LB N-type bifacial', watts: 630, vocV: 48.9, vmpV: 40.7, iscA: 16.18, impA: 15.48 };

export const JA_720: PanelSpec = {
  id: 'ja-720',
  brand: 'JA Solar',
  model: 'JA Solar JAM66D46-720/LB N-type bifacial',
  watts: 720,
  vocV: 49.0,
  vmpV: 41.19,
  iscA: 18.59,
  impA: 17.48,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 35,
  lengthMm: 2384,
  widthMm: 1303,
  tier1: true,
};

export const IAN_660: PanelSpec = {
  id: 'ian-660-144bc',
  brand: 'IAN Solar',
  model: 'IAN Solar IAN660-144BCDG 660 W N-type BC bifacial',
  watts: 660,
  vocV: 54.2,
  vmpV: 45.5,
  iscA: 15.18,
  impA: 14.51,
  tempCoeffVocPct: -0.22,
  tempCoeffPmaxPct: -0.26,
  maxSeriesFuseA: 30,
  lengthMm: 2382,
  widthMm: 1134,
  tier1: false,
};

export const DATASHEET_PANELS_2026_12: PanelSpec[] = [JA_630, JA_720, IAN_660];

export const SOURCES: Record<string, string> = {
  [JA_630.id]: 'JA Solar datasheet JAM66D45 LB Global-EN-20241105A (PDF from Billy 2026-12-01)',
  [JA_720.id]: 'JA Solar datasheet JAM66D46 LB Global-EN-20241112A (PDF from Billy 2026-12-01)',
  [IAN_660.id]: 'IAN Solar datasheet IAN-144BC dual-glass 655–685 W, ID202602001 (PDF from Billy 2026-12-01)',
};
