/**
 * DAH Solar panel from the datasheet Billy sent on 2026-11-30 (DHN-78X16/DG(BW), 600–620 W bins).
 *
 * Prime Tech lists it as "DAH 640 W", but the sheet stops at 620 W. 640 W matches the 610 W bin with
 * 5% rear-side gain (639.75 W), which only happens with light reflected onto the back. Billy chose
 * (2026-11-30) to design it as 610 W, with the 620 W bin's Voc and Isc for the voltage and fuse
 * checks, the same rule used for Trina. Confirm the delivered wattage with Prime Tech.
 * DAH is not marked Tier 1: verify.
 */
import type { PanelSpec } from '../types.js';

export const DAH_640: PanelSpec = {
  id: 'dah-640',
  brand: 'DAH Solar',
  model: 'DAH Solar DHN-78X16/DG(BW) N-type bifacial, sold as "640 W" (designed as 610 W)',
  watts: 610,
  vocV: 55.6, // 620 W bin
  vmpV: 46.4,
  iscA: 14.08, // 620 W bin
  impA: 13.15,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.3,
  maxSeriesFuseA: 30,
  lengthMm: 2465,
  widthMm: 1134,
  tier1: false,
};

export const DAH_PANELS: PanelSpec[] = [DAH_640];

export const SOURCES: Record<string, string> = {
  'dah-640': 'DAH Solar datasheet DHN-78X16/DG(BW) 600–620 W (photo from Billy 2026-11-30); designed as the 610 W bin',
};
