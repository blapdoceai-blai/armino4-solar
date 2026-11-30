/**
 * JinKo Tiger Neo JKM590N-72HL4-(V), mono-facial, from the 570–590 W datasheet (F5, EN) Billy sent on
 * 2026-11-30. His earlier recommended record named it as the alternative to the TCL 615 W.
 * STC: 590 W, Vmp 43.71 V, Imp 13.50 A, Voc 52.63 V, Isc 14.13 A; −0.25 %/°C Voc, −0.29 %/°C Pmax;
 * 25 A series fuse; 2278 × 1134 × 35 mm; 31 per pallet. No supplier price yet.
 */
import type { PanelSpec } from '../types.js';

export const JINKO_TIGER_NEO_590: PanelSpec = {
  id: 'jinko-tiger-neo-590',
  brand: 'JinKo',
  model: 'JinKo Tiger Neo JKM590N-72HL4-(V) 590 W N-type mono-facial',
  watts: 590,
  vocV: 52.63,
  vmpV: 43.71,
  iscA: 14.13,
  impA: 13.5,
  tempCoeffVocPct: -0.25,
  tempCoeffPmaxPct: -0.29,
  maxSeriesFuseA: 25,
  lengthMm: 2278,
  widthMm: 1134,
  tier1: true,
};

export const JINKO_590_PANELS: PanelSpec[] = [JINKO_TIGER_NEO_590];

export const SOURCES: Record<string, string> = {
  [JINKO_TIGER_NEO_590.id]: 'JinKo datasheet JKM570-590N-72HL4-(V)-F5-EN (PDF from Billy 2026-11-30)',
};
