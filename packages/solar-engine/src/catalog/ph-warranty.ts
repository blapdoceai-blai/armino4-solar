/**
 * PH warranty support per panel brand: a local office or distributor that takes warranty claims
 * in the Philippines. Part of the panel recommendation rule (Billy, 2026-11-30).
 * Every brand is 'unknown' until Billy or a dated check confirms it. Write the date with each change.
 */
import type { PhWarranty } from '../project.js';

export const PH_WARRANTY: Record<string, { status: PhWarranty; note?: string; checkedOn?: string }> = {
  tcl: { status: 'unknown' },
  'ae solar': { status: 'unknown' },
  'trina solar': { status: 'unknown' },
  'ja solar': { status: 'unknown' },
  astronergy: { status: 'unknown' },
  jinko: { status: 'unknown' },
  'dah solar': { status: 'unknown' },
};

export const phWarrantyOf = (brand: string): PhWarranty => PH_WARRANTY[brand.toLowerCase()]?.status ?? 'unknown';
