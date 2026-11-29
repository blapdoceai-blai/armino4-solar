import type { PanelSpec } from './types.js';

export interface PanelRow {
  surfaceId: string;
  panels: number;
  orientation: 'portrait' | 'landscape';
}

export interface MountingOptions {
  railLengthMm: number; // 2,400 (GOOMAX)
  gapMm: number; // 20
  lFootSpacingMm: number; // ~1,200
  tekScrewsPerLFoot: number; // 2
  sparesPct: number; // doc 02 §8: 5–10%, applied to small parts (not rails or lugs)
}

export const DEFAULT_MOUNTING: MountingOptions = {
  railLengthMm: 2400,
  gapMm: 20,
  lFootSpacingMm: 1200,
  tekScrewsPerLFoot: 2,
  sparesPct: 0.1,
};

export interface MountingQuantities {
  rails: number;
  splices: number;
  lFeet: number;
  tekScrews: number;
  midClamps: number;
  endClamps: number;
  groundingLugs: number;
  earthingClips: number;
  railRuns: number;
  /** Before spares, for traceability. */
  base: Omit<MountingQuantities, 'base' | 'rowLengthsMm'>;
  rowLengthsMm: number[];
}

/** Row length along the rails: n panels across + (n − 1) gaps. Portrait → panel width across; landscape → length. */
export function rowLengthMm(row: PanelRow, panel: PanelSpec, gapMm: number): number {
  const across = row.orientation === 'portrait' ? panel.widthMm : panel.lengthMm;
  return row.panels * across + (row.panels - 1) * gapMm;
}

/** Doc 02 §8 mounting quantities. */
export function mountingQuantities(rows: PanelRow[], panel: PanelSpec, opt: MountingOptions = DEFAULT_MOUNTING): MountingQuantities {
  let rails = 0;
  let splices = 0;
  let lFeet = 0;
  let mid = 0;
  let end = 0;
  const lengths: number[] = [];
  for (const row of rows) {
    if (row.panels <= 0) continue;
    const L = rowLengthMm(row, panel, opt.gapMm);
    lengths.push(L);
    const railsPerRun = Math.ceil(L / opt.railLengthMm - 1e-9);
    rails += 2 * railsPerRun;
    splices += 2 * (railsPerRun - 1);
    lFeet += 2 * Math.ceil(L / opt.lFootSpacingMm - 1e-9);
    mid += 2 * (row.panels - 1);
    end += 4;
  }
  const railRuns = 2 * lengths.length;
  const base = {
    rails,
    splices,
    lFeet,
    tekScrews: lFeet * opt.tekScrewsPerLFoot,
    midClamps: mid,
    endClamps: end,
    groundingLugs: railRuns,
    earthingClips: mid,
    railRuns,
  };
  const sp = (n: number) => n + Math.round(n * opt.sparesPct);
  const lFeetS = sp(lFeet);
  return {
    rails,
    splices: sp(splices),
    lFeet: lFeetS,
    tekScrews: lFeetS * opt.tekScrewsPerLFoot,
    midClamps: sp(mid),
    endClamps: sp(end),
    groundingLugs: railRuns,
    earthingClips: sp(mid),
    railRuns,
    base,
    rowLengthsMm: lengths,
  };
}

/** Phase 1 lite: lay each surface's panels out in portrait rows of at most `perRow` panels. */
export function rowsFromArrays(arrays: { surfaceId: string; panels: number }[], perRow = 7): PanelRow[] {
  const rows: PanelRow[] = [];
  for (const a of arrays) {
    let left = a.panels;
    const nRows = Math.ceil(left / perRow);
    for (let r = 0; r < nRows; r++) {
      const n = Math.ceil(left / (nRows - r));
      rows.push({ surfaceId: a.surfaceId, panels: n, orientation: 'portrait' });
      left -= n;
    }
  }
  return rows;
}
